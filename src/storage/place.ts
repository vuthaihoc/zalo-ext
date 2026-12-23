/** Nơi lưu đang dùng: thư mục trên máy, S3, hoặc Google Drive. Đổi nơi lưu không đụng tới dữ liệu ở nơi cũ. */
import type { Used } from "../core/usage.ts";
import { checkDrive, cleanPath, DriveStore, newKnown } from "./drive.ts";
import { cleanClient, LostLogin, renew, signIn, type Access, type Client, type Login } from "./google.ts";
import { LocalStore } from "./local.ts";
import { S3Store, type S3Config } from "./s3.ts";
import { StoreError, type ListedStore } from "./store.ts";

export type Kind = "local" | "s3" | "drive";
export interface Place {
  kind: Kind;
  /** Đổi nghĩa là một kho khác */
  id: string;
  /** Tên ngắn để ghép vào câu, ví dụ: thư mục ZaloKeep */
  label: string;
  /** Đường dẫn đầy đủ để chỉ cho người dùng xem */
  path: string;
  /** Cần người dùng làm gì khi allowed() chưa phải "granted" */
  need: string;
  allowed(): Promise<PermissionState>;
  /** Phải gọi ngay trong thao tác bấm của người dùng */
  allow(): Promise<PermissionState>;
  open(stop?: AbortSignal): ListedStore;
}

/** Quyền thư mục chỉ cất được trong IndexedDB. Khoá S3 và quyền Google cũng để ở đây, vì mã chạy trong trang Zalo đọc được chrome.storage. */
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
  kind: "local", id: `local:${handle.name}`, label: `thư mục ${handle.name}`, path: handle.name, need: "Chrome cần bạn cho phép ghi vào thư mục backup.",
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
    kind: "s3", id: `s3:${c.endpoint}/${path}`, label: `S3 ${path}`, path: `s3://${path}`, need: "Chrome cần bạn cho phép kết nối tới kho S3.",
    allowed: () => granted(origins),
    allow: async () => ((await chrome.permissions.request({ origins })) ? "granted" : "denied"),
    open: (stop) => new S3Store(c, stop),
  };
};

/** Thư mục trên Drive. Quyền đăng nhập cất riêng, theo tài khoản, vì nó đổi mỗi lần đăng nhập lại. */
export interface DriveConfig { clientId: string; email: string; rootId: string; path: string }
const loginKey = (c: Pick<DriveConfig, "clientId" | "email">) => `google:${c.clientId}:${c.email}`;
/** Quyền ngắn hạn, chỉ giữ trong bộ nhớ của trang này */
const access = new Map<string, Access>(), renewing = new Map<string, Promise<Access>>();
async function renewed(key: string): Promise<Access> {
  const login = await get<Login>(key);
  if (!login) throw new StoreError("key", "Chưa đăng nhập Google. Hãy mở Nơi lưu và đăng nhập.");
  try { return await renew(login); } catch (e) {
    if (e instanceof LostLogin) await put(key, { ...login, lost: true } satisfies Login);
    throw e;
  }
}
const tokenOf = (key: string) => async (fresh: boolean) => {
  const have = access.get(key);
  if (have && !fresh && Date.now() < have.until) return have.token;
  // Nhiều file tải cùng lúc thì chỉ hỏi Google một lần
  const task = renewing.get(key) ?? renewed(key).finally(() => renewing.delete(key));
  renewing.set(key, task);
  const next = await task;
  access.set(key, next);
  return next.token;
};
const drive = (c: DriveConfig): Place => {
  const key = loginKey(c), known = newKnown();
  return {
    kind: "drive", id: `drive:${c.rootId}`, label: `Google Drive (${c.path})`, path: `Google Drive/${c.path}`, need: "Google cần bạn đăng nhập lại để dùng Google Drive.",
    allowed: async () => { const l = await get<Login>(key); return l && !l.lost ? "granted" : "prompt"; },
    allow: () => signInAgain(c).then(() => "granted" as const, () => "denied" as const),
    open: (stop) => new DriveStore(c.rootId, tokenOf(key), stop, undefined, known),
  };
};
async function keep(client: Client, hint?: string) {
  const { login, access: now, email } = await signIn(client, hint), key = loginKey({ clientId: client.clientId, email });
  return { email, key, save: async () => { await put(key, login); access.set(key, now); } };
}
/** Đăng nhập lại đúng tài khoản cũ, vì tài khoản khác không thấy thư mục này. */
export async function signInAgain(c: DriveConfig) {
  const old = await get<Login>(loginKey(c));
  if (!old) throw new StoreError("key", "Hãy điền lại Client ID và Client secret.");
  const got = await keep(old, c.email);
  if (got.email !== c.email) throw new StoreError("key", `Bạn vừa đăng nhập ${got.email || "một tài khoản khác"}, còn thư mục backup nằm ở ${c.email}.`);
  await got.save();
  // Để biểu tượng và các trang khác xét lại
  await chrome.storage.local.set({ placeAt: Date.now() });
}
/** Đăng nhập, tạo thư mục (hoặc tìm lại thư mục cũ), rồi thử ghi và đọc. */
export async function connectDrive(input: Client & { path: string }): Promise<{ config: DriveConfig; accounts: number }> {
  const client = cleanClient(input), path = cleanPath(input.path), { email, key, save } = await keep(client);
  await save();
  const { rootId, accounts } = await checkDrive(tokenOf(key), path);
  return { config: { clientId: client.clientId, email, rootId, path }, accounts };
}
/** Để điền sẵn vào mẫu */
export async function loadDrive() {
  const config = await get<DriveConfig>("drive");
  return config ? { config, clientSecret: (await get<Login>(loginKey(config)))?.clientSecret ?? "" } : null;
}

/** Một nơi lưu chưa chắc đang dùng: vừa chọn xong, hoặc đang được chép sang */
export type Spot = { kind: "local"; folder: FileSystemDirectoryHandle } | { kind: "s3"; config: S3Config } | { kind: "drive"; config: DriveConfig };
export const placeOf = (s: Spot) => (s.kind === "s3" ? s3(s.config) : __DRIVE__ && s.kind === "drive" ? drive(s.config) : folder((s as Extract<Spot, { kind: "local" }>).folder));
/** Hai thư mục khác nhau vẫn có thể trùng tên, nên thư mục phải hỏi Chrome */
export const sameSpot = async (a: Spot, b: Spot) => (a.kind === "local" ? b.kind === "local" && a.folder.isSameEntry(b.folder) : placeOf(a).id === placeOf(b).id);
export async function loadSpot(): Promise<Spot | null> {
  const kind = await get<Kind>("kind");
  if (kind === "drive") { if (!__DRIVE__) return null; const config = await get<DriveConfig>("drive"); return config ? { kind, config } : null; }
  if (kind === "s3") { const config = await loadS3(); return config ? { kind: "s3", config } : null; }
  const root = await get<FileSystemDirectoryHandle>("root");
  return root ? { kind: "local", folder: root } : null;
}
/** Nơi đang chép sang. Còn ở đây nghĩa là chưa chuyển xong */
export const loadNext = async () => { const s = await get<Spot>("next"); return s && (__DRIVE__ || s.kind !== "drive") ? s : null; };
export const saveNext = (s: Spot) => put("next", s);
/** Dùng nơi này từ giờ. Ghi trong một lần, để tắt máy giữa chừng cũng không còn nơi nào dở dang. */
export const useSpot = (s: Spot) => tx("readwrite", (t) => {
  if (s.kind === "local") t.put(s.folder, "root"); else t.put(s.config, s.kind);
  t.put(s.kind, "kind");
  return t.delete("next");
});

export const loadPlace = async (): Promise<Place | null> => { const s = await loadSpot(); return s && placeOf(s); };
export const loadS3 = () => get<S3Config>("s3");
/** Lần đếm dung lượng gần nhất, và của nơi lưu nào. Để ở đây vì mã nơi lưu có địa chỉ máy chủ S3, mã thư mục Drive */
export type SavedUsed = Used & { place: string; at: number };
export const loadUsed = async () => (await get<SavedUsed>("used")) ?? null;
export const saveUsed = (u: SavedUsed) => put("used", u);
/** Thư mục đã chọn trước khi chuyển sang nơi khác */
export const lastFolder = async () => (await get<FileSystemDirectoryHandle>("root")) ?? null;
