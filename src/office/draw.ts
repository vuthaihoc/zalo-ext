/** Vẽ phác trang đầu của file Office. Đủ để nhận ra tài liệu nào ở cỡ nhỏ, không phải để đọc hay in. Chạy trong luồng riêng. */
import type { Align, Block, Doc, Para, Run } from "./docx.ts";
import type { Slide } from "./pptx.ts";
import { TALL, WIDE } from "./size.ts";
import type { Sheet } from "./xlsx.ts";

export type Sketch = Doc | Sheet | Slide;
type G = OffscreenCanvasRenderingContext2D;

const fontOf = (r: Run, k: number) => `${r.italic ? "italic " : ""}${r.bold ? "bold " : ""}${Math.max(1, r.size * k)}px ${r.serif ? '"Times New Roman", "Liberation Serif", serif' : 'Arial, "Liberation Sans", sans-serif'}`;
interface Word { text: string; run: Run; w: number }
/** Xếp chữ vào từng dòng */
function wrap(g: G, runs: Run[], width: number, k: number) {
  const lines: { words: Word[]; w: number; size: number }[] = [];
  let line = { words: [] as Word[], w: 0, size: 0 };
  const end = () => { lines.push(line); line = { words: [], w: 0, size: 0 }; };
  for (const run of runs) {
    g.font = fontOf(run, k);
    if (!run.text) line.size = Math.max(line.size, run.size * k);
    for (const [i, part] of run.text.split("\n").entries()) {
      if (i) end();
      for (const text of part.match(/\s*\S+|\s+$/g) ?? []) {
        const w = g.measureText(text).width;
        if (line.words.length && line.w + w > width) end();
        const word = line.words.length ? text : text.trimStart() || text;
        const own = word === text ? w : g.measureText(word).width;
        line.words.push({ text: word, run, w: own }); line.w += own; line.size = Math.max(line.size, run.size * k);
      }
      line.size ||= run.size * k;
    }
  }
  if (line.words.length || !lines.length) end();
  return lines;
}
const shift = (a: Align, free: number) => (a === "center" ? free / 2 : a === "right" ? free : 0);
/** Trả về chỗ kết thúc. bottom: quá đây thì thôi */
function text(g: G, p: { runs: Run[]; align: Align; line?: number }, x: number, y: number, width: number, k: number, bottom: number, ink = "#1c1c1c") {
  for (const l of wrap(g, p.runs, width, k)) {
    const high = l.size * 1.17 * (p.line ?? 1);
    if (y > bottom) break;
    let at = x + shift(p.align, width - l.w);
    for (const w of l.words) { g.font = fontOf(w.run, k); g.fillStyle = w.run.color ?? ink; g.fillText(w.text, at, y + high - l.size * 0.26); at += w.w; }
    y += high;
  }
  return y;
}
const heightOf = (g: G, paras: { runs: Run[]; line?: number }[], width: number, k: number) => paras.reduce((n, p) => n + wrap(g, p.runs, width, k).reduce((m, l) => m + l.size * 1.17 * (p.line ?? 1), 0), 0);

type Paint = (blob: Blob) => Promise<ImageBitmap | null>;
async function blocks(g: G, list: Block[], x: number, y: number, width: number, k: number, bottom: number, paint: Paint) {
  for (const b of list) {
    if (y > bottom) return;
    if (b.kind === "para") { y += b.before * k; y = text(g, b, x + b.indent * k, y, Math.max(10, width - b.indent * k), k, bottom) + b.after * k; }
    else if (b.kind === "picture") {
      const image = await paint(b.image), s = Math.min(1, width / (b.w * k || width)), w = b.w * k * s, h = b.h * k * s;
      if (image) g.drawImage(image, x + shift(b.align, width - w), y, w, h);
      image?.close();
      y += h;
    } else {
      const sum = b.cols.reduce((a, c) => a + c, 0) || 1, fit = Math.min(k, width / sum);
      for (const row of b.rows) {
        if (y > bottom) break;
        let col = 0;
        const cells = row.map((c) => { const from = b.cols.slice(0, col).reduce((a, n) => a + n, 0) * fit, w = b.cols.slice(col, col + c.span).reduce((a, n) => a + n, 0) * fit || (width / row.length); col += c.span; return { c, from, w, inner: Math.max(4, w - 6 * k) }; });
        const high = Math.max(8 * k, ...cells.map(({ c, inner }) => heightOf(g, c.paras, inner, k))) + 2 * k;
        for (const { c, from, w, inner } of cells) {
          if (c.fill) { g.fillStyle = c.fill; g.fillRect(x + from, y, w, high); }
          g.strokeStyle = "#9a9a9a"; g.lineWidth = 0.6; g.strokeRect(x + from, y, w, high);
          let at = y + k;
          for (const p of c.paras as Para[]) at = text(g, p, x + from + 3 * k, at, inner, k, bottom);
        }
        y += high;
      }
    }
  }
}

function sheet(g: G, s: Sheet, w: number, h: number) {
  const k = 0.72, side = 20, top = 15, row = 15, letter = 7 * k;
  g.fillStyle = "#eef1f0"; g.fillRect(0, 0, w, top); g.fillRect(0, 0, side, h);
  const xs = [side]; for (const c of s.cols) xs.push(xs.at(-1)! + c * letter + 4);
  g.textBaseline = "middle";
  const label = (t: string, x: number, y: number) => { g.font = "9px Arial, sans-serif"; g.fillStyle = "#6b7773"; g.fillText(t, x - g.measureText(t).width / 2, y); };
  g.strokeStyle = "#d8dedc"; g.lineWidth = 0.7;
  for (let i = 0; i < s.cols.length && xs[i]! < w; i++) if (s.cols[i]) label(String.fromCharCode(65 + i), (xs[i]! + xs[i + 1]!) / 2, top / 2);
  for (let i = 0; top + i * row < h; i++) label(String(i + 1), side / 2, top + (i + 0.5) * row);
  g.beginPath();
  for (const x of xs) { g.moveTo(x, 0); g.lineTo(x, h); }
  for (let y = top; y < h; y += row) { g.moveTo(0, y); g.lineTo(w, y); }
  g.stroke();
  for (const [r, list] of s.rows.entries()) for (const [i, c] of list.entries()) {
    const y = top + r * row, x = xs[c.col]!, own = xs[Math.min(c.col + c.span, s.cols.length)]! - x;
    if (y > h || x > w) continue;
    // Chữ dài thì tràn sang những ô trống bên phải, như trong Excel
    const next = list.slice(i + 1).find((o) => o.col > c.col), room = c.right || c.center || c.span > 1 ? own : Math.max(own, (next ? xs[next.col]! : w + 200) - x);
    if (c.fill || c.span > 1) { g.fillStyle = c.fill ?? "#fff"; g.fillRect(x + 0.5, y + 0.5, own - 1, row - 1); }
    g.save(); g.beginPath(); g.rect(x, y, room, row); g.clip();
    g.font = `${c.bold ? "bold " : ""}9.4px Arial, "Liberation Sans", sans-serif`; g.fillStyle = c.color ?? "#1c1c1c";
    const wide = g.measureText(c.text).width;
    g.fillText(c.text, c.center ? x + (own - wide) / 2 : c.right ? Math.max(x + 2, x + own - wide - 3) : x + 3, y + row / 2 + 0.5);
    g.restore();
  }
  g.textBaseline = "alphabetic";
}

async function slide(g: G, s: Slide, w: number, h: number, paint: Paint) {
  const k = w / s.w, cover = async (b: Blob, x: number, y: number, dw: number, dh: number) => { const i = await paint(b); if (i) g.drawImage(i, x, y, dw, dh); i?.close(); };
  g.fillStyle = s.back; g.fillRect(0, 0, w, h);
  if (s.image) await cover(s.image, 0, 0, w, h);
  for (const x of s.shapes) {
    if (x.fill) { g.fillStyle = x.fill; g.fillRect(x.x * k, x.y * k, x.w * k, x.h * k); }
    if (x.image) await cover(x.image, x.x * k, x.y * k, x.w * k, x.h * k);
    if (!x.paras.length) continue;
    const pad = 7 * k, inner = Math.max(6, x.w * k - 2 * pad), high = heightOf(g, x.paras, inner, k), free = x.h * k - high;
    let y = x.y * k + (x.anchor === "middle" ? free / 2 : x.anchor === "bottom" ? free - pad / 2 : pad / 2);
    for (const p of x.paras) y = text(g, p, x.x * k + pad, y, inner, k, h);
  }
}

export async function draw(s: Sketch): Promise<OffscreenCanvas> {
  const ratio = s.kind === "xlsx" ? 0.75 : Math.min(TALL, Math.max(0.3, s.h / s.w || 1)), c = new OffscreenCanvas(WIDE, Math.round(WIDE * ratio)), g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  const paint: Paint = (b) => createImageBitmap(b).catch(() => null);
  if (s.kind === "xlsx") sheet(g, s, c.width, c.height);
  else if (s.kind === "pptx") await slide(g, s, c.width, c.height, paint);
  else { const k = WIDE / s.w; await blocks(g, s.blocks, s.margin.left * k, s.margin.top * k, Math.max(40, WIDE - (s.margin.left + s.margin.right) * k), k, c.height, paint); }
  return c;
}
