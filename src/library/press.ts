/** Làm ra ảnh thu nhỏ từ file gốc. Việc nặng làm ở luồng riêng, xem thumb.ts. */
import type { Still } from "../core/film.ts";
import { stillOf } from "../core/film.ts";
import { openOffice } from "../office/open.ts";
import { readDocx } from "../office/docx.ts";
import { readPptx } from "../office/pptx.ts";
import { readXlsx } from "../office/xlsx.ts";
import type { Sketch } from "../office/draw.ts";
import type { Reader } from "../core/reader.ts";
import type { Preview } from "./kinds.ts";
import { pdfPage } from "./pdf.ts";

/** square: cắt vuông lấy phần giữa, cho lưới ảnh. page: thu nhỏ cả tấm */
export type Job = { square: Blob } | { page: Blob } | { still: Still } | { sketch: Sketch };
let worker: Worker | null = null, seq = 0;
const waiting = new Map<number, (d: ArrayBuffer | null) => void>();
export function press(job: Job): Promise<ArrayBuffer | null> {
  if (!worker) {
    worker = new Worker(chrome.runtime.getURL("thumb.js"));
    worker.onmessage = ({ data: [id, d] }: MessageEvent<[number, ArrayBuffer | null]>) => { waiting.get(id)?.(d); waiting.delete(id); };
    worker.onerror = () => { worker = null; for (const done of waiting.values()) done(null); waiting.clear(); };
  }
  return new Promise((ok) => { const id = ++seq; waiting.set(id, ok); worker!.postMessage([id, job]); });
}

const isBlank = (s: Sketch) => (s.kind === "docx" ? !s.blocks.some((b) => b.kind !== "para" || b.runs.some((r) => r.text.trim())) : s.kind === "xlsx" ? !s.rows.length : !s.shapes.length && !s.image);
const READ = { docx: readDocx, xlsx: readXlsx, pptx: readPptx };
/** Ảnh bìa của video, PDF và file Office. null khi không làm được */
export async function coverOf(kind: Exclude<Preview, "image">, r: Reader): Promise<ArrayBuffer | null> {
  if (kind === "pdf") return pdfPage(r);
  if (kind === "picture") return press({ page: new Blob([await r.read(0, r.size)]) });
  if (kind === "video") { const still = await stillOf(r); return still && press({ still }); }
  const doc = await openOffice(r);
  if (!doc) return null;
  // Trang trình chiếu nhiều hình vẽ, tự vẽ lại không giống bằng ảnh PowerPoint cất sẵn. Word và Excel thì ít khi cất, mà có thì hay là bản cũ
  const ready = () => (doc.cover ? press({ page: doc.cover }) : null), early = kind === "pptx" && (await ready());
  if (early) return early;
  const sketch = await READ[kind](doc.pack, doc.main);
  return (sketch && !isBlank(sketch) && (await press({ sketch }))) || ready();
}
