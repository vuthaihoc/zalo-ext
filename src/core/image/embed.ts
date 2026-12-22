import type { Bytes } from "../types.ts";
import { ascii, buildExif, buildXmp, concat, extendXmp, utf8, type ImageMeta } from "./meta.ts";

export interface FileKind { ext: string; mime: string }

const at = (b: Uint8Array, i: number, s: string) => { for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false; return true; };
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const decode = (b: Uint8Array) => new TextDecoder().decode(b);

const PNG = "\x89PNG\r\n\x1a\n";
const JXL_BOX = "\0\0\0\x0cJXL \r\n\x87\n";

/** Nhận dạng theo nội dung, vì đường dẫn và Content-Type của Zalo không đáng tin. */
export function sniff(b: Uint8Array): FileKind | null {
  if (at(b, 0, "\xff\xd8\xff")) return { ext: "jpg", mime: "image/jpeg" };
  if (at(b, 0, PNG)) return { ext: "png", mime: "image/png" };
  if (at(b, 0, "RIFF") && at(b, 8, "WEBP")) return { ext: "webp", mime: "image/webp" };
  if (at(b, 0, "GIF8")) return { ext: "gif", mime: "image/gif" };
  if (at(b, 0, "\xff\x0a") || at(b, 0, JXL_BOX)) return { ext: "jxl", mime: "image/jxl" };
  if (at(b, 4, "ftyp")) return at(b, 8, "M4A") ? { ext: "m4a", mime: "audio/mp4" } : /^(avif|avis)/.test(decode(b.subarray(8, 12))) ? { ext: "avif", mime: "image/avif" } : /^(heic|heix|mif1)/.test(decode(b.subarray(8, 12))) ? { ext: "heic", mime: "image/heic" } : { ext: "mp4", mime: "video/mp4" };
  if (at(b, 0, "ID3") || (b[0] === 0xff && ((b[1] ?? 0) & 0xf6) === 0xf2)) return { ext: "mp3", mime: "audio/mpeg" };
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xf6) === 0xf0) return { ext: "aac", mime: "audio/aac" };
  if (at(b, 0, "#!AMR")) return { ext: "amr", mime: "audio/amr" };
  if (at(b, 0, "OggS")) return { ext: "ogg", mime: "audio/ogg" };
  return null;
}

/**
 * Chèn EXIF và XMP, không nén lại ảnh. EXIF có sẵn thì để nguyên.
 * null khi định dạng không hỗ trợ hoặc file có cấu trúc lạ; khi đó lưu file gốc.
 */
export function embed(b: Bytes, m: ImageMeta): Bytes | null {
  try {
    switch (sniff(b)?.ext) {
      case "jpg": return jpeg(b, m);
      case "png": return png(b, m);
      case "webp": return webp(b, m);
      case "jxl": return jxl(b, m);
      default: return null;
    }
  } catch { return null; }
}

/** EXIF có sẵn được giữ nguyên; nếu trong đó không có ngày giờ nào thì ghi ngày gửi vào XMP. */
const undated = (m: ImageMeta, exif: Uint8Array): ImageMeta => ({ ...m, dateInXmp: !/\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/.test(new TextDecoder("latin1").decode(exif)) });

// ---- JPEG: các đoạn APP1 ----

const EXIF_ID = "Exif\0\0", XMP_ID = "http://ns.adobe.com/xap/1.0/\0";

function jpeg(b: Bytes, m: ImageMeta) {
  const v = view(b);
  let i = 2, insert = 2, hasExif = false;
  let oldXmp: { from: number; to: number } | null = null;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    if (marker < 0xe0 && marker !== 0xfe) break; // hết phần đầu file
    const to = i + 2 + v.getUint16(i + 2);
    if (to > b.length) return null;
    if (marker === 0xe0 && i === insert) insert = to; // JFIF phải đứng trước
    if (marker === 0xe1 && at(b, i + 4, EXIF_ID)) { hasExif = true; insert = to; m = undated(m, b.subarray(i, to)); }
    if (marker === 0xe1 && at(b, i + 4, XMP_ID)) oldXmp = { from: i, to };
    i = to;
  }
  const segment = (id: string, data: Uint8Array) => {
    const n = 2 + id.length + data.length;
    if (n > 0xffff) throw new Error("đoạn APP1 quá dài");
    return concat([0xff, 0xe1, n >> 8, n & 255], ascii(id), data);
  };
  const exif = hasExif ? [] : segment(EXIF_ID, buildExif(m));
  if (oldXmp) {
    const next = extendXmp(decode(b.subarray(oldXmp.from + 4 + XMP_ID.length, oldXmp.to)), m);
    if (next === null) return null;
    const xmp = segment(XMP_ID, utf8(next));
    // Đoạn XMP cũ có thể đứng trước hoặc sau chỗ chèn EXIF
    return insert <= oldXmp.from
      ? concat(b.subarray(0, insert), exif, b.subarray(insert, oldXmp.from), xmp, b.subarray(oldXmp.to))
      : concat(b.subarray(0, oldXmp.from), xmp, b.subarray(oldXmp.to, insert), exif, b.subarray(insert));
  }
  return concat(b.subarray(0, insert), exif, segment(XMP_ID, utf8(buildXmp(m))), b.subarray(insert));
}

// ---- PNG: khối eXIf và iTXt, đặt ngay sau IHDR để đọc được từ đầu file ----

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b: Uint8Array) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255]! ^ (c >>> 8); return ~c >>> 0; };
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

function png(b: Bytes, m: ImageMeta) {
  const v = view(b);
  const chunk = (type: string, data: Uint8Array) => { const body = concat(ascii(type), data); return concat(be32(data.length), body, be32(crc(body))); };
  const KEY = "XML:com.adobe.xmp\0";
  let hasExif = false, xmp = "", old: { from: number; to: number } | null = null;
  for (let i = 8; i + 12 <= b.length;) {
    const to = i + 12 + v.getUint32(i);
    if (at(b, i + 4, "eXIf")) { hasExif = true; m = undated(m, b.subarray(i, to)); }
    if (at(b, i + 4, "iTXt") && at(b, i + 8, KEY)) {
      if (b[i + 8 + KEY.length]) return null; // XMP nén, không đụng vào
      const next = extendXmp(decode(b.subarray(i + 8 + KEY.length + 4, to - 4)), m);
      if (next === null) return null;
      xmp = next; old = { from: i, to };
    }
    i = to;
  }
  const ihdr = 8 + 25;
  const added = concat(hasExif ? [] : chunk("eXIf", buildExif(m)), chunk("iTXt", concat(ascii(`${KEY}\0\0\0\0`), utf8(xmp || buildXmp(m)))));
  return old ? concat(b.subarray(0, ihdr), added, b.subarray(ihdr, old.from), b.subarray(old.to)) : concat(b.subarray(0, ihdr), added, b.subarray(ihdr));
}

// ---- WebP: cần khối VP8X khai báo có EXIF/XMP ----

function webp(b: Bytes, m: ImageMeta) {
  const v = view(b);
  const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
  const chunk = (id: string, data: Uint8Array) => concat(ascii(id), [data.length & 255, (data.length >> 8) & 255, (data.length >> 16) & 255, data.length >>> 24], data, data.length % 2 ? [0] : []);
  const parts: { id: string; data: Uint8Array }[] = [];
  for (let i = 12; i + 8 <= b.length;) {
    const n = v.getUint32(i + 4, true);
    if (i + 8 + n > b.length) return null;
    parts.push({ id: decode(b.subarray(i, i + 4)), data: b.subarray(i + 8, i + 8 + n) });
    i += 8 + n + (n % 2);
  }
  let head = parts.find((p) => p.id === "VP8X")?.data.slice();
  if (!head) {
    const d = parts[0]?.data;
    if (!d) return null;
    let w: number, h: number, alpha = 0;
    if (parts[0]!.id === "VP8 ") { const x = view(d); w = x.getUint16(6, true) & 0x3fff; h = x.getUint16(8, true) & 0x3fff; } else if (parts[0]!.id === "VP8L") { const bits = view(d).getUint32(1, true); w = (bits & 0x3fff) + 1; h = ((bits >>> 14) & 0x3fff) + 1; alpha = (bits >>> 28) & 1 ? 0x10 : 0; } else return null;
    head = concat([alpha, 0, 0, 0], le24(w - 1), le24(h - 1));
  }
  head[0] = head[0]! | 0x08 | 0x04;
  const oldExif = parts.find((p) => p.id === "EXIF"), oldXmp = parts.find((p) => p.id === "XMP ");
  if (oldExif) m = undated(m, oldExif.data);
  const xmp = oldXmp ? extendXmp(decode(oldXmp.data), m) : buildXmp(m);
  if (xmp === null) return null;
  const body = concat(ascii("WEBP"), chunk("VP8X", head), ...parts.filter((p) => !["VP8X", "EXIF", "XMP "].includes(p.id)).map((p) => chunk(p.id, p.data)), chunk("EXIF", oldExif?.data ?? buildExif(m)), chunk("XMP ", utf8(xmp)));
  return concat(ascii("RIFF"), new Uint8Array(Uint32Array.of(body.length).buffer), body);
}

// ---- JPEG XL: khối "Exif" và "xml " trong vỏ ISO BMFF. Ảnh trần (không vỏ) thì bọc thêm vỏ. ----

function jxl(b: Bytes, m: ImageMeta) {
  const box = (id: string, data: Uint8Array) => concat(be32(data.length + 8), ascii(id), data);
  const exifBox = () => box("Exif", concat([0, 0, 0, 0], buildExif(m))); // 4 byte đầu: vị trí của khối TIFF
  const ours = () => box("xml ", utf8(buildXmp(m)));
  if (at(b, 0, "\xff\x0a")) return concat(ascii(JXL_BOX), box("ftyp", ascii("jxl \0\0\0\0jxl ")), exifBox(), ours(), box("jxlc", b));

  const v = view(b);
  let insert = 0, hasExif = false, xml: { from: number; to: number } | null = null;
  for (let i = 0; i + 8 <= b.length;) {
    let n = v.getUint32(i), headSize = 8;
    if (n === 1) { n = Number(v.getBigUint64(i + 8)); headSize = 16; }
    const to = n === 0 ? b.length : i + n;
    if (to > b.length || (n !== 0 && n < headSize)) return null;
    if (at(b, i + 4, "ftyp") || at(b, i + 4, "jxll")) insert = to; // hai khối này phải đứng đầu
    if (at(b, i + 4, "Exif")) { hasExif = true; m = undated(m, b.subarray(i, to)); }
    if (at(b, i + 4, "xml ") && n !== 0) xml = { from: i + headSize, to };
    // Metadata nén: có thể đã có Exif bên trong, chỉ thêm XMP
    if (at(b, i + 4, "brob") && at(b, i + 8, "Exif")) hasExif = true;
    i = to;
  }
  if (!insert) return null;
  const exif = hasExif ? [] : exifBox();
  if (!xml) return concat(b.subarray(0, insert), exif, ours(), b.subarray(insert));
  const next = extendXmp(decode(b.subarray(xml.from, xml.to)), m);
  if (next === null) return null;
  return concat(b.subarray(0, insert), exif, b.subarray(insert, xml.from - 8), box("xml ", utf8(next)), b.subarray(xml.to));
}
