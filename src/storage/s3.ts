/**
 * Kho S3 và các dịch vụ tương thích: AWS, Cloudflare R2, MinIO, Backblaze B2…
 * Chỉ đọc, ghi và liệt kê, không bao giờ xoá, nên khoá không cần quyền xoá.
 */
import type { ErrorCode } from "../core/errors.ts";
import type { Bytes } from "../core/types.ts";
import { bodyOf, partIn, rangeOf } from "./body.ts";
import { encodePath, queryString, sha256, sign } from "./sigv4.ts";
import { lookInto, type Found } from "./sealed.ts";
import { StoreError, type FileEntry, type ListedStore } from "./store.ts";
import { typeOf } from "./types.ts";

export interface S3Config { endpoint: string; region: string; bucket: string; /** "" hoặc kết thúc bằng "/" */ prefix: string; accessKeyId: string; secretAccessKey: string }

const MB = 1024 * 1024;
/** Trên mức này thì chia phần. Nhiều máy chủ đứng sau proxy chỉ nhận mỗi lần tối đa 100 MB. */
const SPLIT = { over: 32 * MB, part: 16 * MB };
const RETRY = [1000, 4000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sửa những gì hay gõ sai: thiếu https://, thừa dấu gạch chéo, dán cả tên bucket vào endpoint. */
export function cleanConfig(c: S3Config): S3Config {
  const bucket = c.bucket.trim().replace(/^s3:\/\//, "").replace(/\/.*$/, ""), region = c.region.trim();
  const raw = c.endpoint.trim() || `https://s3.${region || "us-east-1"}.amazonaws.com`;
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : `${/^(localhost|127\.|\[::1\])/.test(raw) ? "http" : "https"}://${raw}`);
  const host = bucket && url.host.startsWith(`${bucket}.`) ? url.host.slice(bucket.length + 1) : url.host;
  const parts = c.prefix.trim().split(/[/\\]+/).map((p) => p.trim()).filter((p) => p && p !== "." && p !== "..");
  return {
    endpoint: `${url.protocol}//${host}`, bucket, prefix: parts.length ? `${parts.join("/")}/` : "",
    region: region || /^s3[.-]([a-z]+-[a-z]+-\d)\./.exec(host)?.[1] || (host.endsWith(".r2.cloudflarestorage.com") ? "auto" : "us-east-1"),
    accessKeyId: c.accessKeyId.trim(), secretAccessKey: c.secretAccessKey.trim(),
  };
}

const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];
/** Proxy nén dữ liệu (nginx, Cloudflare) đổi mã phiên bản thành dạng "yếu" W/"…", mà If-Match không bao giờ khớp dạng đó */
/** Gửi một lần, không mã hoá bằng KMS hay khoá riêng thì ETag chính là MD5 của nội dung. Gửi nhiều phần thì có dấu gạch ở đuôi */
const md5Of = (etag: string) => { const m = /^"?([0-9a-f]{32})"?$/.exec(etag); return m && { md5: m[1]! }; };
const strong = (r: Response) => r.headers.get("etag")?.replace(/^W\//, "").replace(/-gzip"$/, '"') ?? null;
const text = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e: string) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[e] ?? String.fromCodePoint(Number(e[1] === "x" ? `0x${e.slice(2)}` : e.slice(1))));

export class S3Store implements ListedStore {
  /** Phiên bản file lúc đọc, để không ghi đè lên bản mới hơn của máy khác. null là lúc đó chưa có file. */
  private seen = new Map<string, string | null>();
  /** Máy chủ không hiểu điều kiện ghi thì thôi dùng */
  private guarded = true;
  /** Đồng hồ máy này lệch với máy chủ */
  private skew = 0;
  constructor(private config: S3Config, private stop?: AbortSignal, private wait = sleep) {}
  /** Vùng đúng của bucket, sau khi máy chủ báo */
  get region() { return this.config.region; }

  private async send(method: string, key: string, o: { query?: Record<string, string>; body?: Blob; headers?: Record<string, string>; accept?: number[] } = {}): Promise<Response> {
    const { endpoint, bucket } = this.config, path = `/${encodePath(bucket)}${key ? `/${encodePath(key)}` : ""}`, query = o.query ?? {};
    const body = o.body && (await o.body.arrayBuffer()), bodyHash = await sha256(body ?? "");
    let fixed = 0;
    for (let i = 0; ; i++) {
      let r: Response;
      const quiet = new AbortController(), timer = setTimeout(() => quiet.abort(), 60_000 + (body?.byteLength ?? 0) / 20);
      try {
        const headers = await sign(this.config, { method, host: new URL(endpoint).host, path, query, bodyHash, now: new Date(Date.now() + this.skew), headers: o.headers });
        const q = queryString(query);
        r = await fetch(`${endpoint}${path}${q && `?${q}`}`, { method, headers, body, signal: AbortSignal.any([quiet.signal, ...(this.stop ? [this.stop] : [])]), cache: "no-store", credentials: "omit", redirect: "manual" });
      } catch (e) {
        if (this.stop?.aborted) throw e;
        if (RETRY[i] !== undefined) { await this.wait(RETRY[i]!); continue; }
        throw new StoreError("network", `Không kết nối được tới ${new URL(endpoint).host}. Kiểm tra mạng và địa chỉ máy chủ.`);
      } finally { clearTimeout(timer); }
      if (r.ok || o.accept?.includes(r.status)) return r;
      const xml = method === "HEAD" ? "" : await r.text().catch(() => ""), code = tag(xml, "Code") ?? "";
      if ((r.status >= 500 && r.status !== 501 || r.status === 429 || r.status === 408 || code === "RequestTimeout") && RETRY[i] !== undefined && code !== "XMinioStorageFull") { await this.wait(RETRY[i]!); continue; }
      const date = Date.parse(r.headers.get("date") ?? ""), region = r.headers.get("x-amz-bucket-region") ?? tag(xml, "Region");
      if (code === "RequestTimeTooSkewed" && date && !(fixed & 1)) { fixed |= 1; this.skew = date - Date.now(); continue; }
      if (region && region !== this.config.region && !(fixed & 2)) { fixed |= 2; this.config = { ...this.config, region }; continue; }
      if (o.headers && (r.status === 501 || (r.status === 400 && code !== "InvalidRequest" && /condition|if-(none-)?match/i.test(xml)))) { this.guarded = false; delete o.headers; continue; }
      throw this.explain(r.status, code, method);
    }
  }

  private explain(status: number, code: string, method: string): StoreError {
    const { bucket, endpoint, region, prefix } = this.config, where = `bucket "${bucket}"${prefix && `, thư mục "${prefix}"`}`, no = (c: ErrorCode, m: string) => new StoreError(c, m);
    if (code === "InvalidAccessKeyId") return no("key", "Access key không đúng hoặc đã bị xoá.");
    if (code === "SignatureDoesNotMatch") return no("key", "Secret key không đúng.");
    if (code === "ExpiredToken" || code === "InvalidToken") return no("key", "Khoá đã hết hạn.");
    if (code === "NoSuchBucket") return no("missing", `Không có bucket tên "${bucket}" trên ${new URL(endpoint).host}.`);
    if (code === "RequestTimeTooSkewed") return no("other", "Đồng hồ máy này lệch quá nhiều so với máy chủ. Hãy chỉnh lại giờ.");
    if (status === 412 || status === 409) return no("conflict", "Có máy khác vừa ghi vào cùng chỗ này trong kho.");
    if (/StorageFull|QuotaExceeded|InsufficientStorage/i.test(code) || status === 507) return no("full", "Kho S3 đã đầy.");
    if (status === 403 || status === 401) return no("key", // S3 không nói bucket không tồn tại cho khoá không có quyền
      `Khoá này không có quyền ${method === "PUT" || method === "POST" ? "ghi vào" : "đọc"} ${where}. Kiểm tra lại tên bucket và quyền của khoá.`);
    if (status >= 300 && status < 400) return no("missing", `Bucket "${bucket}" không nằm ở vùng ${region}. Hãy sửa lại vùng hoặc địa chỉ máy chủ.`);
    if (!code && status === 404) return no("missing", `${new URL(endpoint).host} không phải địa chỉ của máy chủ S3.`);
    return no(status >= 500 ? "network" : "other", `Kho S3 báo lỗi ${status}${code && ` (${code})`}.`);
  }

  private at = (path: string) => this.config.prefix + path;

  async read(path: string) {
    for (let again = false; ; again = true) {
      const r = await this.send("GET", this.at(path), { accept: [404] });
      if (r.status === 404) { await this.absent(r); this.seen.set(path, null); return null; }
      const b = await bodyOf(r, again, "kho", this.stop);
      if (!b) continue;
      const etag = strong(r);
      if (etag) this.seen.set(path, etag);
      return b.size ? new Blob([b], { type: typeOf(path) }) : null;
    }
  }

  async part(path: string, from: number, to: number) {
    const r = await this.send("GET", this.at(path), { headers: rangeOf(from, to), accept: [404, 416] });
    if (r.status === 404) { await this.absent(r); return null; }
    return partIn(r, from, to, "kho", this.stop);
  }

  async has(path: string) {
    const r = await this.send("HEAD", this.at(path), { accept: [404] });
    return r.status !== 404 && r.headers.get("content-length") !== "0";
  }

  async stat(path: string) {
    const r = await this.send("HEAD", this.at(path), { accept: [404] });
    return r.status === 404 ? null : { path, size: Number(r.headers.get("content-length")), mark: r.headers.get("etag") ?? r.headers.get("last-modified") ?? "" };
  }

  /** 404 vì chưa có file thì không sao; vì sai bucket thì phải báo. */
  private async absent(r: Response) {
    const code = tag(await r.text().catch(() => ""), "Code");
    if (code !== "NoSuchKey") throw this.explain(404, code ?? "", "GET");
  }

  async write(path: string, data: Bytes | string | Blob) {
    const body = new Blob([data], { type: typeOf(path) }), was = this.seen.get(path);
    if (body.size > SPLIT.over) return this.writeParts(path, body);
    const only: Record<string, string> | undefined = this.guarded && was !== undefined ? (was === null ? { "if-none-match": "*" } : { "if-match": was }) : undefined;
    const r = await this.send("PUT", this.at(path), { body, headers: { "content-type": body.type, ...only } }).catch((e) => {
      if (e instanceof StoreError && e.code === "conflict") this.seen.delete(path);
      throw e;
    });
    const etag = strong(r);
    if (etag && was !== undefined) this.seen.set(path, etag); else this.seen.delete(path);
  }

  private async writeParts(path: string, body: Blob) {
    const key = this.at(path), id = tag(await (await this.send("POST", key, { query: { uploads: "" }, headers: { "content-type": body.type } })).text(), "UploadId");
    if (!id) throw new StoreError("other", "Kho S3 không nhận file lớn.");
    try {
      const done: string[] = [];
      for (let n = 1, at = 0; at < body.size; n++, at += SPLIT.part) {
        const r = await this.send("PUT", key, { query: { partNumber: String(n), uploadId: text(id) }, body: body.slice(at, at + SPLIT.part) });
        done.push(`<Part><PartNumber>${n}</PartNumber><ETag>${r.headers.get("etag")}</ETag></Part>`);
      }
      const end = await (await this.send("POST", key, { query: { uploadId: text(id) }, body: new Blob([`<CompleteMultipartUpload>${done.join("")}</CompleteMultipartUpload>`]) })).text();
      // S3 có thể trả 200 mà bên trong là lỗi
      if (tag(end, "Code")) throw new StoreError("network", `Kho S3 báo lỗi khi ghép file lớn (${tag(end, "Code")}).`);
    } catch (e) {
      // Phần dở dang vẫn tốn dung lượng, nên huỷ; đây không phải là xoá file
      await this.send("DELETE", key, { query: { uploadId: text(id) }, accept: [204, 403, 404] }).catch(() => {});
      throw e;
    }
  }

  private async *pages(prefix: string, more: Record<string, string> = {}) {
    let next: string | undefined;
    do {
      const r = await this.send("GET", "", { query: { "list-type": "2", prefix, ...more, ...(next && { "continuation-token": next }) } });
      const xml = await r.text();
      if (!xml.includes("ListBucketResult")) throw new StoreError("missing", `${new URL(this.config.endpoint).host} không phải địa chỉ của máy chủ S3.`);
      yield xml;
      next = tag(xml, "IsTruncated") === "true" ? text(tag(xml, "NextContinuationToken") ?? "") : undefined;
    } while (next);
  }

  async files(dir: string) {
    const found: FileEntry[] = [];
    for await (const xml of this.pages(this.at(`${dir}/`))) for (const [, x] of xml.matchAll(/<Contents>(.*?)<\/Contents>/gs)) {
      const key = text(tag(x!, "Key") ?? "");
      if (!key.endsWith("/")) found.push({ path: key.slice(this.config.prefix.length), size: Number(tag(x!, "Size")), mark: text(tag(x!, "ETag") ?? tag(x!, "LastModified") ?? ""), ...md5Of(text(tag(x!, "ETag") ?? "")) });
    }
    return found;
  }

  async list(dir: string) {
    const under = this.at(dir && `${dir}/`), names: string[] = [];
    for await (const xml of this.pages(under, { delimiter: "/" })) for (const m of xml.matchAll(/<(Key|Prefix)>([^<]*)<\/\1>/g)) { const name = text(m[2]!).slice(under.length).replace(/\/$/, ""); if (name && !name.includes("/")) names.push(name); }
    return [...new Set(names)];
  }
}

/** Thử liệt kê, ghi rồi đọc lại một file nhỏ. File này ở lại trong kho làm dấu, vì khoá không cần có quyền xoá. */
export async function checkS3(input: S3Config, now = new Date()): Promise<{ config: S3Config; found: Found }> {
  const config = cleanConfig(input), store = new S3Store(config, undefined, () => sleep(300));
  const found = await lookInto(store), text = JSON.stringify({ app: "ZaloKeep Pro", checked: now.toISOString() });
  await store.write("_khochat.json", text);
  if ((await (await store.read("_khochat.json"))?.text()) !== text) throw new StoreError("other", "Ghi được nhưng đọc lại không khớp. Có thể máy chủ đang trả bản cũ, hãy thử lại.");
  return { config: { ...config, region: store.region }, found };
}
