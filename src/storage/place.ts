/** Nơi lưu đang dùng: thư mục trên máy, hoặc S3. Đổi nơi lưu không đụng tới dữ liệu ở nơi cũ. */
import type { Used } from "../core/usage.ts";
import { LocalStore } from "./local.ts";
import { S3Store, type S3Config } from "./s3.ts";
import type { ListedStore } from "./store.ts";

export type Kind = "local" | "s3";
export interface Place {
  kind: Kind;
  /** Đổi nghĩa là một kho khác */
  id: string;
  /** Tên ngắn để ghép vào câu, ví dụ: thư mục ZaloKeep */
  label: string;
  /** Đường dẫn đầy đủ để chỉ cho người dùng xem */
  path: string;
  allowed(): Promise<PermissionState>;
  /** Phải gọi ngay trong thao tác bấm của người dùng */
  allow(): Promise<PermissionState>;
  open(stop?: AbortSignal): ListedStore;
}

/** Quyền thư mục chỉ cất được trong IndexedDB. Khoá S3 cũng để ở đây, vì mã chạy trong trang Zalo đọc được chrome.storage. */
const db = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open("kho-chat", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await db();
  try {
    return await new Promise<T>((ok, no) => {
      const t = d.transaction("kv", mode), r = fn(t.objectStore("kv"));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally { d.close(); }
}
const get = <T>(key: string) => tx<T | undefined>("readonly", (s) => s.get(key));
const put = (key: string, value: unknown) => tx("readwrite", (s) => s.put(value, key));

// Kiểu dữ liệu DOM chưa có hai hàm này
type WithPermission = FileSystemDirectoryHandle & Record<"queryPermission" | "requestPermission", (o: { mode: "readwrite" }) => Promise<PermissionState>>;
const folder = (handle: FileSystemDirectoryHandle): Place => ({
  kind: "local", id: `local:${handle.name}`, label: `thư mục ${handle.name}`, path: handle.name,
  allowed: () => (handle as WithPermission).queryPermission({ mode: "readwrite" }),
  allow: () => (handle as WithPermission).requestPermission({ mode: "readwrite" }),
  open: () => new LocalStore(handle),
});

export const originOf = (c: Pick<S3Config, "endpoint">) => { const u = new URL(c.endpoint); return `${u.protocol}//${u.hostname}/*`; };
/** Trang chạy ngầm không có chrome.permissions; ở đó cứ thử, không được thì báo lỗi kết nối. */
const granted = async (origins: string[]): Promise<PermissionState> => (!chrome.permissions || (await chrome.permissions.contains({ origins })) ? "granted" : "prompt");
const s3 = (c: S3Config): Place => {
  const path = `${c.bucket}/${c.prefix}`.replace(/\/$/, ""), origins = [originOf(c)];
  return {
    kind: "s3", id: `s3:${c.endpoint}/${path}`, label: `S3 ${path}`, path: `s3://${path}`,
    allowed: () => granted(origins),
    allow: async () => ((await chrome.permissions.request({ origins })) ? "granted" : "denied"),
    open: (stop) => new S3Store(c, stop),
  };
};

/** Một nơi lưu chưa chắc đang dùng: vừa chọn xong, hoặc đang được chép sang */
export type Spot = { kind: "local"; folder: FileSystemDirectoryHandle } | { kind: "s3"; config: S3Config };
export const placeOf = (s: Spot) => (s.kind === "s3" ? s3(s.config) : folder(s.folder));
/** Hai thư mục khác nhau vẫn có thể trùng tên, nên thư mục phải hỏi Chrome */
export const sameSpot = async (a: Spot, b: Spot) => (a.kind === "local" ? b.kind === "local" && a.folder.isSameEntry(b.folder) : b.kind === "s3" && placeOf(a).id === placeOf(b).id);
export async function loadSpot(): Promise<Spot | null> {
  if ((await get<Kind>("kind")) === "s3") { const config = await loadS3(); return config ? { kind: "s3", config } : null; }
  const root = await get<FileSystemDirectoryHandle>("root");
  return root ? { kind: "local", folder: root } : null;
}
/** Nơi đang chép sang. Còn ở đây nghĩa là chưa chuyển xong */
export const loadNext = async () => (await get<Spot>("next")) ?? null;
export const saveNext = (s: Spot) => put("next", s);
/** Dùng nơi này từ giờ. Ghi trong một lần, để tắt máy giữa chừng cũng không còn nơi nào dở dang. */
export const useSpot = (s: Spot) => tx("readwrite", (t) => {
  if (s.kind === "s3") t.put(s.config, "s3"); else t.put(s.folder, "root");
  t.put(s.kind, "kind");
  return t.delete("next");
});

export const loadPlace = async (): Promise<Place | null> => { const s = await loadSpot(); return s && placeOf(s); };
export const loadS3 = () => get<S3Config>("s3");
/** Lần đếm dung lượng gần nhất, và của nơi lưu nào. Để ở đây vì mã nơi lưu có địa chỉ máy chủ S3 */
export type SavedUsed = Used & { place: string; at: number };
export const loadUsed = async () => (await get<SavedUsed>("used")) ?? null;
export const saveUsed = (u: SavedUsed) => put("used", u);
/** Thư mục đã chọn trước khi chuyển sang S3 */
export const lastFolder = async () => (await get<FileSystemDirectoryHandle>("root")) ?? null;
