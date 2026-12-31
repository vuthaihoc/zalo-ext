/**
 * Tìm một khung hình trong video MP4 hay MOV để làm ảnh bìa. Chỉ đọc mục lục của video và đúng khung hình đó, nên video 70 MB nằm trên mạng cũng chỉ phải tải vài trăm KB.
 * Ở đây không giải mã hình, việc đó để WebCodecs của trình duyệt làm.
 */
import type { Reader } from "./reader.ts";
import type { Bytes } from "./types.ts";

/** Đủ để VideoDecoder vẽ ra hình. turn: phải xoay chừng này độ theo chiều kim đồng hồ, vì điện thoại quay dọc vẫn ghi hình nằm ngang */
export interface Still { codec: string; description?: Bytes; data: Bytes; width: number; height: number; turn: 0 | 90 | 180 | 270 }

/** Mục lục của video dài một giờ cũng chỉ khoảng 2 MB */
const LIMITS = { index: 24 << 20, frame: 12 << 20 };
/** Đầu video hay là màn hình đen, nên lấy khung hình đầu tiên sau chừng này giây, miễn là không quá xa */
const SKIP = 1, FAR = 10;

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const name4 = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** Các hộp nằm trong b, từ byte `from`. Tên → nội dung; hộp trùng tên thì theo thứ tự */
function* boxes(b: Bytes, from = 0): Generator<[string, Bytes]> {
  for (let at = from; at + 8 <= b.length;) {
    let size = view(b).getUint32(at), head = 8;
    if (size === 1 && at + 16 <= b.length) { size = Number(view(b).getBigUint64(at + 8)); head = 16; }
    if (size === 0) size = b.length - at;
    if (size < head) return;
    yield [name4(b, at + 4), b.subarray(at + head, at + size) as Bytes];
    at += size;
  }
}
const inside = (b: Bytes | undefined, ...path: string[]) => path.reduce<Bytes | undefined>((x, name) => { if (x) for (const [n, body] of boxes(x)) if (n === name) return body; return undefined; }, b);

async function indexOf(r: Reader): Promise<Bytes | null> {
  for (let at = 0, n = 0; at + 8 <= r.size && n < 200; n++) {
    const h = await r.read(at, at + 16);
    if (h.length < 8) return null;
    let size = view(h).getUint32(0), head = 8;
    if (size === 1 && h.length === 16) { size = Number(view(h).getBigUint64(8)); head = 16; }
    if (size === 0) size = r.size - at;
    if (size < head) return null;
    if (name4(h, 4) === "moov") return size > LIMITS.index ? null : r.read(at + head, at + size);
    at += size;
  }
  return null;
}

const hex = (n: number) => n.toString(16).padStart(2, "0"), two = (n: number) => String(n).padStart(2, "0");
/** Tên bộ mã hoá theo cách WebCodecs hiểu. Bộ nào không biết thì thôi */
function codecOf(kind: string, entry: Bytes): Pick<Still, "codec" | "description"> | null {
  const kids = new Map(boxes(entry, 78));
  if (kind === "avc1" || kind === "avc3") {
    const c = kids.get("avcC");
    return c && c.length > 4 ? { codec: `${kind}.${hex(c[1]!)}${hex(c[2]!)}${hex(c[3]!)}`, description: c } : null;
  }
  if (kind === "hvc1" || kind === "hev1") {
    const c = kids.get("hvcC");
    if (!c || c.length < 23) return null;
    let flags = 0;
    for (let i = 0; i < 32; i++) if ((c[2 + (i >> 3)]! >> (7 - (i & 7))) & 1) flags += 2 ** i;
    const more = [...c.subarray(6, 12)];
    while (more.length && !more.at(-1)) more.pop();
    return { codec: [kind, `${["", "A", "B", "C"][c[1]! >> 6]}${c[1]! & 31}`, flags.toString(16), `${c[1]! & 32 ? "H" : "L"}${c[12]}`, ...more.map((x) => x.toString(16))].join("."), description: c };
  }
  if (kind === "vp09") { const c = kids.get("vpcC"); return c && c.length > 6 ? { codec: `vp09.${two(c[4]!)}.${two(c[5]!)}.${two(c[6]! >> 4)}` } : null; }
  if (kind === "av01") { const c = kids.get("av1C"); return c && c.length > 2 ? { codec: `av01.${c[1]! >> 5}.${two(c[1]! & 31)}${c[2]! & 128 ? "H" : "M"}.${c[2]! & 64 ? (c[2]! & 32 ? "12" : "10") : "08"}` } : null; }
  return null;
}

/** null khi không phải MP4, không có hình, hoặc hình ghi theo cách ở đây không biết */
export async function stillOf(r: Reader): Promise<Still | null> {
  const index = await indexOf(r);
  for (const [name, track] of index ? boxes(index) : []) {
    const media = name === "trak" ? inside(track, "mdia") : undefined, kind = inside(media, "hdlr");
    if (!kind || kind.length < 12 || name4(kind, 8) !== "vide") continue;
    const table = inside(media, "minf", "stbl"), get = (n: string) => inside(table, n), [stsd, stts, stsc, stsz, near, far, stss] = ["stsd", "stts", "stsc", "stsz", "stco", "co64", "stss"].map(get);
    const chunks = near ?? far, clock = inside(media, "mdhd"), where = inside(track, "tkhd");
    if (!stsd || !stts || !stsc || !stsz || !chunks || !clock || !where) return null;
    const [entry] = [...boxes(stsd, 8)], codec = entry && codecOf(...entry);
    if (!codec) return null;
    const u32 = (b: Bytes, at: number) => (at + 4 <= b.length ? view(b).getUint32(at) : 0), scale = u32(clock, clock[0] ? 20 : 12) || 1;

    // Khung hình vẽ được một mình, tính từ 0, theo thứ tự thời gian
    const count = u32(stsz, 8), keys = stss ? Array.from({ length: Math.min(u32(stss, 4), 5000) }, (_, i) => u32(stss, 8 + i * 4) - 1) : [...Array(Math.min(count, 5000)).keys()];
    const timeOf = (sample: number) => { let t = 0, left = sample; for (let i = 0; i < u32(stts, 4); i++) { const n = u32(stts, 8 + i * 8), d = u32(stts, 12 + i * 8); if (left < n) return (t + left * d) / scale; t += n * d; left -= n; } return t / scale; };
    const sample = keys.find((k) => { const t = timeOf(k); return t >= SKIP && t <= FAR; }) ?? keys[0];
    if (sample === undefined || sample < 0 || sample >= count) return null;

    const sizeOf = (i: number) => u32(stsz, 4) || u32(stsz, 12 + i * 4), total = u32(chunks, 4);
    let first = 0, chunk = 0, per = 0;
    for (let i = 0; ; i++) { // mỗi dòng: từ khúc này trở đi, mỗi khúc có từng này khung hình
      if (i >= u32(stsc, 4)) return null;
      chunk = u32(stsc, 8 + i * 12) - 1; per = u32(stsc, 12 + i * 12);
      const until = i + 1 < u32(stsc, 4) ? u32(stsc, 8 + (i + 1) * 12) - 1 : total, many = (until - chunk) * per;
      if (!per) return null;
      if (sample < first + many) break;
      first += many;
    }
    const skip = Math.floor((sample - first) / per);
    chunk += skip; first += skip * per;
    let at = near ? u32(near, 8 + chunk * 4) : Number(view(far!).getBigUint64(8 + chunk * 8));
    for (let i = first; i < sample; i++) at += sizeOf(i);
    const size = sizeOf(sample);
    if (!size || size > LIMITS.frame || at + size > r.size) return null;

    const m = where[0] ? 52 : 40, [a, b] = [view(where).getInt32(m), view(where).getInt32(m + 4)], turn = b > 0 ? 90 : b < 0 ? 270 : a < 0 ? 180 : 0;
    return { ...codec, data: await r.read(at, at + size), width: view(entry![1]).getUint16(24), height: view(entry![1]).getUint16(26), turn };
  }
  return null;
}
