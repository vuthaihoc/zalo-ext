import type { Reader } from "./reader.ts";
import type { Bytes } from "./types.ts";

export interface Entry { name: string; crc: number; size: number; packed: number; method: number; head: number }
export interface Zip {
  entries: Entry[];
  /** null khi không có, hoặc cách nén lạ. Nội dung dài hơn limit: cut thì lấy phần đầu, không thì ném lỗi. Không tin cỡ ghi trong zip, vì file nén có thể phình ra gấp nghìn lần */
  take(name: string, limit: number, cut?: boolean): Promise<Bytes | null>;
}

async function inflate(b: Bytes, limit: number, cut: boolean): Promise<Bytes> {
  const parts: Bytes[] = [], reader = new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value as Bytes);
      if ((size += value.length) > limit) { void reader.cancel().catch(() => {}); if (cut) break; throw new Error("File trong zip quá lớn"); }
    }
  } catch (e) { if (!cut || !size) throw e; } // chỉ đưa vào phần đầu của dữ liệu nén thì tới cuối phải báo thiếu
  const all = new Uint8Array(await new Blob(parts).arrayBuffer());
  return cut ? all.subarray(0, limit) : all;
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** Chỉ đọc danh sách ở cuối file, rồi đọc đúng những phần được hỏi. null khi không phải zip, hoặc là zip lớn hơn 4 GB. */
export async function openZip(r: Reader): Promise<Zip | null> {
  // Phần cuối zip ghi chỗ của danh sách file; sau nó chỉ có thể là một lời chú dài tối đa 65535, mà hầu như không ai ghi
  let tail: Bytes = new Uint8Array(), end = -1;
  for (const n of [4096, 65_557]) {
    tail = await r.read(Math.max(0, r.size - n), r.size);
    const v = view(tail);
    for (end = tail.length - 22; end >= 0 && v.getUint32(end, true) !== 0x06054b50; end--);
    if (end >= 0 || n >= r.size) break;
  }
  if (end < 0) return null;
  const e = view(tail).getUint32(end + 16, true), length = view(tail).getUint32(end + 12, true);
  if (e + length > r.size || length > 8 << 20) return null;
  const list = await r.read(e, e + length), v = view(list), entries: Entry[] = [];
  for (let at = 0; at + 46 <= list.length && v.getUint32(at, true) === 0x02014b50;) {
    const n = v.getUint16(at + 28, true);
    entries.push({ name: new TextDecoder().decode(list.subarray(at + 46, at + 46 + n)), method: v.getUint16(at + 10, true), crc: v.getUint32(at + 16, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), head: v.getUint32(at + 42, true) });
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return {
    entries,
    async take(name, limit, cut = false) {
      const x = entries.find((f) => f.name === name);
      if (!x || (x.method !== 0 && x.method !== 8)) return null;
      if (!cut && x.size > limit) throw new Error("File trong zip quá lớn");
      const h = await r.read(x.head, x.head + 30);
      if (h.length < 30 || view(h).getUint32(0, true) !== 0x04034b50) return null;
      const from = x.head + 30 + view(h).getUint16(26, true) + view(h).getUint16(28, true);
      // Nén không bao giờ làm dài ra đáng kể, nên chừng này byte nén là đủ cho limit byte gốc
      const data = await r.read(from, from + (cut ? Math.min(x.packed, limit + 1024) : x.packed));
      return x.method === 0 ? data.subarray(0, limit) : inflate(data, limit, cut);
    },
  };
}
