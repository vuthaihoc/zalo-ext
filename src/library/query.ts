/** Câu tìm kiếm: chữ thường, cụm trong ngoặc kép, và các bộ lọc như from:"Trần B" in:gia-đình has:ảnh before:2026-12-01. Có cả tên tiếng Việt. */
import { addDays } from "../core/day.ts";
import { fold } from "../core/naming.ts";

export type Has = "image" | "video" | "voice" | "file" | "link" | "like";
export interface Query { words: string[]; from: string[]; in: string[]; has: Has[]; /** Từ ngày, tới hết ngày */ since?: string; until?: string; /** Đúng một người, chọn từ danh sách */ uid?: string }

const NAMES: Record<string, "from" | "in" | "has" | "after" | "before" | "on"> = {
  from: "from", nguoi: "from", gui: "from", in: "in", nhom: "in", trong: "in", has: "has", co: "has",
  after: "after", tu: "after", sau: "after", before: "before", truoc: "before", on: "on", ngay: "on",
};
const HAS: Record<string, Has> = { image: "image", photo: "image", anh: "image", hinh: "image", video: "video", voice: "voice", thoai: "voice", file: "file", tep: "file", link: "link", lienket: "link", like: "like", thich: "like", tim: "like" };

/** 2026-12-22, 22/12/2026, 2026-12 hoặc 12/2026. Trả về ngày đầu và ngày cuối của khoảng đó. */
export function readDate(text: string): [string, string] | null {
  const n = text.split(/[-/.]/).map(Number);
  if (n.length < 2 || n.length > 3 || n.some((x) => !Number.isInteger(x) || x <= 0)) return null;
  if (n[0]! < 1000) n.reverse();
  const [y, m, d] = n as [number, number, number?], pad = (x: number) => String(x).padStart(2, "0");
  if (y < 1000 || m > 12 || (d ?? 1) > 31) return null;
  const first = `${y}-${pad(m)}-${pad(d ?? 1)}`;
  if (Number.isNaN(Date.parse(first)) || new Date(`${first}T00:00:00Z`).getUTCMonth() + 1 !== m) return null;
  return [first, d ? first : addDays(`${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`, -1)];
}

export function parseQuery(text: string): Query {
  const q: Query = { words: [], from: [], in: [], has: [] };
  const later = (d: string) => { if (!q.since || d > q.since) q.since = d; }, sooner = (d: string) => { if (!q.until || d < q.until) q.until = d; };
  for (const m of text.matchAll(/(?:([\p{L}]+):)?(?:"([^"]*)"?|([^\s"]+))/gu)) {
    const value = fold((m[2] ?? m[3] ?? "").trim()), name = m[1] && NAMES[fold(m[1])];
    if (!value) continue;
    const date = name === "after" || name === "before" || name === "on" ? readDate(value) : null;
    if (name === "from" || name === "in") q[name].push(value);
    else if (name === "has" && HAS[value]) q.has.push(HAS[value]);
    else if (name === "after" && date) later(date[0]);
    else if (name === "before" && date) sooner(addDays(date[0], -1));
    else if (name === "on" && date) { later(date[0]); sooner(date[1]); }
    // Không phải bộ lọc hợp lệ, ví dụ "https://…" hay "giờ:": coi như chữ cần tìm
    else q.words.push(m[1] ? fold(m[0].replaceAll('"', "").trim()) : value);
  }
  return q;
}

/** Cắt đoạn chữ thành phần thường và phần khớp, để tô sáng. Chữ gốc có dấu vẫn giữ nguyên. */
export function highlight(text: string, words: string[]): { text: string; hit: boolean }[] {
  const chars = [...text.normalize("NFC")], at: number[] = [];
  let flat = "";
  chars.forEach((c, i) => { const f = fold(c); for (let k = 0; k < f.length; k++) at.push(i); flat += f; });
  const hit = new Uint8Array(chars.length);
  for (const w of words) for (let i = flat.indexOf(w); w && i >= 0; i = flat.indexOf(w, i + w.length)) for (let k = i; k < i + w.length; k++) hit[at[k]!] = 1;
  const out: { text: string; hit: boolean }[] = [];
  chars.forEach((c, i) => { const last = out.at(-1), h = !!hit[i]; if (last?.hit === h) last.text += c; else out.push({ text: c, hit: h }); });
  return out;
}

/** Lấy khoảng `max` ký tự quanh chỗ khớp đầu tiên. */
export function snippet(text: string, words: string[], max = 160) {
  const one = text.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const flat = fold(one), first = Math.min(...words.map((w) => flat.indexOf(w)).filter((i) => i >= 0), Infinity);
  const from = Number.isFinite(first) && first > max * 0.6 ? Math.max(0, one.lastIndexOf(" ", first - max / 3) + 1) : 0;
  return `${from ? "…" : ""}${one.slice(from, from + max).trimEnd()}${from + max < one.length ? "…" : ""}`;
}
