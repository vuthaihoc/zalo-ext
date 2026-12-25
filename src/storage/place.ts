/**
 * Những nơi lưu đã nối: thư mục trên máy, S3, hoặc Google Drive, mỗi nơi có thể được mã hoá. Nối chỉ là nhớ địa chỉ và cách vào.
 * Trong đó một nơi là kho chính, nhiều nhất một nơi là bản sao. Đổi vai trò hay gỡ một nơi không đụng tới dữ liệu ở đó.
 */
import { messageOf } from "../core/errors.ts";
import type { Amount, Room, Used } from "../core/usage.ts";
import { checkDrive, cleanPath, DriveStore, newKnown } from "./drive.ts";
import { chromeSignIn, cleanClient, LostLogin, quietToken, renew, signIn, usePasted, type Access, type Client, type Login } from "./google.ts";
import { lockCode, type KeyFile, type Seal } from "../seal/key.ts";
import { keysFrom, openName } from "../seal/rclone.ts";
import { openLedger, type Ledger } from "./ledger.ts";
import { LocalStore } from "./local.ts";
import { Reach } from "./reach.ts";
import { S3Store, type S3Config } from "./s3.ts";
import { countAccounts, pickHome, plainPaths, SealedStore, SUB, type Found } from "./sealed.ts";
import { StoreError, type ListedStore } from "./store.ts";
import type { Ticket } from "./ticket.ts";

export type Kind = "local" | "s3" | "drive";
export interface Place {
  kind: Kind;
  /** Đổi nghĩa là một kho khác */
  id: string;
  /** Tên ngắn để ghép vào câu, ví dụ: thư mục ZaloKeep */
  label: string;
  /** Đường dẫn đầy đủ để chỉ cho người dùng xem */
  path: string;
  /** Mọi thứ được mã hoá trước khi ghi vào đây */
  sealed: boolean;
  /** Tài khoản Google giữ kho này. Chỉ để hiện trên màn hình, không ghi vào chrome.storage hay nhật ký */
  account?: string;
  /** Cần người dùng làm gì khi allowed() chưa phải "granted" */
  need: string;
  allowed(): Promise<PermissionState>;
  /** Phải gọi ngay trong thao tác bấm của người dùng */
  allow(): Promise<PermissionState>;
  /** sure: mở để ghi một lượt backup, chỉ khác ở Google Drive */
  open(stop?: AbortSignal, sure?: boolean): ListedStore;
  /** Cả tài khoản có bao nhiêu chỗ. Chỉ Google Drive cho hỏi */
  room?(): Promise<Room | null>;
}

/** Quyền thư mục chỉ cất được trong IndexedDB. Khoá S3, quyền Google và khoá mã hoá cũng để ở đây, vì mã chạy trong trang Zalo đọc được chrome.storage. */
const db = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open("kho-chat", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => { readonly result: T }) {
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
/** Đọc nhiều mục trong một lần, để không lẫn mục cũ với mục mới khi trang khác vừa đổi nơi lưu */
const getAll = (...keys: string[]) => tx("readonly", (s) => { const all = keys.map((k): IDBRequest<unknown> => s.get(k)); return { get result() { return all.map((r) => r.result); } }; });

// Kiểu dữ liệu DOM chưa có hai hàm này
type WithPermission = FileSystemDirectoryHandle & Record<"queryPermission" | "requestPermission", (o: { mode: "readwrite" }) => Promise<PermissionState>>;
const folder = (handle: FileSystemDirectoryHandle): Place => ({
  kind: "local", id: `local:${handle.name}`, label: `thư mục ${handle.name}`, path: handle.name, sealed: false, need: "Chrome cần bạn cho phép ghi vào thư mục backup.",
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
    kind: "s3", id: `s3:${c.endpoint}/${path}`, label: `S3 ${path}`, path: `s3://${path}`, sealed: false, need: "Chrome cần bạn cho phép kết nối tới kho S3.",
    allowed: () => granted(origins),
    allow: async () => ((await chrome.permissions.request({ origins })) ? "granted" : "denied"),
    open: (stop) => new S3Store(c, stop),
  };
};

/** Thư mục trên Drive. Quyền đăng nhập cất riêng, theo tài khoản, vì nó đổi mỗi lần đăng nhập lại. clientId là CHROME khi đăng nhập bằng tài khoản Google của Chrome. */
export interface DriveConfig { clientId: string; email: string; rootId: string; path: string }
export const CHROME = "chrome";
/** Chrome giữ quyền thay cho extension, nên chỉ cần nhớ là đang đăng nhập hay đã mất */
interface ChromeLogin { lost?: true }
const loginKey = (c: Pick<DriveConfig, "clientId" | "email">) => `google:${c.clientId}:${c.email}`;
/** Quyền ngắn hạn, chỉ giữ trong bộ nhớ của trang này */
const access = new Map<string, Access>(), renewing = new Map<string, Promise<Access>>();
const byChrome = (key: string) => key.startsWith(`google:${CHROME}:`);
/** old: quyền vừa bị Google từ chối */
async function renewed(key: string, old?: string): Promise<Access> {
  const login = await get<Login | ChromeLogin>(key);
  if (!login) throw new StoreError("key", "Chưa đăng nhập Google. Hãy mở Nơi lưu và đăng nhập.");
  try {
    const got = await (byChrome(key) ? quietToken(old) : renew(login as Login));
    if (login.lost) await put(key, { ...login, lost: undefined });
    return got;
  } catch (e) {
    if (e instanceof LostLogin && !login.lost) await put(key, { ...login, lost: true });
    throw e;
  }
}
/** Chrome vừa mở có thể chưa kịp nạp tài khoản, hoặc người dùng đã tự đăng nhập lại vào Chrome: lâu lâu hỏi lại, khỏi bắt họ bấm. */
const triedAgain = new Map<string, number>();
async function stillLost(key: string) {
  if (!byChrome(key) || Date.now() - (triedAgain.get(key) ?? 0) < 60_000) return true;
  triedAgain.set(key, Date.now());
  return tokenOf(key)(true).then(() => false, () => true);
}
const tokenOf = (key: string) => async (fresh: boolean) => {
  const have = access.get(key);
  if (have && !fresh && Date.now() < have.until) return have.token;
  // Nhiều file tải cùng lúc thì chỉ hỏi Google một lần
  const task = renewing.get(key) ?? renewed(key, fresh ? have?.token : undefined).finally(() => renewing.delete(key));
  renewing.set(key, task);
  const next = await task;
  access.set(key, next);
  return next.token;
};
const drive = (c: DriveConfig, plain?: (path: string) => string): Place => {
  const key = loginKey(c), known = newKnown();
  return {
    kind: "drive", id: `drive:${c.rootId}`, label: `Google Drive (${c.path})`, path: `Google Drive/${c.path}`, sealed: false, account: c.email, need: "Google cần bạn đăng nhập lại để dùng Google Drive.",
    allowed: async () => { const l = await get<Login | ChromeLogin>(key); return l && !(l.lost && (await stillLost(key))) ? "granted" : "prompt"; },
    allow: () => signInAgain(c).then(() => "granted" as const, () => "denied" as const),
    open: (stop, sure) => new DriveStore(c.rootId, tokenOf(key), stop, undefined, known, sure, plain),
    room: () => new DriveStore(c.rootId, tokenOf(key)).room(),
  };
};
/** Cách đăng nhập người dùng chọn. refreshToken để trống thì mở cửa sổ đăng nhập. */
export type SignIn = { by: "chrome" } | ({ by: "own"; refreshToken: string } & Client);
async function keep(how: SignIn, hint?: string) {
  const got: { login: Login | ChromeLogin; access: Access; email: string } = how.by === "chrome" ? { login: {}, ...(await chromeSignIn()) } : how.refreshToken ? await usePasted(how, how.refreshToken) : await signIn(how, hint);
  const clientId = how.by === "chrome" ? CHROME : how.clientId, key = loginKey({ clientId, email: got.email });
  return { clientId, email: got.email, key, save: async () => { await put(key, got.login); access.set(key, got.access); } };
}
/** Đăng nhập lại đúng tài khoản cũ, vì tài khoản khác không thấy thư mục này. */
export async function signInAgain(c: DriveConfig) {
  const old = c.clientId === CHROME ? null : await get<Login>(loginKey(c));
  if (old === undefined) throw new StoreError("key", "Hãy điền lại Client ID và Client secret.");
  if (old?.pasted) throw new StoreError("key", 'Refresh token đã hết dùng được. Bấm "Sửa kết nối" để dán cái mới, hoặc để trống ô đó rồi đăng nhập bằng cửa sổ Google.');
  const got = await keep(old ? { by: "own", clientId: old.clientId, clientSecret: old.clientSecret, refreshToken: "" } : { by: "chrome" }, c.email);
  if (got.email !== c.email) throw new StoreError("key", `Bạn vừa đăng nhập ${got.email || "một tài khoản khác"}, còn thư mục backup nằm ở ${c.email}.`);
  await got.save();
  // Để biểu tượng và các trang khác xét lại
  await chrome.storage.local.set({ placeAt: Date.now() });
}
/** Đăng nhập, tạo thư mục (hoặc tìm lại thư mục cũ), rồi thử ghi và đọc. seal: xem pickHome. */
export async function connectDrive(how: SignIn, folder: string, seal = false): Promise<{ config: DriveConfig; found: Found; /** Thư mục mẹ đang có bản thường, khi bản mã hoá phải nằm trong thư mục con */ above?: DriveConfig }> {
  const path = cleanPath(folder), { clientId, email, key, save } = await keep(how.by === "own" ? { by: "own", ...cleanClient(how), refreshToken: how.refreshToken.trim() } : how);
  await save();
  const look = async (path: string, inside?: string) => { const { rootId, found } = await checkDrive(tokenOf(key), path, undefined, undefined, inside); return { config: { clientId, email, rootId, path }, found }; };
  const here = await look(path), got = await pickHome(here, seal, () => look(`${path}/${SUB}`, here.config.rootId));
  return { ...got, ...(got !== here && here.found.accounts && { above: here.config }) };
}
/** Để điền sẵn vào mẫu. Bỏ trống thì lấy Client ID riêng đã dùng cho một nơi khác, khỏi phải chép lại */
export async function loadDrive(of?: DriveConfig) {
  const config = of ?? (await loadHomes()).list.map((c) => c.spot).findLast((s): s is Extract<Spot, { kind: "drive" }> => s.kind === "drive" && s.config.clientId !== CHROME)?.config;
  if (!config) return null;
  const own = config.clientId === CHROME ? undefined : await get<Login>(loginKey(config));
  return { config, clientSecret: own?.clientSecret ?? "", refreshToken: of && own?.pasted ? own.refreshToken : "" };
}

/** Để chép chuỗi xác thực. Google không còn nhận lần đăng nhập đó thì không đưa vào, để nơi dán tự mở cửa sổ đăng nhập. */
export async function ticketOf(s: Exclude<Spot, { kind: "local" }>): Promise<Ticket> {
  const seal = !!s.seal;
  if (s.kind === "s3") return { kind: "s3", seal, config: s.config };
  const { clientId, email, path } = s.config, l = clientId === CHROME ? undefined : await get<Login>(loginKey(s.config));
  if (clientId !== CHROME && !l) throw new StoreError("key", "Chưa đăng nhập Google. Hãy đăng nhập lại rồi chép.");
  return { kind: "drive", seal, path, email, ...(l && { own: { clientId: l.clientId, clientSecret: l.clientSecret, refreshToken: l.lost ? "" : l.refreshToken } }) };
}

/** Một nơi lưu chưa chắc đang dùng: vừa chọn xong, hoặc đang được chép sang. Có seal thì nơi đó được mã hoá. */
export type Spot = ({ kind: "local"; folder: FileSystemDirectoryHandle } | { kind: "s3"; config: S3Config } | { kind: "drive"; config: DriveConfig }) & { seal?: Seal };
export function placeOf(s: Spot): Place {
  const { seal } = s, keys = seal && keysFrom(seal.raw);
  const p = s.kind === "s3" ? s3(s.config) : __DRIVE__ && s.kind === "drive" ? drive(s.config, keys && plainPaths(keys)) : folder((s as Extract<Spot, { kind: "local" }>).folder);
  return keys ? { ...p, id: `${p.id}#${keys.id}`, sealed: true, open: (stop, sure) => new SealedStore(p.open(stop, sure), keys, seal!.file, (f) => void learn(s, f).catch(() => {})) } : p;
}
const homeId = (s: Exclude<Spot, { kind: "local" }>) => (s.kind === "s3" ? `${s.config.endpoint}/${s.config.bucket}/${s.config.prefix}` : s.config.rootId);
/** Cùng một chỗ, chưa xét khoá. Hai thư mục khác nhau vẫn có thể trùng tên, nên thư mục phải hỏi Chrome */
export const sameHome = async (a: Spot, b: Spot) => (a.kind === "local" ? b.kind === "local" && a.folder.isSameEntry(b.folder) : b.kind === a.kind && homeId(a) === homeId(b));
/** Nơi vừa điền xong. above: thư mục mẹ đang có bản thường, khi bản mã hoá phải nằm trong thư mục con; dùng rồi thì nhắc xoá bản đó, xem OldCopy */
export type Next = Spot & { above?: Spot };

// ---- Danh sách nơi đã nối, và vai trò ----

export type Role = "main" | "copy";
/** Một nơi đã nối. id chỉ có nghĩa trên máy này, không nói gì về địa chỉ, nên dùng được ở mọi chỗ khác */
export interface Conn { id: string; /** Lúc nối */ at: number; spot: Spot; above?: Spot; /** Lần đếm dung lượng gần nhất */ count?: Count }
export interface Count extends Amount { at: number }
/** Việc đang làm giữa các nơi, xem engine/shift.ts. Còn ở đây nghĩa là chưa xong, bấm chạy lại thì làm tiếp từ chỗ dở. */
export type Plan =
  /** Chép một lần, không đổi vai trò */
  | { do: "send"; from: string; to: string }
  /** Đặt làm kho chính. old: chép hết tin cũ sang, hay để nguyên ở nơi cũ */
  | { do: "main"; to: string; old: "all" | "leave" }
  /** Bản sao và kho chính đổi chỗ cho nhau */
  | { do: "swap"; to: string }
  /** Thay bản sao đang giữ thứ kho chính không có: chép phần đó sang nơi mới trước */
  | { do: "copy"; from: string; to: string };
interface Homes {
  list: Conn[]; main?: string; copy?: string; plan?: Plan;
  /** Sổ chép của từng cặp nơi, theo thứ tự chép. of: địa chỉ của cặp lúc ghi sổ, khác đi thì sổ hết đúng */
  books?: Record<string, { db: string; of: string }>;
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Bản trước 0.21 nhớ một kho chính, một bản sao, và địa chỉ dùng gần nhất của mỗi loại. Đổi sang danh sách một lần, người dùng không phải nối lại gì. */
const WAS = ["kind", "root", "s3", "drive", "seal", "copy", "copyOf", "next"];
async function fromOld(): Promise<Homes> {
  const [kind, folder, s3, drive, seal, copy, pair, next] = (await getAll(...WAS)) as [Kind?, FileSystemDirectoryHandle?, S3Config?, DriveConfig?, Seal?, Spot?, string?, (Next & { stay?: true; leave?: true })?];
  const all: Partial<Record<Kind, Spot>> = { ...(folder && { local: { kind: "local", folder } }), ...(s3 && { s3: { kind: "s3", config: s3 } }), ...(drive && { drive: { kind: "drive", config: drive } }) };
  const h: Homes = { list: [], books: {} }, main = all[kind ?? "local"];
  const add = async (spot: Spot, above?: Spot) => {
    for (const c of h.list) if (await sameHome(c.spot, spot)) return c.id;
    return h.list[h.list.push({ id: newId(), at: Date.now(), spot, ...(above && { above }) }) - 1]!.id;
  };
  if (main) h.main = await add({ ...main, ...(seal && { seal }) });
  if (copy) h.copy = await add(copy);
  if (h.copy && h.copy === h.main) delete h.copy;
  if (h.main && h.copy && pair) h.books![`${h.main}>${h.copy}`] = { db: "kho-chat-copy", of: pair };
  if (next) {
    // Đang chuyển kho dở: nơi mới nằm sẵn trong danh sách, những gì đã chép thì sổ còn nhớ
    const { above, stay: _, leave: __, ...spot } = next, to = await add(spot, above);
    if (h.main && main && to !== h.main) h.books![`${h.main}>${to}`] = { db: "kho-chat-move", of: pairOf(h.list.find((c) => c.id === h.main)!, h.list.find((c) => c.id === to)!) };
  }
  for (const s of Object.values(all)) await add(s); // những nơi từng dùng
  return h;
}
async function homes(): Promise<Homes> {
  const h = await get<Homes>("homes");
  if (h) return h;
  const first = await fromOld();
  return edit((h) => h, first);
}
/** Đọc rồi sửa danh sách trong cùng một lần ghi: trang Cài đặt và trang ẩn cùng sửa thì không đè nhau, tắt máy giữa chừng cũng không dở dang */
async function edit<T>(fn: (h: Homes, s: IDBObjectStore) => T, first?: Homes): Promise<T> {
  if (!first) await homes();
  const d = await db();
  try {
    return await new Promise<T>((ok, no) => {
      const t = d.transaction("kv", "readwrite"), s = t.objectStore("kv"), r = s.get("homes") as IDBRequest<Homes | undefined>;
      let out: T;
      r.onsuccess = () => {
        const h = r.result ?? first ?? { list: [] };
        try { out = fn(h, s); } catch (e) { no(e); return t.abort(); }
        s.put(h, "homes");
        if (first) for (const k of WAS) s.delete(k); // trong đó có khoá S3: gỡ kết nối rồi thì không được còn sót lại
      };
      t.oncomplete = () => ok(out);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally { d.close(); }
}

export interface Around { list: Conn[]; main: Conn | null; copy: Conn | null; plan: Plan | null }
export async function loadHomes(): Promise<Around> {
  const h = await homes(), list = h.list.filter((c) => __DRIVE__ || c.spot.kind !== "drive"), of = (id?: string) => list.find((c) => c.id === id) ?? null, main = of(h.main), copy = of(h.copy);
  return { list: [...[main, copy].filter((c) => c !== null), ...list.filter((c) => c !== main && c !== copy)], main, copy, plan: h.plan ?? null };
}
export const loadSpot = async () => (await loadHomes()).main?.spot ?? null;
export const loadCopy = async () => (await loadHomes()).copy?.spot ?? null;

/** Thêm một nơi vào danh sách. Đã có đúng chỗ đó rồi thì chỉ nhớ lại cách vào. Chưa ghi gì vào đó, và chưa có vai trò nào */
export async function connect({ above, ...spot }: Next): Promise<Conn> {
  let had: string | undefined;
  for (const c of (await loadHomes()).list) if (!had && (await sameHome(c.spot, spot))) had = c.id;
  return edit((h) => {
    const i = h.list.findIndex((c) => c.id === had), old = h.list[i], up = above ?? old?.above;
    const c: Conn = { id: old?.id ?? newId(), at: old?.at ?? Date.now(), spot, ...(up && { above: up }), ...(old?.count && { count: old.count }) };
    if (old) h.list[i] = c; else h.list.push(c);
    return c;
  });
}
/** Đặt vai trò. copy: bỏ trống là giữ như cũ, null là không còn bản sao */
export async function assign(next: { main?: string; copy?: string | null }) {
  const now = await loadHomes(), of = (id: string) => now.list.find((c) => c.id === id) ?? null;
  const main = next.main ? of(next.main) : now.main, second = next.copy === undefined ? now.copy : next.copy === null ? null : of(next.copy), copy = second && second.id !== main?.id ? second : null;
  // Bật mã hoá mà bản thường còn nằm trên mạng thì phải nhắc xoá, xem OldCopy
  const bare = (was: Conn | null, is: Conn | null) => (!is?.spot.seal || was?.id === is.id ? undefined : was && !was.spot.seal && was.spot.kind !== "local" && was.id !== main?.id && was.id !== copy?.id ? was.spot : is.above);
  const left = bare(now.main, main) ?? bare(now.copy, copy), old = await loadOld();
  let back = false;
  for (const c of [main, copy]) if (old && c && !c.spot.seal && (await sameHome(old, c.spot))) back = true;
  await edit((h, s) => {
    h.main = main?.id; h.copy = copy?.id;
    delete h.plan;
    if (left) s.put(left, "old"); else if (back) s.delete("old");
  });
}
export const savePlan = (plan: Plan | null) => edit((h) => { if (plan) h.plan = plan; else delete h.plan; });
/** Quên một nơi: địa chỉ, cách đăng nhập, sổ chép. Dữ liệu ở đó còn nguyên, và khoá mã hoá vẫn được giữ, xem Kept */
export async function forget(id: string) {
  const { list } = await loadHomes(), gone = list.find((c) => c.id === id);
  if (!gone) return;
  const key = gone.spot.kind === "drive" ? loginKey(gone.spot.config) : null, shared = list.some((c) => c !== gone && c.spot.kind === "drive" && loginKey(c.spot.config) === key);
  const books = await edit((h, s) => {
    const mine = Object.entries(h.books ?? {}).filter(([pair]) => pair.split(">").includes(id));
    h.list = h.list.filter((c) => c.id !== id);
    if (h.copy === id) delete h.copy;
    if (h.plan && [h.plan.to, "from" in h.plan ? h.plan.from : ""].includes(id)) delete h.plan;
    for (const [pair] of mine) delete h.books![pair];
    if (key && !shared) s.delete(key);
    return mine.map(([, b]) => b.db);
  });
  if (key && !shared) access.delete(key);
  for (const db of books) await openLedger(db).clear().catch(() => {});
}

const pairOf = (from: Conn, to: Conn) => `${placeOf(from.spot).id} ${placeOf(to.spot).id}`;
/** Sổ chép từ nơi này sang nơi kia. fresh: sổ còn trống, vì chưa chép lần nào hoặc một trong hai nơi đã là kho khác */
export async function bookOf(from: Conn, to: Conn): Promise<{ ledger: Ledger; fresh: boolean }> {
  const pair = `${from.id}>${to.id}`, of = pairOf(from, to), had = (await homes()).books?.[pair], db = had?.db ?? `kho-chat-so-${from.id}-${to.id}`, ledger = openLedger(db), fresh = had?.of !== of;
  if (fresh) { await ledger.clear(); await edit((h) => { (h.books ??= {})[pair] = { db, of }; }); }
  return { ledger, fresh };
}
/** Nơi kia đang giữ bao nhiêu file của mình, cộng từ sổ chép nên không phải hỏi mạng. Kể cả những file nay chỉ nơi kia có. null khi chưa có sổ. Chỉ đọc, vì trang khác có thể đang chép */
export async function copiedTo(from: Conn, to: Conn): Promise<Amount | null> {
  const book = (await homes()).books?.[`${from.id}>${to.id}`];
  if (book?.of !== pairOf(from, to)) return null;
  const all = { files: 0, bytes: 0 };
  for (const r of (await openLedger(book.db).all()).values()) if (r.ok) { all.files++; all.bytes += r.there ?? r.size; }
  return all;
}

const under = (a: string, b: string) => (b.startsWith(a) ? b.slice(a.length) : null);
/** b nằm bên trong a: đường dẫn tính từ a, "" khi trùng chỗ. null khi không nằm trong */
export async function inside(a: Spot, b: Spot): Promise<string | null> {
  if (await sameHome(a, b)) return "";
  if (a.kind === "s3" && b.kind === "s3") return sameRoof(a, b) ? under(a.config.prefix, b.config.prefix) : null;
  if (a.kind === "drive" && b.kind === "drive") return sameRoof(a, b) ? under(`${a.config.path}/`, b.config.path) : null;
  return a.kind === "local" && b.kind === "local" ? (await a.folder.resolve(b.folder))?.join("/") ?? null : null;
}
/** Bản sao mà nằm chung chỗ với kho chính thì mất một là mất cả hai, và lần liệt kê kho này sẽ thấy cả kho kia. */
export async function tooClose(a: Pick<Conn, "spot" | "above">, b: Pick<Conn, "spot" | "above">) {
  if ((await inside(a.spot, b.spot)) !== null || (await inside(b.spot, a.spot)) !== null) return true;
  return !!(a.above && (await sameHome(a.above, b.spot))) || !!(b.above && (await sameHome(b.above, a.spot)));
}
/** Khác chỗ nhưng chung một tài khoản: mất tài khoản đó thì vẫn mất cả hai */
export const sameRoof = (a: Spot, b: Spot) => (a.kind === "s3" && b.kind === "s3" ? a.config.endpoint === b.config.endpoint && a.config.bucket === b.config.bucket : a.kind === "drive" && b.kind === "drive" && a.config.email === b.config.email);

// ---- Khoá mã hoá ----

/** Mọi khoá máy này từng dùng, kể cả khi đã chuyển sang kho khác. Không bao giờ tự xoá: có thể đây là nơi duy nhất còn giữ khoá đó. */
export interface Kept extends Seal { /** Lúc bắt đầu dùng */ at: number }
export const loadKept = async () => Object.values((await get<Record<string, Kept>>("keys")) ?? {}).sort((a, b) => b.at - a.at);
async function remember(seal: Seal) {
  const all = (await get<Record<string, Kept>>("keys")) ?? {}, { id } = seal.file;
  await put("keys", { ...all, [id]: { at: all[id]?.at ?? Date.now(), code: seal.code, raw: seal.raw, file: seal.file } satisfies Kept });
}
/** Đổi file khoá đang nhớ của một nơi. Hai nơi dùng chung khoá thì mỗi nơi vẫn có file khoá riêng. */
async function noteFile(spot: Spot, file: KeyFile) {
  const ids: string[] = [];
  for (const c of (await loadHomes()).list) if (c.spot.seal?.file.id === file.id && (await sameHome(c.spot, spot))) ids.push(c.id);
  if (ids.length) await edit((h) => { for (const c of h.list) if (ids.includes(c.id) && c.spot.seal) c.spot = { ...c.spot, seal: { ...c.spot.seal, file } }; });
  return ids.length > 0;
}
/** Máy khác vừa đổi mật khẩu của nơi này */
async function learn(spot: Spot, file: KeyFile) { if (await noteFile(spot, file)) await remember({ ...spot.seal!, file }); }
/** Khoá máy này đang có mà mở được kho vừa xem */
export async function keyFor(found: Found): Promise<Seal | null> {
  const all = await loadKept(), { lock, strange } = found;
  if (lock) { const k = all.find((x) => x.file.id === lock.id); return k ? { code: k.code, raw: k.raw, file: lock } : null; }
  return strange.length ? all.find((x) => { const keys = keysFrom(x.raw); return strange.some((n) => openName(keys, n) !== null); }) ?? null : null;
}
/** Cất khoá vào máy rồi ghi file khoá vào kho. Trả về nơi lưu đã sẵn sàng dùng, và số tài khoản đã có backup trong đó. */
export async function sealSpot(spot: Next, { code, raw, file }: Seal): Promise<{ spot: Next; accounts: number }> {
  const seal = { code, raw, file }, next = { ...spot, seal }, store = placeOf(next).open() as SealedStore;
  await remember(seal); // trước khi ghi, để không bao giờ có kho mà máy này không giữ khoá
  await store.settle();
  return { spot: next, accounts: countAccounts(await store.list("")) };
}
/** Đổi mật khẩu ở mọi nơi đã nối đang dùng khoá này. Chỉ viết lại file khoá; mã khôi phục giữ nguyên. */
export async function changePassword(password: string, id: string) {
  const all = (await loadHomes()).list.map((c) => c.spot).filter((s): s is Spot & { seal: Seal } => s.seal?.file.id === id);
  if (!all.length) throw new StoreError("key", "Nơi lưu này không được mã hoá.");
  const { code, file: { maxName } } = all[0]!.seal, file = await lockCode(code, password, maxName), done: string[] = [], not: string[] = [];
  for (const spot of all) {
    const { label } = placeOf(spot);
    try { await (placeOf(spot).open() as SealedStore).relock(file); } catch (e) {
      if (all.length === 1) throw e;
      not.push(`${label}: ${messageOf(e)}`);
      continue;
    }
    await noteFile(spot, file);
    await remember({ ...spot.seal, file });
    done.push(label);
  }
  if (not.length) throw new StoreError("other", `${done.length ? `Đã đổi mật khẩu ở ${done.join(", ")}, nhưng chưa` : "Chưa"} đổi được ở ${not.join(" Và ở ")} Ở đó vẫn dùng mật khẩu cũ. Kết nối lại được thì đổi một lần nữa.`);
}
/** Bản thường còn nằm ở nơi lưu cũ sau khi bật mã hoá */
export const loadOld = async () => (await get<Spot>("old")) ?? null;
export const dropOld = () => tx("readwrite", (t) => t.delete("old"));

/** Kho chính đang dùng. open chỉ mở kho chính; whole đọc được cả phần cũ đang nằm ở bản sao */
export interface Main extends Place { whole: Place["open"]; /** Bản sao đang nối */ copy?: string }
export const loadPlace = async (): Promise<Main | null> => {
  const h = await loadHomes(), copy = h.copy && placeOf(h.copy.spot), main = h.main && placeOf(h.main.spot);
  return main && { ...main, ...(copy && { copy: copy.id }), whole: (stop, sure) => new Reach(main.open(stop, sure), copy && { id: copy.id, label: copy.label, open: () => copy.open(stop) }) };
};
/** Lần đếm dung lượng gần nhất, và của nơi lưu nào. Để ở đây vì mã nơi lưu có địa chỉ máy chủ S3, mã thư mục Drive */
export type SavedUsed = Used & { place: string; at: number; /** Phần cũ nằm ở nơi khác nên không nằm trong số này */ away?: { since: string; label: string }; /** Đã dọn khỏi máy bao nhiêu */ cleaned?: { files: number; bytes: number; before: string; label: string } };
export const loadUsed = async () => (await get<SavedUsed>("used")) ?? null;
/** Ghi cả vào danh sách nơi lưu, để nơi này thôi làm kho chính thì vẫn còn số */
export const saveUsed = (u: SavedUsed) => edit((h, s) => {
  s.put(u, "used");
  for (const c of h.list) if (placeOf(c.spot).id === u.place) c.count = { files: u.files, bytes: u.bytes, at: u.at };
});
export const saveCount = (id: string, count: Count) => edit((h) => { for (const c of h.list) if (c.id === id) c.count = count; });
