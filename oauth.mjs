/**
 * Client ID loại Chrome Extension, để đăng nhập Google Drive bằng một nút. Google gắn mỗi client với đúng một mã extension, mà bản trên Web Store và bản cài từ dist/ có mã khác nhau, nên cần hai client.
 * Đọc từ file JSON tải ở Google Cloud, để ngay trong thư mục này (git bỏ qua):
 * - client_secret_….json, giữ nguyên tên lúc tải về: cho Web Store, và cho cả dist/ nếu chỉ có một file;
 * - client_secret_dist.json: riêng cho dist/.
 * Trên GitHub Actions thì đặt biến GOOGLE_CLIENT_ID. Không có gì cả thì vẫn build được, chỉ còn cách người dùng tự điền Client ID.
 */
import { readdir, readFile } from "node:fs/promises";

const DIST = "client_secret_dist.json";
export async function clients() {
  if (process.env.GOOGLE_CLIENT_ID) return { store: process.env.GOOGLE_CLIENT_ID, dist: process.env.GOOGLE_CLIENT_ID };
  const found = {};
  for (const f of await readdir(".")) {
    if (!/^client_secret.*\.json$/.test(f)) continue;
    const c = JSON.parse(await readFile(f, "utf8")).installed;
    if (!c?.client_id || c.client_secret) continue; // có secret là loại khác, không phải của extension
    const use = f === DIST ? "dist" : "store";
    if (found[use]) throw new Error(`Có nhiều file OAuth client. Chỉ để lại một file cho Web Store, file cho dist/ thì đổi tên thành ${DIST}.`);
    found[use] = c.client_id;
  }
  return { store: found.store, dist: found.dist ?? found.store };
}
