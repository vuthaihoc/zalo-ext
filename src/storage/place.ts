/** Nơi lưu đang dùng, và bản sao của nó nếu có: thư mục trên máy, S3, hoặc Google Drive, mỗi nơi có thể được mã hoá. Đổi nơi lưu không đụng tới dữ liệu ở nơi cũ. */
import { messageOf } from "../core/errors.ts";
import type { Used } from "../core/usage.ts";
import { checkDrive, cleanPath, DriveStore, newKnown } from "./drive.ts";
import { chromeSignIn, cleanClient, LostLogin, quietToken, renew, signIn, usePasted, type Access, type Client, type Login } from "./google.ts";
import { lockCode, type KeyFile, type Seal } from "../seal/key.ts";
import { keysFrom, openName } from "../seal/rclone.ts";
import { LocalStore } from "./local.ts";
import { Reach } from "./reach.ts";
import { S3Store, type S3Config } from "./s3.ts";
import { countAccounts, pickHome, plainPaths, SealedStore, SUB, type Found } from "./sealed.ts";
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
  if (old?.pasted) throw new StoreError("key", "Hãy dán refresh token mới vào mẫu bên dưới, hoặc xoá ô đó để đăng nhập bằng cửa sổ Google.");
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
/** Để điền sẵn vào mẫu. Bỏ trống thì lấy Drive dùng làm nơi lưu gần nhất */
export async function loadDrive(of?: DriveConfig) {
  const config = of ?? (await get<DriveConfig>("drive"));
  if (!config) return null;
  const own = config.clientId === CHROME ? undefined : await get<Login>(loginKey(config));
  return { config, clientSecret: own?.clientSecret ?? "", refreshToken: own?.pasted ? own.refreshToken : "" };
}

/** Một nơi lưu chưa chắc đang dùng: vừa chọn xong, hoặc đang được chép sang. Có seal thì nơi đó được mã hoá. */
export type Spot = ({ kind: "local"; folder: FileSystemDirectoryHandle } | { kind: "s3"; config: S3Config } | { kind: "drive"; config: DriveConfig }) & { seal?: Seal };
export function placeOf(s: Spot): Place {
  const { seal } = s, keys = seal && keysFrom(seal.raw);
  const p = s.kind === "s3" ? s3(s.config) : __DRIVE__ && s.kind === "drive" ? drive(s.config, keys && plainPaths(keys)) : folder((s as Extract<Spot, { kind: "local" }>).folder);
  return keys ? { ...p, id: `${p.id}#${keys.id}`, sealed: true, open: (stop, sure) => new SealedStore(p.open(stop, sure), keys, seal!.file, (f) => void learn(s, f).catch(() => {})) } : p;
}
/** Cùng một chỗ, chưa xét khoá. Hai thư mục khác nhau vẫn có thể trùng tên, nên thư mục phải hỏi Chrome */
export const sameHome = async (a: Spot, b: Spot) => (a.kind === "local" ? b.kind === "local" && a.folder.isSameEntry(b.folder) : placeOf({ ...a, seal: undefined }).id === placeOf({ ...b, seal: undefined }).id);
/** Cùng một kho: cùng chỗ, và cùng để thường hoặc cùng một khoá */
export const sameSpot = async (a: Spot, b: Spot) => a.seal?.file.id === b.seal?.file.id && sameHome(a, b);
export async function loadSpot(): Promise<Spot | null> {
  const [kind, root, s3, drive, seal] = (await getAll("kind", "root", "s3", "drive", "seal")) as [Kind?, FileSystemDirectoryHandle?, S3Config?, DriveConfig?, Seal?], own = seal && { seal };
  if (kind === "drive") return __DRIVE__ && drive ? { kind, config: drive, ...own } : null;
  if (kind === "s3") return s3 ? { kind, config: s3, ...own } : null;
  return root ? { kind: "local", folder: root, ...own } : null;
}
/** Nơi vừa chọn. above: thư mục mẹ đang có bản thường, khi bản mã hoá phải nằm trong thư mục con; dùng xong thì nhắc xoá bản đó, xem OldCopy */
export type Next = Spot & { above?: Spot; /** Nơi đang dùng ở lại làm bản sao, không phải chép lên đó từ đầu */ stay?: true; /** Để cả phần cũ ở lại đó, không chép sang, xem engine/leave.ts */ leave?: true };
/** Nơi đang chép sang. Còn ở đây nghĩa là chưa chuyển xong */
export const loadNext = async () => { const s = await get<Next>("next"); return s && (__DRIVE__ || s.kind !== "drive") ? s : null; };
export const saveNext = (s: Next) => put("next", s);
export const dropNext = () => tx("readwrite", (t) => t.delete("next"));
/** Dùng nơi này từ giờ. Ghi trong một lần, để tắt máy giữa chừng cũng không còn nơi nào dở dang. */
export async function useSpot(s: Next) {
  const now = await loadSpot(), old = await loadOld(), copy = await loadCopy();
  // Vừa bật mã hoá mà bản thường còn nằm trên mạng thì phải nhắc xoá, xem OldCopy
  const left = s.seal && now && !now.seal && now.kind !== "local" ? now : s.above, back = old && !s.seal && (await sameHome(old, s));
  // Bản sao vừa thành kho chính thì không còn là bản sao nữa. Kho chính đổi chỗ thì sổ chép cũ hết đúng
  const taken = copy && (await sameHome(copy, s)), moved = !now || !(await sameSpot(now, s));
  const stay = s.stay && now && !copy && !(await tooClose(s, now));
  await tx("readwrite", (t) => {
    if (s.kind === "local") t.put(s.folder, "root"); else t.put(s.config, s.kind);
    t.put(s.kind, "kind");
    if (s.seal) t.put(s.seal, "seal"); else t.delete("seal");
    if (left) t.put(left, "old"); else if (back) t.delete("old");
    if (taken) t.delete("copy"); else if (stay) t.put(now, "copy");
    if (moved) t.delete("copyOf");
    return t.delete("next");
  });
}

// ---- Bản sao ----

/** Nơi giữ bản sao của kho chính */
export const loadCopy = async () => { const s = await get<Spot>("copy"); return s && (__DRIVE__ || s.kind !== "drive") ? s : null; };
/** Dùng nơi này làm bản sao. Phải khác chỗ với kho chính, xem tooClose. */
export async function useCopy({ above, stay: _, leave: __, ...s }: Next) {
  const old = await loadOld(), now = await loadCopy(), left = s.seal && now && !now.seal && now.kind !== "local" && !(await sameHome(now, s)) ? now : above, back = old && !s.seal && (await sameHome(old, s));
  const moved = !now || !(await sameSpot(now, s));
  await tx("readwrite", (t) => {
    if (left) t.put(left, "old"); else if (back) t.delete("old");
    if (moved) t.delete("copyOf");
    return t.put(s, "copy");
  });
}
export const dropCopy = () => tx("readwrite", (t) => { t.delete("copyOf"); return t.delete("copy"); });
/** Bản sao mà nằm chung chỗ với kho chính thì mất một là mất cả hai, và lần liệt kê kho này sẽ thấy cả kho kia. */
export async function tooClose(main: Spot, copy: Next) {
  if ((await sameHome(main, copy)) || (copy.above && (await sameHome(main, copy.above)))) return true;
  if (main.kind === "s3" && copy.kind === "s3") return sameRoof(main, copy) && (copy.config.prefix.startsWith(main.config.prefix) || main.config.prefix.startsWith(copy.config.prefix));
  return main.kind === "local" && copy.kind === "local" && !!((await main.folder.resolve(copy.folder)) ?? (await copy.folder.resolve(main.folder)));
}
/** Khác chỗ nhưng chung một tài khoản: mất tài khoản đó thì vẫn mất cả hai */
export const sameRoof = (a: Spot, b: Spot) => (a.kind === "s3" && b.kind === "s3" ? a.config.endpoint === b.config.endpoint && a.config.bucket === b.config.bucket : a.kind === "drive" && b.kind === "drive" && a.config.email === b.config.email);
/** Sổ chép bản sao đang ghi cho cặp nơi lưu nào. Khác đi thì phải bỏ sổ, rồi so lại hai bên */
export const loadPair = () => get<string>("copyOf");
export const savePair = (pair: string) => put("copyOf", pair);

// ---- Khoá mã hoá ----

/** Mọi khoá máy này từng dùng, kể cả khi đã chuyển sang kho khác. Không bao giờ tự xoá: có thể đây là nơi duy nhất còn giữ khoá đó. */
export interface Kept extends Seal { /** Lúc bắt đầu dùng */ at: number }
export const loadKept = async () => Object.values((await get<Record<string, Kept>>("keys")) ?? {}).sort((a, b) => b.at - a.at);
async function remember(seal: Seal) {
  const all = (await get<Record<string, Kept>>("keys")) ?? {}, { id } = seal.file;
  await put("keys", { ...all, [id]: { at: all[id]?.at ?? Date.now(), code: seal.code, raw: seal.raw, file: seal.file } satisfies Kept });
}
/** Đổi file khoá đang nhớ của một nơi: kho chính, bản sao, hoặc không nơi nào khi vừa chuyển đi chỗ khác. Hai nơi dùng chung khoá thì mỗi nơi vẫn có file khoá riêng. */
async function noteFile(spot: Spot, file: KeyFile) {
  const main = await loadSpot(), copy = await loadCopy();
  if (main?.seal?.file.id === file.id && (await sameHome(main, spot))) await put("seal", { ...main.seal, file });
  else if (copy?.seal?.file.id === file.id && (await sameHome(copy, spot))) await put("copy", { ...copy, seal: { ...copy.seal, file } });
  else return false;
  return true;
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
/** Đổi mật khẩu ở mọi nơi đang dùng khoá này. Chỉ viết lại file khoá; mã khôi phục giữ nguyên. */
export async function changePassword(password: string, id: string) {
  const all = [await loadSpot(), await loadCopy()].filter((s): s is Spot & { seal: Seal } => s?.seal?.file.id === id);
  if (!all.length) throw new StoreError("key", "Nơi lưu này không được mã hoá.");
  const { code, file: { maxName } } = all[0]!.seal, file = await lockCode(code, password, maxName), done: string[] = [];
  for (const spot of all) {
    const { label } = placeOf(spot);
    try { await (placeOf(spot).open() as SealedStore).relock(file); } catch (e) {
      if (!done.length) throw e;
      throw new StoreError("other", `Đã đổi mật khẩu ở ${done.join()}, nhưng chưa đổi được ở ${label}: ${messageOf(e)} Ở đó vẫn dùng mật khẩu cũ. Kết nối lại được thì đổi một lần nữa.`);
    }
    await noteFile(spot, file);
    await remember({ ...spot.seal, file });
    done.push(label);
  }
}
/** Bản thường còn nằm ở nơi lưu cũ sau khi bật mã hoá */
export const loadOld = async () => (await get<Spot>("old")) ?? null;
export const dropOld = () => tx("readwrite", (t) => t.delete("old"));

/** Kho chính đang dùng. open chỉ mở kho chính; whole đọc được cả phần cũ đang nằm ở bản sao */
export interface Main extends Place { whole: Place["open"]; /** Bản sao đang nối */ copy?: string }
export const loadPlace = async (): Promise<Main | null> => {
  const s = await loadSpot(), c = s && (await loadCopy()), copy = c && placeOf(c), main = s && placeOf(s);
  return main && { ...main, ...(copy && { copy: copy.id }), whole: (stop, sure) => new Reach(main.open(stop, sure), copy && { id: copy.id, label: copy.label, open: () => copy.open(stop) }) };
};
export const loadS3 = () => get<S3Config>("s3");
/** Lần đếm dung lượng gần nhất, và của nơi lưu nào. Để ở đây vì mã nơi lưu có địa chỉ máy chủ S3, mã thư mục Drive */
export type SavedUsed = Used & { place: string; at: number; /** Phần cũ nằm ở nơi khác nên không nằm trong số này */ away?: { since: string; label: string }; /** Đã dọn khỏi máy bao nhiêu */ cleaned?: { files: number; bytes: number; before: string; label: string } };
export const loadUsed = async () => (await get<SavedUsed>("used")) ?? null;
export const saveUsed = (u: SavedUsed) => put("used", u);
/** Thư mục đã chọn trước khi chuyển sang nơi khác */
export const lastFolder = async () => (await get<FileSystemDirectoryHandle>("root")) ?? null;
