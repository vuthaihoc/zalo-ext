import type { Bytes } from "../types.ts";

/** Thông tin gắn vào ảnh, để ảnh tách khỏi kho vẫn biết của ai, lúc nào, về việc gì. */
export interface ImageMeta {
  accountId: string;
  msgId: string;
  /** g_123, u_456 */
  convId: string;
  convName: string;
  senderId: string;
  senderName: string;
  /** 2026-12-22T14:30:05+07:00 */
  sentAt: string;
  caption: string;
  context: string;
  contextSource: string;
  /** Ghi ngày gửi vào cả XMP, khi EXIF có sẵn của ảnh không có ngày */
  dateInXmp?: boolean;
}

export const concat = (...parts: ArrayLike<number>[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
export const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
export const utf8 = (s: string) => new TextEncoder().encode(s);
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

// ---- EXIF: khối TIFF, little-endian ----

const ASCII = 2, BYTE = 1, LONG = 4, UNDEFINED = 7;
type Entry = [tag: number, type: number, data: Uint8Array];

const text = (s: string) => concat(utf8(clean(s)), [0]);
/** Các trường XP* của Windows dùng UTF-16LE */
const utf16 = (s: string) => {
  const t = clean(s) + "\0";
  const out = new Uint8Array(t.length * 2);
  for (let i = 0; i < t.length; i++) { out[i * 2] = t.charCodeAt(i) & 255; out[i * 2 + 1] = t.charCodeAt(i) >> 8; }
  return out;
};

function ifd(entries: Entry[], start: number): Bytes {
  const sorted = [...entries].sort((a, b) => a[0] - b[0]);
  const head = new Uint8Array(2 + sorted.length * 12 + 4);
  const v = new DataView(head.buffer);
  v.setUint16(0, sorted.length, true);
  const tail: Uint8Array[] = [];
  let at = start + head.length;
  sorted.forEach(([tag, type, data], i) => {
    const p = 2 + i * 12;
    v.setUint16(p, tag, true); v.setUint16(p + 2, type, true);
    v.setUint32(p + 4, type === LONG ? data.length / 4 : data.length, true);
    if (data.length <= 4) head.set(data, p + 8);
    else { v.setUint32(p + 8, at, true); const even = data.length % 2 ? concat(data, [0]) : data; tail.push(even); at += even.length; }
  });
  return concat(head, ...tail);
}

export function buildExif(m: ImageMeta): Bytes {
  const describe = m.caption || m.context;
  const root: Entry[] = [
    [0x013b, ASCII, text(m.senderName)], [0x9c9d, BYTE, utf16(m.senderName)],
    [0x9c9e, BYTE, utf16([m.convName, m.senderName, "zalo"].join(";"))],
  ];
  if (describe) root.push([0x010e, ASCII, text(describe)], [0x9c9c, BYTE, utf16(describe)]);
  const exif: Entry[] = [
    [0x9000, UNDEFINED, ascii("0232")],
    [0x9003, ASCII, text(m.sentAt.slice(0, 19).replaceAll("-", ":").replace("T", " "))],
    [0x9011, ASCII, text(m.sentAt.slice(19))],
    // Bản sao rút gọn, phòng khi phần mềm khác xoá XMP
    [0x9286, UNDEFINED, concat(ascii("ASCII\0\0\0"), ascii(JSON.stringify({ msgId: m.msgId, convId: m.convId, sentAt: m.sentAt })))],
  ];
  const pointer = (n: number): Entry => [0x8769, LONG, new Uint8Array(Uint32Array.of(n).buffer)];
  const size = ifd([...root, pointer(0)], 8).length;
  return concat(ascii("II"), [42, 0, 8, 0, 0, 0], ifd([...root, pointer(8 + size)], 8), ifd(exif, 8 + size));
}

// ---- XMP ----

const NS = "urn:khochat:1.0:";
const xml = (s: string) => clean(s).replace(/[&<>"\n\r\t]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? `&#${c.charCodeAt(0)};`);

function ownFields(m: ImageMeta) {
  const f = { v: "1", accountId: m.accountId, msgId: m.msgId, convId: m.convId, convName: m.convName, senderId: m.senderId, senderName: m.senderName, sentAt: m.sentAt, caption: m.caption, context: m.context, contextSource: m.contextSource };
  return Object.entries(f).filter(([, v]) => v).map(([k, v]) => `khochat:${k}="${xml(v)}"`).join(" ")
    + (m.dateInXmp ? ` xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" photoshop:DateCreated="${xml(m.sentAt)}"` : "");
}

export function buildXmp(m: ImageMeta) {
  const li = (s: string) => `<rdf:li>${xml(s)}</rdf:li>`;
  const describe = m.caption || m.context;
  return `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`
    + `<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:khochat="${NS}" ${ownFields(m)}>`
    + `<dc:creator><rdf:Seq>${li(m.senderName)}</rdf:Seq></dc:creator>`
    + (describe ? `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xml(describe)}</rdf:li></rdf:Alt></dc:description>` : "")
    + `<dc:subject><rdf:Bag>${[m.convName, m.senderName, "zalo"].map(li).join("")}</rdf:Bag></dc:subject>`
    + `</rdf:Description></rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>`;
}

/** Ảnh đã có XMP riêng: giữ nguyên, chỉ thêm khối của ta. null khi không hiểu XMP cũ. */
export function extendXmp(existing: string, m: ImageMeta) {
  const end = existing.lastIndexOf("</rdf:RDF>");
  if (end < 0) return null;
  if (/DateCreated/.test(existing)) m = { ...m, dateInXmp: false };
  return `${existing.slice(0, end)}<rdf:Description rdf:about="" xmlns:khochat="${NS}" ${ownFields(m)}/>${existing.slice(end)}`;
}
