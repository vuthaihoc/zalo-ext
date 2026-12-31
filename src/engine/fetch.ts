import type { Bytes } from "../core/types.ts";
import { MediaError } from "./types.ts";

/** Nội dung tin nhắn do người khác gửi, nên chỉ tải từ máy chủ của Zalo. Khớp với host_permissions. */
const HOSTS = /(^|\.)(zalo\.me|zdn\.vn|zadn\.vn|dlfl\.vn|dlfl\.me|dlmd\.me|zaloapp\.com)$/;
export const isZalo = (address: string) => { try { return HOSTS.test(new URL(address).hostname); } catch { return false; } };
const STALL = 30_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchMedia(address: string, maxBytes: number, stop: AbortSignal): Promise<{ bytes: Bytes; mime: string; from: string }> {
  const url = new URL(address);
  if (url.protocol === "http:") url.protocol = "https:";
  if (!HOSTS.test(url.hostname)) throw new MediaError("failed", `Không tải từ máy chủ lạ (${url.hostname})`);
  let last = "";
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(1000 * 2 ** i * (0.75 + Math.random() / 2));
    stop.throwIfAborted();
    try {
      let r = await get(url, "omit", maxBytes, stop);
      if (r.status === 401 || r.status === 403) r = await get(url, "include", maxBytes, stop);
      if (r.bytes) return { bytes: r.bytes, mime: r.mime, from: r.from };
      last = `HTTP ${r.status}`;
      if ([401, 403, 404, 410].includes(r.status)) throw new MediaError("expired", last);
      if (r.status < 500 && r.status !== 429 && r.status !== 408) break;
    } catch (e) {
      if (e instanceof MediaError || stop.aborted) throw e;
      last = (e as Error).name === "TimeoutError" ? "máy chủ không phản hồi" : "lỗi mạng";
    }
  }
  throw new MediaError("failed", last);
}

async function get(url: URL, credentials: RequestCredentials, maxBytes: number, stop: AbortSignal) {
  // Hạn tính theo lúc không nhận được gì, không theo tổng thời gian, để video lớn trên mạng chậm vẫn tải được
  const quiet = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const tick = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(new DOMException("", "TimeoutError")), STALL); };
  tick();
  try {
    const res = await fetch(url, { credentials, signal: AbortSignal.any([stop, quiet.signal]) });
    const mime = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (!res.ok || !res.body) { void res.body?.cancel(); return { status: res.status, mime, from: res.url, bytes: null }; }
    const tooBig = () => { void res.body?.cancel().catch(() => {}); return new MediaError("too-big", `Lớn hơn ${Math.round(maxBytes / 1048576)} MB`); };
    if (Number(res.headers.get("content-length")) > maxBytes) throw tooBig();
    const parts: Bytes[] = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      tick();
      size += value.length;
      if (size > maxBytes) { void reader.cancel(); throw new MediaError("too-big", `Lớn hơn ${Math.round(maxBytes / 1048576)} MB`); }
      parts.push(value as Bytes);
    }
    if (!size) return { status: 204, mime, from: res.url, bytes: null };
    return { status: res.status, mime, from: res.url, bytes: new Uint8Array(await new Blob(parts).arrayBuffer()) };
  } finally { clearTimeout(timer!); }
}
