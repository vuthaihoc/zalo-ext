/** Ký yêu cầu S3 theo AWS Signature Version 4. */
import type { Bytes } from "../core/types.ts";

export interface Keys { accessKeyId: string; secretAccessKey: string; region: string }

const utf8 = (s: string) => new TextEncoder().encode(s) as Bytes;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (data: Bytes | ArrayBuffer | string) => hex(await crypto.subtle.digest("SHA-256", typeof data === "string" ? utf8(data) : data));

/** Mã hoá theo quy tắc của S3: chặt hơn encodeURIComponent ở vài ký tự */
export const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const encodePath = (s: string) => s.split("/").map(encode).join("/");

async function hmac(key: ArrayBuffer | Bytes, text: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, utf8(text));
}

/** Trả về các header phải gửi kèm. `path` đã mã hoá; `query` chưa mã hoá. */
export async function sign(keys: Keys, r: { method: string; host: string; path: string; query: Record<string, string>; bodyHash: string; now: Date; headers?: Record<string, string> }) {
  const stamp = r.now.toISOString().replace(/[-:]|\.\d+/g, ""), day = stamp.slice(0, 8);
  const headers: Record<string, string> = { ...r.headers, host: r.host, "x-amz-content-sha256": r.bodyHash, "x-amz-date": stamp };
  const names = Object.keys(headers).sort(), signed = names.join(";");
  const canonical = [r.method, r.path, queryString(r.query), ...names.map((n) => `${n}:${headers[n]!.trim()}`), "", signed, r.bodyHash].join("\n");
  const scope = `${day}/${keys.region}/s3/aws4_request`;
  let key: ArrayBuffer | Bytes = utf8(`AWS4${keys.secretAccessKey}`);
  for (const part of [day, keys.region, "s3", "aws4_request"]) key = await hmac(key, part);
  const signature = hex(await hmac(key, ["AWS4-HMAC-SHA256", stamp, scope, await sha256(canonical)].join("\n")));
  const { host: _, ...send } = headers; // trình duyệt tự đặt Host
  return { ...send, authorization: `AWS4-HMAC-SHA256 Credential=${keys.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}` };
}

export const queryString = (q: Record<string, string>) => Object.keys(q).sort().map((k) => `${encode(k)}=${encode(q[k]!)}`).join("&");
