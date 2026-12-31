import { openZip, type Zip } from "../core/zip.ts";
import type { Reader } from "../core/reader.ts";
import type { Bytes } from "../core/types.ts";
import { sniff } from "../core/image/embed.ts";
import { parseXml, type Node } from "./xml.ts";

/** Chỉ cần trang đầu, nên mỗi phần đọc nhiều nhất chừng này chữ. Ảnh lớn hơn thì bỏ qua */
export const LIMIT = { text: 1 << 20, image: 8 << 20 };
const DRAWN = new Set(["png", "jpg", "gif", "webp"]);

export interface Package {
  xml(path: string): Promise<Node | null>;
  image(path: string): Promise<Blob | null>;
  /** Những phần mà file này trỏ tới, theo mã. type là đoạn cuối trong tên loại, ví dụ "image", "slideLayout" */
  links(path: string): Promise<Map<string, { type: string; path: string }>>;
}
/** "../media/a.png" tính từ file `from` */
function resolve(from: string, to: string) {
  const out = to.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const p of to.split("/")) if (p === "..") out.pop(); else if (p && p !== ".") out.push(p);
  return out.join("/");
}
async function packageOf(zip: Zip): Promise<Package> {
  const xml = async (path: string) => { const b = await zip.take(path, LIMIT.text, true); return b && parseXml(new TextDecoder(b[0] === 0xff ? "utf-16le" : "utf-8").decode(b)); };
  return {
    xml,
    async image(path) {
      const b: Bytes | null = await zip.take(path, LIMIT.image).catch(() => null);
      return b && DRAWN.has(sniff(b)?.ext ?? "") ? new Blob([b]) : null;
    },
    async links(path) {
      const cut = path.lastIndexOf("/") + 1, x = await xml(`${path.slice(0, cut)}_rels/${path.slice(cut)}.rels`);
      return new Map((x?.kids[0]?.kids ?? []).filter((r) => r.at.Id && r.at.TargetMode !== "External").map((r) => [r.at.Id!, { type: r.at.Type?.split("/").at(-1) ?? "", path: resolve(path, r.at.Target ?? "") }]));
    },
  };
}

/** Ảnh trang trắng nằm trong mẫu của python-docx và python-pptx. File do các công cụ tự động tạo ra vẫn mang theo nó, nên không phải ảnh của tài liệu */
const BLANK = new Set([0x67d6c8a2, 0xad0ea05a]);
/** main: phần chính của tài liệu. cover: ảnh trang đầu do phần mềm Office cất sẵn trong file, PowerPoint luôn có */
export async function openOffice(r: Reader): Promise<{ pack: Package; main: string; cover: Blob | null } | null> {
  const zip = await openZip(r);
  if (!zip) return null;
  const pack = await packageOf(zip), top = [...(await pack.links("")).values()], main = top.find((l) => l.type === "officeDocument")?.path;
  const cover = top.find((l) => l.type === "thumbnail")?.path;
  return main ? { pack, main, cover: cover && !BLANK.has(zip.entries.find((e) => e.name === cover)?.crc ?? 0) ? await pack.image(cover) : null } : null;
}
