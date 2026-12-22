import type { ConvType, MediaKind } from "./types.ts";

/** Bỏ dấu và viết thường, để so khớp khi tìm. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").toLowerCase();

/** Bỏ dấu, chữ thường, chỉ còn a-z 0-9 và gạch nối; cắt theo từ. */
export function slug(text: string, max: number, fallback: string) {
  const s = fold(text).replace(/https?:\/\/\S+/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!s) return fallback;
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1).lastIndexOf("-");
  return s.slice(0, cut >= max / 2 ? cut : max).replace(/-+$/, "");
}

const PREFIX: Record<ConvType, string> = { user: "u", group: "g", me: "me", oa: "oa" };
/** Phần nhận diện của thư mục. Tên phía sau `__` chỉ để đọc. */
export const convKey = (type: ConvType, id: string) => `${PREFIX[type]}_${id.replace(/[^\w.-]/g, "")}`;
export const convDir = (type: ConvType, id: string, name: string) => `${convKey(type, id)}__${slug(name, 40, "khong-ten")}`;

const utf8 = new TextEncoder();
function cutBytes(s: string, max: number) {
  let out = "", n = 0;
  for (const ch of s) { n += utf8.encode(ch).length; if (n > max) break; out += ch; }
  return out;
}

/** Tách tên gốc thành phần tên an toàn và đuôi. Giữ dấu tiếng Việt, bỏ ký tự mà Windows hoặc Chrome không cho ghi. */
export function cleanFileName(original: string) {
  const s = original.normalize("NFC").replace(/[\p{Extended_Pictographic}\u200d\ufe0f\p{Cf}]/gu, "").replace(/[<>:"/\\|?*~%\p{Cc}]/gu, "_").trim();
  const dot = s.lastIndexOf(".");
  const hasExt = dot >= 0 && /^[A-Za-z0-9_-]{1,10}$/.test(s.slice(dot + 1));
  let ext = hasExt ? s.slice(dot + 1).toLowerCase() : "bin";
  if (/^(lnk|local|scf|url|crswap)$/.test(ext)) ext += "_"; // Chrome từ chối tạo các đuôi này
  const base = cutBytes(hasExt ? s.slice(0, dot) : s, 100).replace(/[. ]+$/, "").trim();
  return { base: base || "file", ext };
}

const FOLDER: Record<MediaKind, string> = { image: "images", video: "videos", voice: "voices", file: "files" };

export interface MediaName {
  kind: MediaKind; stamp: string; conversation: string; sender: string; description: string; originalName?: string;
  msgId: string; index: number; count: number; ext: string;
}

export function mediaPath(m: MediaName) {
  const original = m.kind === "file" && m.originalName ? cleanFileName(m.originalName) : null;
  const middle = original ? original.base : slug(m.description, 40, { image: "anh", video: "video", voice: "thoai", file: "file" }[m.kind]);
  const n = m.count > 1 ? `-${String(m.index + 1).padStart(2, "0")}` : "";
  const id = m.msgId.replace(/[^\w-]/g, "");
  return `media/${FOLDER[m.kind]}/${m.stamp}__${slug(m.conversation, 24, "khong-ten")}__${slug(m.sender, 20, "khong-ro")}__${middle}__${id}${n}.${original?.ext ?? m.ext}`;
}
