/**
 * Ảnh và tên của video YouTube. Chỉ gọi khi người dùng đã bật, và chỉ cho link đang cuộn tới: YouTube biết địa chỉ mạng của máy này và mã của extension vừa hỏi video nào, không có cookie hay tài khoản.
 * Cất cùng chỗ với ảnh thu nhỏ, nên mỗi video chỉ hỏi một lần.
 */
import { sniff } from "../core/image/embed.ts";
import type { Bytes } from "../core/types.ts";
import { openThumbs, type Shelf } from "./thumbs.ts";

export interface Tube { title?: string; url?: string }
const LONG = 10_000, MOST = 1 << 20;

/** null: YouTube không có. Mất mạng thì ném lỗi, để lần sau hỏi lại */
async function ask(url: string): Promise<Response | null> {
  const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(LONG) });
  if (r.status >= 500 || r.status === 429) throw new Error(`YouTube báo lỗi ${r.status}`);
  return r.ok ? r : null;
}
async function find(id: string, open: () => Promise<Shelf>): Promise<Tube> {
  const shelf = await open().catch(() => null), at = `youtube/${id}`, [picture, name] = await Promise.all([at, `${at}/ten`].map((k) => shelf?.get(k).catch(() => undefined)));
  const keep = (k: string, d: ArrayBuffer) => void shelf?.put(k, d).catch(() => {});
  const image = async () => {
    if (picture) return picture;
    const b = await (await ask(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`))?.arrayBuffer();
    if (!b || b.byteLength > MOST || !sniff(new Uint8Array(b) as Bytes)) return undefined;
    keep(at, b);
    return b;
  };
  const title = async () => {
    if (name) return new TextDecoder().decode(name);
    const t = ((await (await ask(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`))?.json().catch(() => null)) as { title?: unknown } | null | undefined)?.title;
    if (typeof t !== "string" || !t.trim()) return undefined;
    keep(`${at}/ten`, new TextEncoder().encode(t.trim()).buffer as ArrayBuffer);
    return t.trim();
  };
  const [b, t] = await Promise.all([image(), title()]);
  return { ...(t && { title: t }), ...(b && { url: URL.createObjectURL(new Blob([b])) }) };
}

const asked = new Map<string, Promise<Tube>>(), known = new Map<string, Tube>();
export const knownTube = (id: string) => known.get(id);
export function tubeOf(id: string, open: () => Promise<Shelf> = openThumbs): Promise<Tube> {
  const had = asked.get(id);
  if (had) return had;
  const mine = find(id, open).then((t) => { known.set(id, t); return t; });
  asked.set(id, mine);
  mine.catch(() => asked.delete(id));
  return mine;
}
