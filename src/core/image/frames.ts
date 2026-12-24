import type { Bytes } from "../types.ts";

const LIMIT = 2 * 1024 * 1024;

async function inflate(b: Bytes): Promise<Bytes> {
  const parts: Bytes[] = [];
  let size = 0;
  const reader = new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > LIMIT) { void reader.cancel().catch(() => {}); throw new Error("Khung hình quá lớn"); }
    parts.push(value as Bytes);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/**
 * Nhãn động đời mới là một file zip chứa từng khung PNG. Lấy ra khung nặng nhất: khung đầu thường mới hiện một phần hình, khung nhiều nét nhất thì đủ cả hình lẫn chữ.
 * Trả về null khi không phải zip, hoặc trong đó không có ảnh PNG nào.
 */
export async function fullestFrame(b: Bytes): Promise<Bytes | null> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // Phần cuối zip ghi chỗ của danh sách file; sau nó chỉ có thể là một lời chú dài tối đa 65535
  let end = b.length - 22;
  for (const stop = Math.max(0, end - 65_535); end >= stop && v.getUint32(end, true) !== 0x06054b50; end--);
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) return null;
  let at = v.getUint32(end + 16, true), best: { size: number; packed: number; method: number; head: number } | null = null;
  for (let n = v.getUint16(end + 10, true); n > 0 && at + 46 <= b.length && v.getUint32(at, true) === 0x02014b50; n--) {
    const nameLength = v.getUint16(at + 28, true), name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameLength));
    const x = { method: v.getUint16(at + 10, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), head: v.getUint32(at + 42, true) };
    if (/\.png$/i.test(name) && x.size <= LIMIT && (!best || x.size > best.size)) best = x;
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  if (!best || best.head + 30 > b.length || v.getUint32(best.head, true) !== 0x04034b50) return null;
  const from = best.head + 30 + v.getUint16(best.head + 26, true) + v.getUint16(best.head + 28, true), data = b.subarray(from, from + best.packed) as Bytes;
  return best.method === 0 ? data : best.method === 8 ? inflate(data) : null;
}
