/** Google giả, đủ để thử kho Drive: cấp quyền, tìm, tạo, sửa, tải lên một lần và chia phần. Cư xử theo tài liệu Drive API v3. */
// Dự án không cài kiểu dữ liệu của Node, mà ở đây chỉ cần hai thứ này
interface Raw extends Uint8Array<ArrayBuffer> { indexOf(x: string | number, from?: number): number; lastIndexOf(x: string | number): number; subarray(a?: number, b?: number): Raw; toString(kind?: string): string }
declare const Buffer: { from(x: Uint8Array | ArrayBuffer): Raw; concat(l: Uint8Array[]): Raw };
declare const process: { getBuiltinModule(name: "node:crypto"): { createHash(kind: string): { update(x: Uint8Array): { digest(kind: string): string } } } };
const { createHash } = process.getBuiltinModule("node:crypto");

export interface Item { id: string; name: string; mimeType: string; parents: string[]; trashed: boolean; createdTime: string; appProperties?: Record<string, string>; data: Uint8Array }
const FOLDER = "application/vnd.google-apps.folder";
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
export const failure = (status: number, reason: string) => reply(status, { error: { code: status, errors: [{ reason }], message: reason } });

export class FakeDrive {
  items = new Map<string, Item>(); calls: string[] = []; clock = 0; page = 1000;
  sessions = new Map<string, { id: string | null; meta: Partial<Item>; size: number; got: Uint8Array[] }>();
  live = new Set<string>(); refresh = new Set(["r1"]); issued = 0; asked: URLSearchParams[] = [];
  /** Chỗ của cả tài khoản, theo đúng dạng chữ mà Google trả về. Không có limit là không giới hạn */
  quota: { limit?: string; usage?: string } = { limit: "16106127360", usage: "0" };
  /** Trả về Response để giả lỗi, "drop" để rớt mạng trước khi tới nơi, "lost" để làm xong rồi mới rớt */
  meddle: (call: string, url: URL) => Response | "drop" | "lost" | undefined = () => undefined;

  get = (path: string) => { let at = "root"; for (const n of path.split("/")) { const f = this.inside(at).find((x) => x.name === n); if (!f) return undefined; at = f.id; } return this.items.get(at); };
  inside = (id: string) => [...this.items.values()].filter((f) => f.parents.includes(id) && !this.binned(f)).sort((a, b) => (a.createdTime < b.createdTime ? -1 : 1));
  text = (path: string) => { const f = this.get(path); return f && new TextDecoder().decode(f.data); };
  private binned(f: Item): boolean { return f.trashed || f.parents.some((p) => { const up = this.items.get(p); return !!up && this.binned(up); }); }
  put(id: string, x: Partial<Item>) {
    const old = this.items.get(id);
    const f: Item = { id, name: "", mimeType: "application/octet-stream", parents: ["root"], trashed: false, createdTime: new Date(1.8e12 + this.clock++).toISOString(), data: new Uint8Array(), ...old, ...x };
    this.items.set(id, f);
    return f;
  }
  show = (f: Item) => ({ id: f.id, name: f.name, mimeType: f.mimeType, parents: f.parents, trashed: this.binned(f), createdTime: f.createdTime, ...(f.mimeType !== FOLDER && { size: String(f.data.length), sha256Checksum: createHash("sha256").update(f.data).digest("hex") }) });

  private match(q: string, f: Item): boolean {
    const str = "'((?:[^'\\\\]|\\\\.)*)'", un = (s: string) => s.replace(/\\(.)/g, "$1");
    if (!/ and trashed = false$/.test(q) || this.binned(f)) return false;
    return q.replace(/ and trashed = false$/, "").split(/ and (?=name |mimeType |appProperties |'|\()/).every((part) => {
      let m: RegExpExecArray | null;
      if ((m = new RegExp(`^name = ${str}$`).exec(part))) return f.name.toLowerCase() === un(m[1]!).toLowerCase(); // Drive không phân biệt hoa thường
      if ((m = new RegExp(`^mimeType = ${str}$`).exec(part))) return f.mimeType === un(m[1]!);
      if ((m = /^appProperties has \{ key='(\w+)' and value='(\w+)' \}$/.exec(part))) return f.appProperties?.[m[1]!] === m[2];
      const ids = part.replace(/^\(|\)$/g, "").split(" or ").map((x) => /^'([^']+)' in parents$/.exec(x)?.[1]);
      if (ids.some((x) => !x)) throw new Error(`Không hiểu câu tìm: ${part}`);
      return ids.some((x) => f.parents.includes(x!));
    });
  }

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input)), method = init.method ?? "GET", call = `${method} ${url.pathname}`, h = new Headers(init.headers);
    init.signal?.throwIfAborted();
    this.calls.push(call);
    const odd = this.meddle(call, url);
    if (odd === "drop") throw new TypeError("Failed to fetch");
    if (odd instanceof Response) return odd;
    const bytes = init.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : new TextEncoder().encode(String(init.body ?? ""));
    const r = this.answer(call, url, h, bytes);
    if (odd === "lost") throw new TypeError("Failed to fetch");
    return r;
  };

  private answer(call: string, url: URL, h: Headers, body: Uint8Array): Response {
    const text = () => new TextDecoder().decode(body), q = url.searchParams;
    if (url.host === "oauth2.googleapis.com") {
      const p = new URLSearchParams(text());
      this.asked.push(p);
      if (p.get("client_secret") !== "bi-mat") return reply(401, { error: "invalid_client", error_description: "The provided client secret is invalid." });
      if (p.get("grant_type") === "refresh_token" ? !this.refresh.has(p.get("refresh_token")!) : p.get("code") !== "ma-1") return reply(400, { error: "invalid_grant" });
      const token = `t${++this.issued}`;
      this.live.add(token);
      return reply(200, { access_token: token, expires_in: 3599, scope: "https://www.googleapis.com/auth/drive.file", ...(p.get("code") && { refresh_token: "r1" }) });
    }
    if (!this.live.has(h.get("authorization")?.replace("Bearer ", "") ?? "")) return failure(401, "authError");
    const id = /\/files\/([^/]+)$/.exec(url.pathname)?.[1], upload = url.pathname.startsWith("/upload/"), method = call.split(" ")[0];
    if (url.pathname === "/drive/v3/about") return reply(200, q.get("fields")?.startsWith("storageQuota") ? { storageQuota: this.quota } : { user: { emailAddress: "thu@example.com" } });
    if (id === "generateIds") return reply(200, { ids: Array.from({ length: Number(q.get("count")) }, () => `id${String(++this.clock).padStart(6, "0")}`) });
    if (q.get("upload_id")) return this.part(q.get("upload_id")!, h, body);
    if (id && id !== "root" && !this.items.has(id)) return failure(404, "notFound");
    if (method === "GET" && id) {
      const f = this.items.get(id)!;
      const cut = /^bytes=(\d+)-(\d+)$/.exec(h.get("range") ?? "");
      if (q.get("alt") === "media" && cut) {
        const from = Number(cut[1]), part = f.data.slice(from, Number(cut[2]) + 1);
        return part.length ? new Response(part, { status: 206, headers: { "content-range": `bytes ${from}-${from + part.length - 1}/${f.data.length}` } }) : failure(416, "requestedRangeNotSatisfiable");
      }
      return q.get("alt") === "media" ? new Response(f.data.slice(), { status: 200 }) : reply(200, this.show(f));
    }
    if (method === "GET") {
      const all = [...this.items.values()].filter((f) => this.match(q.get("q")!, f)).sort((a, b) => (a.id < b.id ? 1 : -1)), from = Number(q.get("pageToken") ?? 0), to = from + Math.min(this.page, Number(q.get("pageSize")));
      return reply(200, { files: all.slice(from, to).map(this.show), ...(to < all.length && { nextPageToken: String(to) }) });
    }
    if (upload && q.get("uploadType") === "resumable") {
      const meta = JSON.parse(text() || "{}"), code = `s${++this.clock}`;
      this.sessions.set(code, { id: id ?? null, meta, size: Number(h.get("x-upload-content-length")), got: [] });
      return reply(200, null, { location: `https://www.googleapis.com${url.pathname}?uploadType=resumable&upload_id=${code}` });
    }
    if (method === "PATCH") return reply(200, this.show(this.put(id!, upload ? { data: body } : JSON.parse(text()))));
    let meta: Partial<Item>, data: Uint8Array = new Uint8Array();
    if (upload) {
      if (body.length > 5 * 1024 * 1024) return failure(413, "uploadTooLarge");
      const mark = /boundary=(.+)$/.exec(h.get("content-type")!)![1]!, raw = Buffer.from(body), a = raw.indexOf("\r\n\r\n") + 4, b = raw.indexOf(`\r\n--${mark}\r\n`, a), c = raw.indexOf("\r\n\r\n", b + 4) + 4;
      meta = JSON.parse(raw.subarray(a, b).toString());
      data = new Uint8Array(raw.subarray(c, raw.lastIndexOf(`\r\n--${mark}--`)));
    } else meta = JSON.parse(text());
    return this.create(meta, data);
  }
  private create(meta: Partial<Item>, data: Uint8Array) {
    if (this.items.has(meta.id!)) return failure(409, "fileIdInUse");
    if (meta.parents!.some((p) => p !== "root" && !this.items.has(p))) return failure(404, "notFound");
    return reply(200, this.show(this.put(meta.id!, { ...meta, data })));
  }
  private part(code: string, h: Headers, body: Uint8Array) {
    const s = this.sessions.get(code);
    if (!s) return failure(404, "notFound");
    const have = s.got.reduce((n, x) => n + x.length, 0), range = h.get("content-range")!, m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
    if (m) {
      if (Number(m[1]) !== have || body.length !== Number(m[2]) - have + 1) return failure(400, "badRange");
      if (Number(m[2]) + 1 < s.size && body.length % (256 * 1024)) return failure(400, "badChunk");
      s.got.push(body);
    }
    const now = have + (m ? body.length : 0);
    if (now < s.size) return new Response(null, { status: 308, headers: now ? { range: `bytes=0-${now - 1}` } : {} });
    const data = new Uint8Array(Buffer.concat(s.got));
    return s.id ? reply(200, this.show(this.put(s.id, { data }))) : this.items.has(s.meta.id!) ? reply(200, this.show(this.items.get(s.meta.id!)!)) : this.create(s.meta, data);
  }
}
