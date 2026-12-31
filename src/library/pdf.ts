/** Trang đầu của PDF, vẽ bằng PDF.js của Mozilla. Thư viện nặng gần 2 MB nên chỉ nạp khi gặp file PDF đầu tiên. */
import type * as PdfJs from "pdfjs-dist";
import type { Reader } from "../core/reader.ts";
import { TALL, WIDE } from "../office/size.ts";

const HOME = "pdf/";
/** File lớn hơn cỡ này thì chỉ đọc những đoạn cần cho trang đầu. all: lớn hơn nữa thì thôi */
const SIZES = { whole: 2 << 20, step: 256 << 10, all: 300 << 20 }, LONG = 15_000;

let loading: Promise<typeof PdfJs> | undefined;
const load = () => (loading ??= (import(chrome.runtime.getURL(`${HOME}pdf.min.mjs`)) as Promise<typeof PdfJs>).then((m) => { m.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL(`${HOME}pdf.worker.min.mjs`); return m; }).catch((e) => { loading = undefined; throw e; }));

/** Mọi file dùng chung một luồng, khỏi nạp lại thư viện. File nào làm nó treo thì bỏ luồng đó, file sau dùng luồng mới */
let worker: PdfJs.PDFWorker | undefined;

/** null khi file có mật khẩu, hỏng, hoặc vẽ quá lâu */
export async function pdfPage(r: Reader): Promise<ArrayBuffer | null> {
  if (r.size > SIZES.all) return null;
  const lib = await load(), lost: { why?: unknown } = {};
  let source: { data: Uint8Array } | { range: PdfJs.PDFDataRangeTransport; length: number };
  if (r.size <= SIZES.whole) source = { data: (await r.read(0, r.size)).slice() }; // PDF.js giữ luôn mảng này
  else {
    const range = new lib.PDFDataRangeTransport(r.size, null);
    range.requestDataRange = (from, to) => { r.read(from, to).then((b) => range.onDataRange(from, b.slice()), (e) => { lost.why = e; void task.destroy(); }); };
    source = { range, length: r.size };
  }
  const mine = (worker ??= new lib.PDFWorker()), task: PdfJs.PDFDocumentLoadingTask = lib.getDocument({
    ...source, worker: mine, rangeChunkSize: SIZES.step, disableAutoFetch: true, disableStream: true, enableXfa: false, useSystemFonts: true, verbosity: 0,
    // Trang của extension không được chạy WebAssembly, nên dùng bản JavaScript kèm sẵn để mở ảnh quét
    useWasm: false, wasmUrl: chrome.runtime.getURL(HOME), useWorkerFetch: false, maxImageSize: 40e6,
  });
  const timer = setTimeout(() => { if (worker === mine) worker = undefined; void task.destroy(); mine.destroy(); }, LONG);
  try {
    const page = await (await task.promise).getPage(1), one = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: WIDE / one.width }), canvas = document.createElement("canvas");
    canvas.width = WIDE; canvas.height = Math.round(Math.min(view.height, WIDE * TALL)); // trang dài thì lấy phần trên
    await page.render({ canvas, viewport: view, annotationMode: 0 }).promise;
    return await new Promise<ArrayBuffer | null>((ok) => canvas.toBlob((b) => ok(b ? b.arrayBuffer() : null), "image/webp", 0.8));
  } catch { if (lost.why) throw lost.why; return null; } finally { clearTimeout(timer); void task.destroy(); }
}
