/** Luồng riêng để làm ảnh thu nhỏ. Giải mã một ảnh 5 triệu điểm ảnh mất khoảng 0,1 giây, làm ở trang thì màn hình khựng. */
import type { Still } from "../../core/film.ts";
import type { Job } from "../../library/press.ts";
import { draw } from "../../office/draw.ts";
import { TALL, WIDE } from "../../office/size.ts";

const SIDE = 256, square = new OffscreenCanvas(SIDE, SIDE), g = square.getContext("2d")!;
g.imageSmoothingQuality = "medium";
/** Video không trả lời trong chừng này thì thôi */
const LONG = 8000;

/** Đầu hàm này tới convertToBlob không được có await, vì các ảnh dùng chung một canvas */
function crop(full: ImageBitmap) {
  const s = Math.min(full.width, full.height);
  g.clearRect(0, 0, SIDE, SIDE);
  // Ô vuông nên cắt lấy phần giữa, đúng như object-fit: cover
  g.drawImage(full, (full.width - s) / 2, (full.height - s) / 2, s, s, 0, 0, SIDE, SIDE);
  full.close();
  return square;
}
/** Thu nhỏ cả tấm, xoay cho đứng. top: tấm quá dài thì chỉ lấy phần trên */
function shrink(x: CanvasImageSource, w: number, h: number, turn: Still["turn"], limit: (w: number, h: number) => number, top = Infinity) {
  const lying = turn % 180 !== 0, [w2, h2] = lying ? [h, w] : [w, h], k = Math.min(1, limit(w2, h2)), c = new OffscreenCanvas(Math.max(1, Math.round(w2 * k)), Math.max(1, Math.round(Math.min(h2 * k, top)))), d = c.getContext("2d")!;
  d.imageSmoothingQuality = "medium";
  d.translate((w2 * k) / 2, (h2 * k) / 2);
  d.rotate((turn * Math.PI) / 180);
  d.drawImage(x, (-w * k) / 2, (-h * k) / 2, w * k, h * k);
  return c;
}
async function film(s: Still) {
  const config: VideoDecoderConfig = { codec: s.codec, codedWidth: s.width, codedHeight: s.height, optimizeForLatency: true, ...(s.description && { description: s.description }) };
  if (!(await VideoDecoder.isConfigSupported(config)).supported) return null;
  let decoder!: VideoDecoder, timer!: ReturnType<typeof setTimeout>;
  try {
    const frame = await new Promise<VideoFrame>((ok, no) => {
      let got = false;
      timer = setTimeout(() => no(new Error("Giải mã quá lâu")), LONG);
      decoder = new VideoDecoder({ output: (f) => { if (got) f.close(); else { got = true; ok(f); } }, error: no });
      decoder.configure(config);
      decoder.decode(new EncodedVideoChunk({ type: "key", timestamp: 0, data: s.data }));
      decoder.flush().then(() => no(new Error("Không ra hình")), no);
    });
    try { return shrink(frame, frame.displayWidth, frame.displayHeight, s.turn, (w, h) => WIDE / Math.max(w, h)); } finally { frame.close(); }
  } finally { clearTimeout(timer); if (decoder.state !== "closed") decoder.close(); }
}
async function page(b: Blob) { const x = await createImageBitmap(b); try { return shrink(x, x.width, x.height, 0, (w) => WIDE / w, WIDE * TALL); } finally { x.close(); } }

onmessage = async ({ data: [id, job] }: MessageEvent<[number, Job]>) => {
  let out: ArrayBuffer | null = null;
  try {
    const c = "square" in job ? crop(await createImageBitmap(job.square)) : "page" in job ? await page(job.page) : "still" in job ? await film(job.still) : await draw(job.sketch);
    out = c && (await (await c.convertToBlob({ type: "image/webp", quality: 0.8 })).arrayBuffer());
  } catch { /* không giải mã được: bên kia tự lo */ }
  (self as unknown as { postMessage(m: unknown, give: Transferable[]): void }).postMessage([id, out], out ? [out] : []);
};
