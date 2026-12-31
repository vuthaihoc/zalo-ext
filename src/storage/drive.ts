/**
 * Kho trên Google Drive. Chỉ đọc, ghi và liệt kê trong một thư mục do extension tạo.
 *
 * Drive không có đường dẫn, chỉ có mã file, và cho phép nhiều file cùng tên trong một thư mục. Vì vậy ở đây phải:
 * - nhớ đường dẫn nào ứng với mã nào (Known), để khỏi hỏi lại;
 * - tạo file với mã xin trước, để gửi lại sau khi rớt mạng không thành hai file;
 * - gặp hai file cùng tên thì file tạo trước là file thật.
 */
import type { ErrorCode } from "../core/errors.ts";
import type { Room } from "../core/usage.ts";
import type { Bytes } from "../core/types.ts";
import { lanes } from "../core/lanes.ts";
import { lookInto, type Found } from "./sealed.ts";
import { sha256 } from "./sigv4.ts";
import { bodyOf, partIn, rangeOf } from "./body.ts";
import { StoreError, type FileEntry, type ListedStore } from "./store.ts";
import { typeOf } from "./types.ts";

export const API = "https://www.googleapis.com";
const FOLDER = "application/vnd.google-apps.folder", FIELDS = "id,name,mimeType,size,sha256Checksum,createdTime,parents";
const MB = 1024 * 1024;
/** Google chỉ nhận tối đa 5 MB trong một lần gửi. Lớn hơn thì chia phần, mỗi phần là bội của 256 KB. */
const SMALL = 4.5 * MB, PART = 8 * MB;
/** Sắp ghi mà thư mục vừa liệt kê trong khoảng này thì khỏi hỏi lại từng tên; ghi xong vẫn xem có trùng với máy khác không */
const FRESH = 120_000;
/** Mỗi lần hỏi gộp chừng này thư mục */
const GROUP = 20;
/** Google giới hạn số lần ghi mỗi giây, nên phải chờ lâu dần chứ không bỏ cuộc sớm */
const BUSY = [1000, 2000, 4000, 8000, 16000, 32000], OFFLINE = [1000, 4000];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface DriveFile { id: string; name: string; mimeType: string; size?: string; sha256Checksum?: string; createdTime?: string; parents?: string[] }
interface Node { id: string; size: number; dir: boolean; sum: string; made: string }
/** Những gì đã biết về kho. Dùng chung cho các kho mở từ cùng một nơi lưu trong một lượt chạy. */
export interface Known { nodes: Map<string, Node>; /** Thư mục đã liệt kê đủ, và lúc nào */ listed: Map<string, { at: number; done: Promise<unknown> }>; making: Map<string, Promise<string>>; ids: Promise<string>[]; root?: Promise<void> }
export const newKnown = (): Known => ({ nodes: new Map(), listed: new Map(), making: new Map(), ids: [] });

/** Những thư mục có thể có hàng chục nghìn file: hỏi từng tên, không liệt kê cả thư mục. */
const huge = (dir: string) => /^\d+\/media(\/|$)|(^|\/)_(runs|logs)$/.test(dir);
/** Chỉ các file này được đọc rồi sửa, nên chỉ chúng cần giữ khỏi bị máy khác ghi đè */
const shared = (path: string) => path.endsWith(".json");
const cut = (path: string): [dir: string, name: string] => { const i = path.lastIndexOf("/"); return i < 0 ? ["", path] : [path.slice(0, i), path.slice(i + 1)]; };
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const quote = (s: string) => `'${s.replace(/[\\']/g, "\\$&")}'`;
const entryOf = (path: string, n: Node): FileEntry => ({ path, size: n.size, mark: n.sum || n.id, ...(n.sum && { sha256: n.sum }) });
const nodeOf = (f: DriveFile): Node => ({ id: f.id, size: Number(f.size ?? 0), dir: f.mimeType === FOLDER, sum: f.sha256Checksum ?? "", made: f.createdTime ?? "" });
const before = (a: Pick<Node, "made" | "id">, b: Pick<Node, "made" | "id">) => (a.made === b.made ? a.id < b.id : a.made < b.made);
const oldest = (a: Node, b: Node) => (before(a, b) ? -1 : 1);

interface Ask { query?: Record<string, string>; json?: unknown; body?: Blob; headers?: Record<string, string>; accept?: number[]; /** Chỉ gửi một lần, hỏng thì để nơi gọi tự xử lý */ once?: boolean }

export class DriveStore implements ListedStore {
  /** Nội dung file lúc đọc, để không ghi đè lên bản mới hơn của máy khác. null là lúc đó chưa có file. */
  private seen = new Map<string, string | null>();
  constructor(private rootId: string, private token: (fresh: boolean) => Promise<string>, private stop?: AbortSignal, private wait: (ms: number) => Promise<void> = sleep, private known: Known = newKnown(), /** Lượt đang ghi vào kho: đọc cũng tin vào lần liệt kê gần đây. Lỡ máy khác vừa tạo file đó thì lúc ghi sẽ thấy trùng và làm lại */ private sure = false, /** Tên trong kho mã hoá không cho biết gì, nên huge và shared phải xét tên thật */ private plain: (path: string) => string = (p) => p) {}
  private shared = (path: string) => shared(this.plain(path));

  private async pause(ms: number) {
    let quit = () => {};
    await Promise.race([this.wait(ms), new Promise<void>((r) => { quit = r; this.stop?.addEventListener("abort", quit, { once: true }); })]);
    this.stop?.removeEventListener("abort", quit);
    this.stop?.throwIfAborted();
  }

  private async send(method: string, path: string, o: Ask = {}): Promise<Response> {
    const url = `${path.startsWith("https:") ? path : API + path}${o.query ? `?${new URLSearchParams(o.query)}` : ""}`;
    const body = o.json === undefined ? o.body : JSON.stringify(o.json);
    let renewed = false, lost = 0, busy = 0;
    for (;;) {
      const token = await this.token(false);
      let r: Response;
      const quiet = new AbortController(), timer = setTimeout(() => quiet.abort(), 60_000 + (o.body?.size ?? 0) / 20);
      try {
        r = await fetch(url, { method, body, cache: "no-store", credentials: "omit", headers: { authorization: `Bearer ${token}`, ...(o.json !== undefined && { "content-type": "application/json; charset=UTF-8" }), ...o.headers }, signal: AbortSignal.any([quiet.signal, ...(this.stop ? [this.stop] : [])]) });
      } catch (e) {
        if (this.stop?.aborted) throw e;
        if (!o.once && OFFLINE[lost] !== undefined) { await this.pause(OFFLINE[lost++]!); continue; }
        throw new StoreError("network", "Không kết nối được tới Google Drive. Kiểm tra mạng.");
      } finally { clearTimeout(timer); }
      if (r.ok || o.accept?.includes(r.status)) return r;
      if (r.status === 401 && !renewed) { renewed = true; await this.token(true); continue; }
      const why = await reasonOf(r), later = r.status === 429 || r.status >= 500 || r.status === 408 || /rateLimitExceeded|RATE_LIMIT_EXCEEDED/i.test(why);
      if (later && !o.once && BUSY[busy] !== undefined) { await this.pause(BUSY[busy++]! * (0.75 + Math.random() / 2)); continue; }
      throw explain(r.status, why, later);
    }
  }
  private json = async <T>(method: string, path: string, o?: Ask) => (await this.send(method, path, o)).json() as Promise<T>;

  /** Thư mục gốc bị bỏ vào thùng rác thì mọi thứ bên trong coi như không có. Không xem trước thì sẽ tưởng kho trống rồi ghi vào thùng rác. */
  private ready() {
    return (this.known.root ??= (async () => {
      const r = await this.send("GET", `/drive/v3/files/${this.rootId}`, { query: { fields: "trashed" }, accept: [404] });
      if (r.status === 404) throw new StoreError("missing", "Không tìm thấy thư mục backup trên Google Drive. Có thể nó đã bị xoá, hoặc bạn đang đăng nhập tài khoản Google khác.");
      if (((await r.json()) as { trashed?: boolean }).trashed) throw new StoreError("missing", "Thư mục backup đang nằm trong thùng rác của Google Drive. Hãy khôi phục nó rồi chạy lại.");
    })().catch((e) => { delete this.known.root; throw e; }));
  }

  /** Chỗ của cả tài khoản, gồm cả Gmail và Google Photos. null khi tài khoản không có giới hạn */
  async room(): Promise<Room | null> {
    const { storageQuota: q } = await this.json<{ storageQuota?: { limit?: string; usage?: string } }>("GET", "/drive/v3/about", { query: { fields: "storageQuota(limit,usage)" } });
    return q?.limit ? { limit: Number(q.limit), used: Number(q.usage ?? 0) } : null;
  }

  private async search(q: string): Promise<DriveFile[]> {
    const all: DriveFile[] = [];
    let next: string | undefined;
    do {
      const r = await this.json<{ files?: DriveFile[]; nextPageToken?: string }>("GET", "/drive/v3/files", { query: { q: `${q} and trashed = false`, fields: `nextPageToken,files(${FIELDS})`, pageSize: "1000", spaces: "drive", ...(next && { pageToken: next }) } });
      all.push(...(r.files ?? []));
      next = r.nextPageToken;
    } while (next);
    // Tài liệu Google Docs không tải về được như file thường, và không phải do extension tạo
    return all.filter((f) => f.mimeType === FOLDER || !f.mimeType.startsWith("application/vnd.google-apps."));
  }
  /** Mọi mục cùng tên này, cũ trước */
  private named = async (parent: string, name: string) => (await this.search(`name = ${quote(name)} and ${quote(parent)} in parents`)).filter((f) => f.name === name).map(nodeOf).sort(oldest);

  /** Liệt kê một thư mục và nhớ lại. Trả về tên các mục. */
  private look(dir: string, id: string): Promise<string[]> {
    const { nodes, listed } = this.known, done = (async () => {
      const all = (await this.search(`${quote(id)} in parents`)).map((f) => ({ name: f.name, node: nodeOf(f) })).sort((a, b) => oldest(a.node, b.node)), names = new Set<string>();
      for (const { name, node } of all) if (!names.has(name)) { names.add(name); nodes.set(join(dir, name), node); }
      return [...names];
    })();
    listed.set(dir, { at: Date.now(), done });
    done.catch(() => listed.delete(dir));
    return done;
  }

  /** trust: tin vào lần liệt kê gần đây. Chỉ dùng khi đang ghi; còn trang chỉ đọc thì phải thấy cả file trang khác vừa tạo. */
  private async find(path: string, trust = false): Promise<Node | null> {
    const { nodes, listed } = this.known, have = nodes.get(path);
    if (have) return have;
    const [dir, name] = cut(path), parent = await this.folder(dir, trust);
    if (!parent) return null;
    const known = listed.get(dir);
    if (!known && !huge(this.plain(dir))) { await this.look(dir, parent); return nodes.get(path) ?? null; }
    await known?.done;
    if (nodes.has(path) || (trust && known && Date.now() - known.at < FRESH)) return nodes.get(path) ?? null;
    // Đã liệt kê từ trước mà không thấy: có thể vừa được tạo ở trang khác, máy khác
    const node = (await this.named(parent, name))[0];
    if (node) nodes.set(path, node);
    return node ?? null;
  }

  private async folder(dir: string, trust = false): Promise<string | null> {
    await this.ready();
    if (!dir) return this.rootId;
    const node = await this.find(dir, trust);
    return node?.dir ? node.id : null;
  }

  /** Có sẵn thì dùng, chưa có thì tạo. Nhiều nơi cùng gọi một lúc cũng chỉ tạo một thư mục. */
  private async ensure(dir: string): Promise<string> {
    const id = await this.folder(dir, true);
    if (id) return id;
    const { making, nodes, listed } = this.known, busy = making.get(dir);
    if (busy) return busy;
    const task = (async () => {
      const [up, name] = cut(dir), parent = await this.ensure(up), { node, mine } = await makeFolder(this.api, parent, name);
      nodes.set(dir, node);
      if (mine) listed.set(dir, { at: Date.now(), done: Promise.resolve() }); // vừa tạo nên chắc chắn còn trống
      return node.id;
    })().finally(() => making.delete(dir));
    making.set(dir, task);
    return task;
  }
  /** Phần tối thiểu để tạo thư mục, dùng cả khi chưa có thư mục gốc */
  readonly api: Api = {
    id: () => this.newId(),
    create: async (meta) => {
      const r = await this.send("POST", "/drive/v3/files", { query: { fields: FIELDS }, json: meta, accept: [409] });
      return nodeOf(r.status === 409 ? await this.meta(meta.id) : ((await r.json()) as DriveFile)); // 409: lần gửi trước đã tới nơi
    },
    named: (parent, name) => this.named(parent, name),
    search: async (q) => (await this.search(q)).map(nodeOf).sort(oldest),
    discard: (id) => this.discard(id),
  };
  private meta = (id: string) => this.json<DriveFile>("GET", `/drive/v3/files/${id}`, { query: { fields: FIELDS } });

  /** Mã file phải xin Google trước, mỗi lần một trăm */
  private async newId(): Promise<string> {
    const { ids } = this.known;
    if (!ids.length) {
      const batch = this.json<{ ids: string[] }>("GET", "/drive/v3/files/generateIds", { query: { count: "100", space: "drive", type: "files" } });
      batch.catch(() => { ids.length = 0; });
      for (let i = 0; i < 100; i++) { const one = batch.then((b) => b.ids[i]!); one.catch(() => {}); ids.push(one); }
    }
    return ids.shift()!;
  }

  /** Bỏ vào thùng rác đúng cái vừa tạo thừa vì máy khác tạo trước. Không dùng cho bất kỳ thứ gì khác. */
  private discard = async (id: string) => { await this.send("PATCH", `/drive/v3/files/${id}`, { json: { trashed: true }, query: { fields: "id" } }).catch(() => {}); };

  async read(path: string): Promise<Blob | null> {
    for (let gone = false, again = false; ;) {
      const node = await this.find(path, this.sure && !gone && !again);
      if (!node || node.dir) { this.seen.set(path, null); return null; }
      const r = await this.send("GET", `/drive/v3/files/${node.id}`, { query: { alt: "media" }, accept: gone ? [] : [404] });
      if (r.status === 404) { this.known.nodes.delete(path); gone = true; continue; } // đã bị xoá sau khi liệt kê
      const b = await bodyOf(r, again, "Google Drive", this.stop);
      if (!b) { again = true; continue; }
      if (this.shared(path)) this.seen.set(path, await sha256(await b.arrayBuffer()));
      return b.size ? new Blob([b], { type: typeOf(path) }) : null;
    }
  }

  async part(path: string, from: number, to: number) {
    for (let gone = false; ; gone = true) {
      const node = await this.find(path);
      if (!node || node.dir) return null;
      const r = await this.send("GET", `/drive/v3/files/${node.id}`, { query: { alt: "media" }, headers: rangeOf(from, to), accept: gone ? [416] : [404, 416] });
      if (r.status === 404) { this.known.nodes.delete(path); continue; } // đã bị xoá sau khi liệt kê
      return partIn(r, from, to, "Google Drive", this.stop);
    }
  }

  has = async (path: string) => { const n = await this.find(path, this.sure); return !!n && !n.dir && n.size > 0; };

  async write(path: string, data: Bytes | string | Blob) {
    const body = new Blob([data], { type: typeOf(path) }), was = this.shared(path) ? this.seen.get(path) : undefined, { nodes, listed } = this.known;
    const clash = () => { this.seen.delete(path); nodes.delete(path); listed.delete(cut(path)[0]); return new StoreError("conflict", "Có máy khác vừa ghi vào cùng chỗ này trong kho."); };
    const node = await this.find(path, true);
    if (node) {
      if (was === null) throw clash();
      if (was !== undefined) {
        // Drive không có kiểu "chỉ ghi khi chưa ai sửa", nên phải hỏi ngay trước khi ghi. Còn hở một khoảng rất ngắn giữa hai lần gọi.
        const r = await this.send("GET", `/drive/v3/files/${node.id}`, { query: { fields: "sha256Checksum,trashed" }, accept: [404] });
        const now = r.status === 404 ? null : ((await r.json()) as { sha256Checksum?: string; trashed?: boolean });
        if (!now || now.trashed || (now.sha256Checksum && now.sha256Checksum !== was)) throw clash();
      }
      nodes.set(path, nodeOf(await this.upload("PATCH", `/upload/drive/v3/files/${node.id}`, null, body)));
    } else {
      const [dir, name] = cut(path), parent = await this.ensure(dir), id = await this.newId();
      const mine = nodeOf(await this.upload("POST", "/upload/drive/v3/files", { id, name, parents: [parent], mimeType: body.type.split(";")[0] }, body));
      if (this.shared(path)) {
        const first = (await this.named(parent, name))[0];
        if (first && first.id !== id && before(first, mine)) { await this.discard(id); throw clash(); }
      }
      nodes.set(path, mine);
    }
    if (was !== undefined) this.seen.set(path, await sha256(await body.arrayBuffer()));
  }

  private async upload(method: string, path: string, meta: { id: string } & Record<string, unknown> | null, body: Blob): Promise<DriveFile> {
    if (body.size > SMALL) return this.uploadParts(method, path, meta, body);
    if (!meta) return this.json(method, path, { query: { uploadType: "media", fields: FIELDS }, body, headers: { "content-type": body.type } });
    const mark = `zalokeep-${meta.id}`;
    const whole = new Blob([`--${mark}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${mark}\r\ncontent-type: ${body.type}\r\n\r\n`, body, `\r\n--${mark}--`]);
    const r = await this.send(method, path, { query: { uploadType: "multipart", fields: FIELDS }, body: whole, headers: { "content-type": `multipart/related; boundary=${mark}` }, accept: [409] });
    return r.status === 409 ? this.meta(meta.id) : r.json();
  }

  private async uploadParts(method: string, path: string, meta: Record<string, unknown> | null, body: Blob): Promise<DriveFile> {
    const begin = await this.send(method, path, { query: { uploadType: "resumable", fields: FIELDS }, json: meta ?? {}, headers: { "x-upload-content-type": body.type, "x-upload-content-length": String(body.size) } });
    const code = begin.headers.get("x-guploader-uploadid"), to = begin.headers.get("location") ?? (code && `${API}${path}?${new URLSearchParams({ uploadType: "resumable", fields: FIELDS, upload_id: code })}`);
    if (!to) throw new StoreError("other", "Google Drive không nhận file lớn.");
    let at = 0, asking = false;
    for (let bad = 0; ;) {
      const end = Math.min(at + PART, body.size);
      try {
        // Sau khi rớt mạng phải hỏi Google đã nhận tới đâu rồi mới gửi tiếp
        const r = await this.send("PUT", to, { once: true, accept: [308, 404, 410], ...(asking ? { headers: { "content-range": `bytes */${body.size}` } } : { body: body.slice(at, end), headers: { "content-range": `bytes ${at}-${end - 1}/${body.size}` } }) });
        if (r.status === 404 || r.status === 410) throw new StoreError("other", "Google Drive đã bỏ lần gửi dở của file này. Lần chạy sau sẽ gửi lại.");
        if (r.status !== 308) return await r.json();
        const got = /-(\d+)$/.exec(r.headers.get("range") ?? "")?.[1], next = got ? Number(got) + 1 : asking ? 0 : end;
        if (next > at) bad = 0;
        at = next;
        asking = false;
      } catch (e) {
        if (!(e instanceof StoreError) || e.code !== "network" || BUSY[bad] === undefined) throw e;
        asking = true;
        await this.pause(BUSY[bad++]!);
      }
    }
  }

  async list(dir: string) {
    const id = await this.folder(dir);
    if (!id) return [];
    return this.look(dir, id);
  }

  /** Liệt kê nhiều thư mục (mã → đường dẫn) và nhớ lại, mỗi lần hỏi một nhóm để đỡ số lần gọi. Trả về mọi mục bên trong. */
  private async level(dirs: Map<string, string>): Promise<Map<string, Node>> {
    const { nodes, listed } = this.known, ids = [...dirs.keys()], at = Date.now(), all: [string, Node][] = [], here = new Map<string, Node>();
    await lanes(4, Array.from({ length: Math.ceil(ids.length / GROUP) }, (_, i) => ids.slice(i * GROUP, (i + 1) * GROUP)), async (g) => {
      for (const f of await this.search(`(${g.map((id) => `${quote(id)} in parents`).join(" or ")})`)) {
        const up = f.parents?.map((p) => dirs.get(p)).find((p) => p !== undefined);
        if (up !== undefined) all.push([join(up, f.name), nodeOf(f)]);
      }
    });
    for (const [path, node] of all.sort((a, b) => oldest(a[1], b[1]))) if (!here.has(path)) here.set(path, node);
    for (const [path, node] of here) nodes.set(path, node);
    for (const path of dirs.values()) listed.set(path, { at, done: Promise.resolve() });
    return here;
  }

  async peek(dirs: string[]) {
    const { nodes, listed } = this.known, ask = new Map<string, string>();
    for (const dir of dirs) { const n = nodes.get(dir); if (n?.dir && !listed.has(dir)) ask.set(n.id, dir); }
    if (ask.size) await this.level(ask);
  }

  /** Đi từng tầng thư mục */
  async files(dir: string) {
    const found: FileEntry[] = [], top = await this.folder(dir);
    for (let level = new Map(top ? [[top, dir]] : []); level.size;) {
      const here = await this.level(level);
      level = new Map();
      for (const [path, node] of here) if (node.dir) level.set(node.id, path); else found.push(entryOf(path, node));
    }
    return found;
  }

  async stat(path: string) {
    const node = await this.find(path, this.sure);
    return node && !node.dir ? entryOf(path, node) : null;
  }
}

interface Api {
  id(): Promise<string>;
  create(meta: { id: string } & Record<string, unknown>): Promise<Node>;
  named(parent: string, name: string): Promise<Node[]>;
  search(q: string): Promise<Node[]>;
  discard(id: string): Promise<void>;
}
/** Tạo xong thì xem lại: hai máy cùng tạo một lúc thì cả hai cùng dùng cái tạo trước. */
async function makeFolder(api: Api, parent: string, name: string, more: Record<string, unknown> = {}): Promise<{ node: Node; mine: boolean }> {
  const mine = await api.create({ id: await api.id(), name, mimeType: FOLDER, parents: [parent], ...more });
  const first = (await api.named(parent, name)).find((f) => f.dir);
  if (!first || first.id === mine.id || !before(first, mine)) return { node: mine, mine: true };
  await api.discard(mine.id);
  return { node: first, mine: false };
}

async function reasonOf(r: Response) {
  const e = ((await r.json().catch(() => null)) as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[]; status?: string } } | null)?.error;
  return [e?.errors?.[0]?.reason, e?.details?.find((d) => d.reason)?.reason].filter(Boolean).join(" ") || (e?.status ?? "");
}

function explain(status: number, why: string, later: boolean): StoreError {
  const no = (c: ErrorCode, m: string) => new StoreError(c, m), has = (...l: string[]) => l.some((x) => why.includes(x));
  if (has("storageQuotaExceeded")) return no("full", "Google Drive của bạn đã đầy.");
  if (has("numChildrenInNonRootLimitExceeded", "activeItemCreationLimitExceeded")) return no("full", "Google Drive không nhận thêm file: đã chạm giới hạn số file.");
  if (has("accessNotConfigured", "SERVICE_DISABLED")) return no("key", "Dự án Google của Client ID đang dùng chưa bật Google Drive API. Bật xong thì đợi vài phút rồi thử lại.");
  if (has("domainPolicy")) return no("key", "Quản trị viên Google Workspace của bạn không cho ứng dụng này dùng Drive.");
  if (later || has("dailyLimitExceeded")) return no("network", status >= 500 ? `Google Drive đang gặp sự cố (${status}). Hãy thử lại sau.` : "Google Drive đang giới hạn tốc độ. Lần chạy sau sẽ làm tiếp.");
  if (status === 401) return no("key", "Google không nhận lần đăng nhập này. Hãy mở Nơi lưu và đăng nhập lại.");
  if (status === 403) return no("key", `Google không cho extension dùng thư mục này${why && ` (${why})`}.`);
  if (status === 404) return no("missing", "Một thư mục backup trên Google Drive vừa bị xoá.");
  return no("other", `Google Drive báo lỗi ${status}${why && ` (${why})`}.`);
}

/** Bỏ dấu gạch chéo thừa. Để trống thì dùng tên mặc định. */
export const cleanPath = (s: string) => s.split(/[/\\]+/).map((p) => p.trim()).filter((p) => p && p !== "." && p !== "..").join("/") || "ZaloKeep";

/**
 * Tìm thư mục gốc đã tạo lần trước, kể cả khi người dùng đã đổi tên hay kéo nó đi chỗ khác trong Drive; chưa có thì tạo.
 * Rồi thử ghi và đọc lại một file nhỏ. inside: tạo thư mục cuối của path ngay trong thư mục này, dù nó đang nằm ở đâu.
 */
export async function checkDrive(token: (fresh: boolean) => Promise<string>, path: string, now = new Date(), wait = () => sleep(300), inside?: string): Promise<{ rootId: string; found: Found }> {
  const start = new DriveStore("root", token, undefined, wait), mark = (await sha256(path)).slice(0, 40);
  let root = (await start.api.search(`mimeType = ${quote(FOLDER)} and appProperties has { key='zalokeep' and value='${mark}' }`))[0]?.id;
  if (!root) {
    const parts = inside ? path.split("/").slice(-1) : path.split("/");
    let parent = inside ?? "root";
    for (const [i, name] of parts.entries()) {
      const last = i === parts.length - 1, have = last ? undefined : (await start.api.named(parent, name)).find((f) => f.dir);
      parent = (have ?? (await makeFolder(start.api, parent, name, last ? { appProperties: { zalokeep: mark } } : {})).node).id;
    }
    root = parent;
  }
  const store = new DriveStore(root, token, undefined, wait), found = await lookInto(store), text = JSON.stringify({ app: "ZaloKeep Pro", checked: now.toISOString() });
  await store.read("_khochat.json");
  await store.write("_khochat.json", text);
  if ((await (await store.read("_khochat.json"))?.text()) !== text) throw new StoreError("other", "Ghi được nhưng đọc lại không khớp. Hãy thử lại.");
  return { rootId: root, found };
}
