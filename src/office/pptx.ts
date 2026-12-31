import type { Align, Run } from "./docx.ts";
import type { Package } from "./open.ts";
import { deep, kid, kidsOf, type Node } from "./xml.ts";

// Mọi độ dài tính bằng point
export interface Shape { x: number; y: number; w: number; h: number; fill?: string; image?: Blob; paras: { runs: Run[]; align: Align }[]; anchor: "top" | "middle" | "bottom" }
export interface Slide { kind: "pptx"; w: number; h: number; back: string; image?: Blob; shapes: Shape[] }

const PT = 12700, MOST = 60;
const num = (s: string | undefined, or = 0) => { const n = Number(s); return s === undefined || !Number.isFinite(n) ? or : n; };
interface Part { root: Node | undefined; links: Awaited<ReturnType<Package["links"]>> }
type Move = (x: number, y: number, w: number, h: number) => [number, number, number, number];

export async function readPptx(pack: Package, main: string): Promise<Slide | null> {
  const show = kid((await pack.xml(main)) ?? undefined, "presentation"), links = await pack.links(main), size = kid(show, "sldSz")?.at, w = num(size?.cx, 12192000) / PT, h = num(size?.cy, 6858000) / PT;
  const open = async (path: string | undefined, root: string): Promise<Part> => ({ root: kid((path && (await pack.xml(path))) || undefined, root), links: path ? await pack.links(path) : new Map() });
  const below = (p: Part, type: string) => [...p.links.values()].find((l) => l.type === type)?.path;
  const slide = await open(links.get(kidsOf(kid(show, "sldIdLst"), "sldId")[0]?.at.id ?? "")?.path, "sld");
  if (!slide.root) return null;
  const layout = await open(below(slide, "slideLayout"), "sldLayout"), master = await open(below(layout, "slideMaster"), "sldMaster"), theme = below(master, "theme");
  const palette = new Map((kid((theme && (await pack.xml(theme))) || undefined, "theme", "themeElements", "clrScheme")?.kids ?? []).map((c) => [c.name, c.kids[0]?.at.val && c.kids[0].name === "srgbClr" ? c.kids[0].at.val : c.kids[0]?.at.lastClr ?? "000000"]));
  const swap = kid(master.root, "clrMap")?.at ?? { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };

  const scheme = (name: string) => palette.get(swap[name] ?? name), ink = `#${scheme("tx1") ?? "000000"}`;
  /** Thẻ chứa một màu, ví dụ solidFill. Màu theo chủ đề có thể kèm lời dặn làm sáng hay tối đi */
  function colorOf(n: Node | undefined): string | undefined {
    const c = n?.kids.find((k) => /Clr$/.test(k.name)), hex = c?.name === "srgbClr" ? c.at.val : c?.name === "sysClr" ? c.at.lastClr : c?.name === "schemeClr" ? scheme(c.at.val ?? "") : undefined;
    if (!c || !hex || !/^[\da-f]{6}$/i.test(hex) || num(kid(c, "alpha")?.at.val, 100000) < 20000) return undefined;
    const mul = num(kid(c, "lumMod")?.at.val, 100000) / 1e5, off = num(kid(c, "lumOff")?.at.val) / 1e5;
    return `#${[0, 2, 4].map((i) => Math.round(Math.min(255, parseInt(hex.slice(i, i + 2), 16) * mul + 255 * off)).toString(16).padStart(2, "0")).join("")}`;
  }
  const pictureOf = async (p: Part, fill: Node | undefined) => { const to = p.links.get(kid(fill, "blip")?.at.embed ?? "")?.path; return (to && (await pack.image(to))) || undefined; };
  const holderOf = (sp: Node) => [...deep(sp, "ph")][0]?.at;
  const TITLES = new Set(["title", "ctrTitle"]), kindOf = (t: string | undefined) => (TITLES.has(t ?? "") ? "title" : t ?? "body");
  /** Ô giữ chỗ không ghi vị trí và cỡ chữ của nó, mà lấy theo ô tương ứng ở bố cục rồi ở bản mẫu */
  const parents = (ph: Record<string, string> | undefined) => (ph ? [layout, master].flatMap((p) => [...deep(kid(p.root, "cSld", "spTree"), "sp")].find((s) => { const x = holderOf(s); return !!x && ((ph.idx !== undefined && x.idx === ph.idx) || kindOf(x.type) === kindOf(ph.type)); }) ?? []) : []);

  const shapes: Shape[] = [];
  async function walk(p: Part, list: Node[], move: Move, own: boolean) {
    for (const x of list) {
      if (shapes.length >= MOST) return;
      if (x.name === "grpSp") {
        const f = kid(x, "grpSpPr", "xfrm"), [off, ext, from, inner] = ["off", "ext", "chOff", "chExt"].map((n) => kid(f, n)?.at), sx = num(ext?.cx, 1) / (num(inner?.cx) || num(ext?.cx, 1)), sy = num(ext?.cy, 1) / (num(inner?.cy) || num(ext?.cy, 1));
        await walk(p, x.kids, (a, b, c, d) => move((a - num(from?.x)) * sx + num(off?.x), (b - num(from?.y)) * sy + num(off?.y), c * sx, d * sy), own);
        continue;
      }
      if (x.name === "AlternateContent") { await walk(p, kid(x, "Choice")?.kids ?? [], move, own); continue; }
      if (x.name !== "sp" && x.name !== "pic") continue;
      const ph = holderOf(x);
      if (ph && !own) continue; // ô giữ chỗ của bản mẫu chỉ hiện khi trang có dùng
      if (ph && /^(dt|ftr|sldNum|hdr)$/.test(ph.type ?? "")) continue;
      const up = parents(ph), pr = kid(x, "spPr"), f = [pr, ...up.map((s) => kid(s, "spPr"))].map((s) => kid(s, "xfrm")).find((s) => kid(s, "ext"));
      if (!f) continue;
      const [a, b, c, d] = move(num(kid(f, "off")?.at.x), num(kid(f, "off")?.at.y), num(kid(f, "ext")?.at.cx), num(kid(f, "ext")?.at.cy)), image = await pictureOf(p, x.name === "pic" ? kid(x, "blipFill") : kid(pr, "blipFill"));
      const grad = kid(pr, "gradFill", "gsLst")?.kids[0], fill = colorOf(kid(pr, "solidFill")) ?? colorOf(grad), body = kid(x, "txBody"), title = kindOf(ph?.type) === "title" && !!ph;
      const styles = [body, ...up.map((s) => kid(s, "txBody"))].map((t) => kid(t, "lstStyle", "lvl1pPr")), base = ph ? kid(master.root, "txStyles", title ? "titleStyle" : "bodyStyle", "lvl1pPr") : undefined, from = [...styles, base];
      const pick = <T,>(get: (n: Node | undefined) => T | undefined) => { for (const s of from) { const v = get(s); if (v !== undefined) return v; } return undefined; };
      const usual = { size: pick((s) => kid(s, "defRPr")?.at.sz), bold: pick((s) => kid(s, "defRPr")?.at.b), color: pick((s) => colorOf(kid(s, "defRPr", "solidFill"))), align: pick((s) => s?.at.algn) }, shrink = num(kid(body, "bodyPr", "normAutofit")?.at.fontScale, 100000) / 1e5;
      const paras = kidsOf(body, "p").slice(0, 30).map((q) => {
        const j = kid(q, "pPr")?.at.algn ?? usual.align, runs = q.kids.filter((r) => r.name === "r" || r.name === "br" || r.name === "fld").map((r): Run => {
          const o = kid(r, "rPr");
          return { text: r.name === "br" ? "\n" : kid(r, "t")?.text ?? "", size: (num(o?.at.sz ?? usual.size, 1800) / 100) * shrink, ...(/^(1|true)$/.test(o?.at.b ?? usual.bold ?? "") && { bold: true }), color: colorOf(kid(o, "solidFill")) ?? usual.color ?? ink };
        });
        return { runs: runs.length ? runs : [{ text: "", size: num(kid(q, "endParaRPr")?.at.sz ?? usual.size, 1800) / 100 * shrink }], align: (j === "ctr" ? "center" : j === "r" ? "right" : "left") as Align };
      });
      const where = [body, ...up.map((s) => kid(s, "txBody"))].map((t) => kid(t, "bodyPr")?.at.anchor).find(Boolean), said = paras.some((q) => q.runs.some((r) => r.text.trim()));
      if (image || fill || said) shapes.push({ x: a / PT, y: b / PT, w: c / PT, h: d / PT, ...(fill && !image && { fill }), ...(image && { image }), paras: said ? paras : [], anchor: where === "ctr" ? "middle" : where === "b" ? "bottom" : "top" });
    }
  }
  const still: Move = (...a) => a, tree = (p: Part) => kid(p.root, "cSld", "spTree")?.kids ?? [];
  if (slide.root.at.showMasterSp !== "0") { if (layout.root?.at.showMasterSp !== "0") await walk(master, tree(master), still, false); await walk(layout, tree(layout), still, false); }
  await walk(slide, tree(slide), still, true);
  for (const p of [slide, layout, master]) {
    const bg = kid(p.root, "cSld", "bg"), pr = kid(bg, "bgPr"), back = colorOf(kid(pr, "solidFill")) ?? colorOf(kid(pr, "gradFill", "gsLst")?.kids[0]) ?? colorOf(kid(bg, "bgRef")), image = await pictureOf(p, kid(pr, "blipFill"));
    if (back || image) return { kind: "pptx", w, h, back: back ?? "#ffffff", ...(image && { image }), shapes };
  }
  return { kind: "pptx", w, h, back: "#ffffff", shapes };
}
