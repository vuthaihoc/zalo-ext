import type { Package } from "./open.ts";
import { deep, flag, kid, kidsOf, type Node } from "./xml.ts";

// Mọi độ dài tính bằng point (1/72 inch), như cỡ chữ trong Word
export interface Run { text: string; size: number; bold?: boolean; italic?: boolean; serif?: boolean; color?: string }
export type Align = "left" | "center" | "right";
export interface Para { kind: "para"; runs: Run[]; align: Align; before: number; after: number; line: number; indent: number }
export interface Picture { kind: "picture"; image: Blob; w: number; h: number; align: Align }
export interface Table { kind: "table"; cols: number[]; rows: { span: number; fill?: string; paras: Para[] }[][] }
export type Block = Para | Picture | Table;
export interface Doc { kind: "docx"; w: number; h: number; margin: { top: number; left: number; right: number }; blocks: Block[] }

/** Trang đầu không thể có nhiều hơn chừng này đoạn, hàng và ảnh */
const MOST = { blocks: 90, rows: 60, images: 4 };
/** Nội dung ghi hai lần cho phần mềm cũ, chữ đã xoá, mã của trường tự động */
const SKIP = new Set(["Fallback", "del", "moveFrom", "instrText", "delText"]);
const num = (s: string | undefined, or: number) => { const n = Number(s); return s === undefined || !Number.isFinite(n) ? or : n; };
const colorOf = (s: string | undefined) => (s && /^[\da-f]{6}$/i.test(s) ? `#${s}` : undefined);

interface Look { size?: number; bold?: boolean; italic?: boolean; serif?: boolean; color?: string; align?: Align; before?: number; after?: number; line?: number; /** Danh sách nào, và ở mức mấy */ list?: string; level?: number }
const known = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;
const runLook = (p: Node | undefined): Look => known({
  size: kid(p, "sz") && num(kid(p, "sz")!.at.val, 22) / 2, bold: kid(p, "b") && flag(kid(p, "b")), italic: kid(p, "i") && flag(kid(p, "i")), color: colorOf(kid(p, "color")?.at.val),
  serif: kid(p, "rFonts")?.at.ascii === undefined ? undefined : /times|serif|roman|georgia|garamond|cambria|\.vntime/i.test(kid(p, "rFonts")!.at.ascii!),
});
const paraLook = (p: Node | undefined): Look => {
  const j = kid(p, "jc")?.at.val, s = kid(p, "spacing")?.at, n = kid(p, "numPr");
  return known({ list: kid(n, "numId")?.at.val, level: kid(n, "ilvl") && num(kid(n, "ilvl")!.at.val, 0), align: j === undefined ? undefined : j === "center" ? "center" : j === "right" || j === "end" ? "right" : "left", before: s?.before === undefined ? undefined : num(s.before, 0) / 20, after: s?.after === undefined ? undefined : num(s.after, 0) / 20,
    line: s?.line === undefined || (s.lineRule && s.lineRule !== "auto") ? undefined : num(s.line, 240) / 240 });
};

export async function readDocx(pack: Package, main: string): Promise<Doc | null> {
  const body = kid((await pack.xml(main)) ?? undefined, "document", "body");
  if (!body) return null;
  const links = await pack.links(main), part = async (type: string) => { const at = [...links.values()].find((l) => l.type === type)?.path; return kid((at && (await pack.xml(at))) || undefined, type); }, styles = await part("styles"), lists = await part("numbering");
  const byId = new Map(kidsOf(styles, "style").map((s) => [s.at.styleId ?? "", s])), usual = kidsOf(styles, "style").find((s) => s.at.type === "paragraph" && s.at.default === "1");
  const defaults: Look = { size: 10, ...runLook(kid(styles, "docDefaults", "rPrDefault", "rPr")), ...paraLook(kid(styles, "docDefaults", "pPrDefault", "pPr")) };
  const styleLook = (s: Node | undefined, depth = 0): Look => (!s || depth > 10 ? {} : { ...styleLook(byId.get(kid(s, "basedOn")?.at.val ?? ""), depth + 1), ...paraLook(kid(s, "pPr")), ...runLook(kid(s, "rPr")) });

  const page = [...deep(body, "sectPr")][0], size = kid(page, "pgSz")?.at, edge = kid(page, "pgMar")?.at, blocks: Block[] = [];
  const doc: Doc = { kind: "docx", w: num(size?.w, 11906) / 20, h: num(size?.h, 16838) / 20, margin: { top: Math.abs(num(edge?.top, 1440)) / 20, left: num(edge?.left ?? edge?.start, 1440) / 20, right: num(edge?.right ?? edge?.end, 1440) / 20 }, blocks };
  let images = 0, ended = false;
  /** Đã đếm tới số mấy ở từng mức của từng danh sách */
  const counts = new Map<string, number>();
  function markOf(list: string, level: number) {
    const kind = kidsOf(lists, "num").find((n) => n.at.numId === list), of = kidsOf(kidsOf(lists, "abstractNum").find((a) => a.at.abstractNumId === kid(kind, "abstractNumId")?.at.val), "lvl").find((l) => num(l.at.ilvl, 0) === level), way = kid(of, "numFmt")?.at.val;
    if (way === "none") return "";
    if (!way || way === "bullet") return "•  ";
    const n = (counts.get(`${list}/${level}`) ?? num(kid(of, "start")?.at.val, 1) - 1) + 1;
    counts.set(`${list}/${level}`, n);
    for (const k of counts.keys()) if (k.startsWith(`${list}/`) && Number(k.split("/")[1]) > level) counts.delete(k); // mức con đếm lại từ đầu
    return `${way.endsWith("Letter") ? String.fromCharCode((way.startsWith("upper") ? 64 : 96) + (((n - 1) % 26) + 1)) : way.endsWith("Roman") ? ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"][n - 1] ?? n : n}.  `;
  }

  async function para(p: Node, out: Block[]) {
    const pr = kid(p, "pPr"), look: Look = { ...defaults, ...styleLook(byId.get(kid(pr, "pStyle")?.at.val ?? "") ?? usual), ...paraLook(pr) }, runs: Run[] = [], pictures: Picture[] = [], align = look.align ?? "left";
    const level = look.level ?? 0, own = kid(pr, "ind")?.at;
    for (const r of deep(p, "r", new Set([...SKIP, "txbxContent"]))) {
      const f = { ...look, ...styleLook(byId.get(kid(r, "rPr", "rStyle")?.at.val ?? "")), ...runLook(kid(r, "rPr")) }, style = { size: f.size!, ...(f.bold && { bold: true }), ...(f.italic && { italic: true }), ...(f.serif && { serif: true }), ...(f.color && { color: f.color }) };
      let text = "";
      for (const x of r.kids) {
        if (x.name === "t") text += x.text;
        if (x.name === "tab") text += "    ";
        if (x.name === "br" && x.at.type !== "page") text += "\n";
        // Word ghi lại chỗ sang trang ở lần mở gần nhất
        if ((x.name === "br" && x.at.type === "page") || (x.name === "lastRenderedPageBreak" && (blocks.length || runs.length || text))) { ended = true; break; }
        for (const d of x.name === "drawing" || x.name === "AlternateContent" ? [x] : []) {
          const blip = [...deep(d, "blip", SKIP)][0]?.at.embed, box = [...deep(d, "extent", SKIP)][0]?.at, to = blip && links.get(blip)?.path;
          if (!to || !box || images >= MOST.images) continue;
          images++;
          const image = await pack.image(to);
          if (image) pictures.push({ kind: "picture", image, w: num(box.cx, 0) / 12700, h: num(box.cy, 0) / 12700, align });
        }
      }
      if (text) runs.push({ text, ...style });
      if (ended) break;
    }
    const mark = look.list && look.list !== "0" && runs.length ? markOf(look.list, level) : "";
    if (mark) runs.unshift({ ...runs[0]!, text: mark });
    out.push({ kind: "para", runs: runs.length ? runs : [{ text: "", size: look.size! }], align, before: look.before ?? 0, after: look.after ?? 0, line: look.line ?? 1, indent: mark ? 18 * (level + 1) : num(own?.left ?? own?.start, 0) / 20 }, ...pictures);
  }
  async function walk(list: Node[], out: Block[]) {
    for (const x of list) {
      if (ended || out.length >= MOST.blocks) return;
      if (x.name === "p") await para(x, out);
      else if (x.name === "tbl") {
        const cols = kidsOf(kid(x, "tblGrid"), "gridCol").map((c) => num(c.at.w, 0) / 20), rows: Table["rows"] = [];
        for (const tr of kidsOf(x, "tr").slice(0, MOST.rows)) {
          const row: Table["rows"][number] = [];
          for (const tc of kidsOf(tr, "tc")) {
            const inner: Block[] = [], pr = kid(tc, "tcPr"), fill = colorOf(kid(pr, "shd")?.at.fill);
            await walk(tc.kids.filter((k) => k.name === "p"), inner);
            row.push({ span: Math.max(1, num(kid(pr, "gridSpan")?.at.val, 1)), ...(fill && { fill }), paras: inner.filter((b) => b.kind === "para") });
          }
          rows.push(row);
          if (ended) break;
        }
        if (rows.length) out.push({ kind: "table", cols: cols.length ? cols : Array<number>(Math.max(...rows.map((r) => r.length))).fill(100), rows });
      } else if (x.name === "sdt" || x.name === "sdtContent") await walk(x.kids, out);
    }
  }
  await walk(body.kids, blocks);
  return doc;
}
