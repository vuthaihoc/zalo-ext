/** Luồng riêng để thu nhỏ ảnh. Giải mã một ảnh 5 triệu điểm ảnh mất khoảng 0,1 giây, làm ở trang thì màn hình khựng. */
const SIDE = 256, canvas = new OffscreenCanvas(SIDE, SIDE), g = canvas.getContext("2d")!;
g.imageSmoothingQuality = "medium";

onmessage = async ({ data: [id, b] }: MessageEvent<[number, Blob]>) => {
  let out: ArrayBuffer | null = null;
  try {
    // Ô vuông nên cắt lấy phần giữa, đúng như object-fit: cover. Từ đây tới convertToBlob không được có await, vì các ảnh dùng chung một canvas
    const full = await createImageBitmap(b), s = Math.min(full.width, full.height);
    g.clearRect(0, 0, SIDE, SIDE);
    g.drawImage(full, (full.width - s) / 2, (full.height - s) / 2, s, s, 0, 0, SIDE, SIDE);
    full.close();
    out = await (await canvas.convertToBlob({ type: "image/webp", quality: 0.8 })).arrayBuffer();
  } catch { /* không giải mã được: bên kia dùng ảnh gốc */ }
  (self as unknown as { postMessage(m: unknown, give: Transferable[]): void }).postMessage([id, out], out ? [out] : []);
};
