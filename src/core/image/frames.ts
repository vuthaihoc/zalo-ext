import { inMemory } from "../reader.ts";
import type { Bytes } from "../types.ts";
import { openZip } from "../zip.ts";

const LIMIT = 2 * 1024 * 1024;

/**
 * Nhãn động đời mới là một file zip chứa từng khung PNG. Lấy ra khung nặng nhất: khung đầu thường mới hiện một phần hình, khung nhiều nét nhất thì đủ cả hình lẫn chữ.
 * Trả về null khi không phải zip, hoặc trong đó không có ảnh PNG nào.
 */
export async function fullestFrame(b: Bytes): Promise<Bytes | null> {
  const zip = await openZip(inMemory(b)), png = zip?.entries.filter((e) => /\.png$/i.test(e.name) && e.size <= LIMIT).reduce<{ name: string; size: number } | null>((a, e) => (a && a.size >= e.size ? a : e), null);
  return zip && png ? zip.take(png.name, LIMIT) : null;
}
