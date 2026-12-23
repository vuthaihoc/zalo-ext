/** Loại file theo phần đuôi, để nơi lưu trên mạng mở xem được ngay. */
const TYPES: Record<string, string> = {
  json: "application/json; charset=utf-8", jsonl: "application/x-ndjson; charset=utf-8", md: "text/markdown; charset=utf-8", jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  jxl: "image/jxl", avif: "image/avif", heic: "image/heic", mp4: "video/mp4", m4a: "audio/mp4", aac: "audio/aac", mp3: "audio/mpeg", amr: "audio/amr", ogg: "audio/ogg", pdf: "application/pdf",
};
export const typeOf = (path: string) => TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";
