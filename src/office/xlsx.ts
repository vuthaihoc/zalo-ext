import type { Package } from "./open.ts";
import { deep, flag, kid, kidsOf } from "./xml.ts";

export interface Box { col: number; span: number; text: string; right?: boolean; center?: boolean; bold?: boolean; fill?: string; color?: string }
/** cols: bề rộng từng cột, tính bằng số chữ. rows: chỉ những hàng ở đầu bảng, kể cả hàng trống */
export interface Sheet { kind: "xlsx"; cols: number[]; rows: Box[][] }

const MOST = { rows: 30, cols: 12 };
/** "BC12" → 54 */
const colOf = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const rgb = (s: string | undefined) => (s && /^[\da-f]{8}$/i.test(s) && !/^00/.test(s) ? `#${s.slice(2)}` : undefined);

/** Số trong Excel: ngày tháng cũng chỉ là số, cách ghi nằm ở kiểu của ô. Chỉ cần gần giống, vì ảnh rất nhỏ */
export function showNumber(n: number, id: number, code = ""): string {
  const bareCode = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  if ((id >= 14 && id <= 17) || id === 22 || (/[dy]/i.test(bareCode) && id > 49)) { const d = new Date(Math.round((n - 25569) * 864e5)); return Number.isNaN(d.getTime()) ? String(n) : `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`; }
  if ((id >= 18 && id <= 21) || (/h/i.test(bareCode) && id > 49)) { const m = Math.round((n % 1) * 1440); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }
  if (id === 9 || id === 10 || bareCode.includes("%")) return `${(n * 100).toLocaleString("vi-VN", { maximumFractionDigits: id === 9 ? 0 : 2 })}%`;
  if ([3, 4, 37, 38, 39, 40, 41, 42, 43, 44].includes(id) || bareCode.includes("#,##")) return n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  return String(Number(n.toPrecision(11)));
}

export async function readXlsx(pack: Package, main: string): Promise<Sheet | null> {
  const book = kid((await pack.xml(main)) ?? undefined, "workbook"), links = await pack.links(main), first = kidsOf(kid(book, "sheets"), "sheet").find((s) => !s.at.state || s.at.state === "visible");
  const at = links.get(first?.at.id ?? "")?.path, of = (type: string) => { const p = [...links.values()].find((l) => l.type === type)?.path; return p ? pack.xml(p) : null; };
  const sheet = kid((at && (await pack.xml(at))) || undefined, "worksheet");
  if (!sheet) return null;
  const style = kid((await of("styles")) ?? undefined, "styleSheet"), fonts = kidsOf(kid(style, "fonts"), "font"), fills = kidsOf(kid(style, "fills"), "fill"), looks = kidsOf(kid(style, "cellXfs"), "xf");
  const codes = new Map(kidsOf(kid(style, "numFmts"), "numFmt").map((f) => [Number(f.at.numFmtId), f.at.formatCode ?? ""]));
  // Có phần mềm không ghi địa chỉ hàng và ô, lúc đó là hàng kế, ô kế
  let row = -1;
  const cells = kidsOf(kid(sheet, "sheetData"), "row").flatMap((r) => { let col = -1; row = r.at.r ? Number(r.at.r) - 1 : row + 1; return kidsOf(r, "c").map((c) => ({ c, row, col: (col = c.at.r ? colOf(c.at.r) : col + 1) })); }).filter((x) => x.row < MOST.rows && x.col < MOST.cols);
  const used = cells.some(({ c }) => c.at.t === "s") ? kidsOf(kid((await of("sharedStrings")) ?? undefined, "sst"), "si").map((s) => [...deep(s, "t", new Set(["rPh"]))].map((t) => t.text).join("")) : [];
  const joined = new Map(kidsOf(kid(sheet, "mergeCells"), "mergeCell").flatMap((m) => { const [a, b] = (m.at.ref ?? "").split(":"); return a && b ? [[a, colOf(b) - colOf(a) + 1] as const] : []; }));

  const cols = Array<number>(MOST.cols).fill(Number(kid(sheet, "sheetFormatPr")?.at.defaultColWidth) || 8.43), rows: Box[][] = [];
  for (const c of kidsOf(kid(sheet, "cols"), "col")) for (let i = Number(c.at.min) - 1; i < Math.min(Number(c.at.max), MOST.cols); i++) cols[i] = c.at.hidden === "1" ? 0 : Number(c.at.width) || cols[i]!;
  for (const { c, col, row } of cells) {
    const v = kid(c, "v")?.text ?? "", t = c.at.t, look = looks[Number(c.at.s ?? 0)], id = Number(look?.at.numFmtId ?? 0), n = Number(v), isNumber = (!t || t === "n") && v !== "" && Number.isFinite(n);
    const text = t === "s" ? used[n] ?? "" : t === "inlineStr" ? [...deep(c, "t")].map((x) => x.text).join("") : t === "b" ? (v === "1" ? "TRUE" : "FALSE") : isNumber ? showNumber(n, id, codes.get(id)) : v;
    const font = fonts[Number(look?.at.fontId ?? 0)], paint = kid(fills[Number(look?.at.fillId ?? 0)], "patternFill"), side = kid(look, "alignment")?.at.horizontal;
    const fill = paint?.at.patternType === "solid" ? rgb(kid(paint, "fgColor")?.at.rgb) : undefined, color = rgb(kid(font, "color")?.at.rgb), span = joined.get(c.at.r ?? "") ?? 1;
    if (!text && !fill) continue;
    while (rows.length <= row) rows.push([]);
    rows[row]!.push({ col, span, text, ...((side === "right" || (isNumber && !side)) && { right: true }), ...(side === "center" && { center: true }), ...(flag(kid(font, "b")) && { bold: true }), ...(fill && { fill }), ...(color && { color }) });
  }
  return { kind: "xlsx", cols, rows };
}
