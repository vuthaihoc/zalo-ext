import type { Reader } from "../core/reader.ts";
import type { Bytes } from "../core/types.ts";
import { partOf, type Store } from "../storage/store.ts";

/** Lần đầu đọc chừng này: đủ trọn những file nhỏ, đỡ phải hỏi nhiều lần. Các lần sau đọc ít nhất chừng kia, vì hay cần tiếp phần ngay sau */
const FIRST = 256 << 10, LEAST = 32 << 10;

/** Đọc một file trong kho theo từng đoạn, nhớ những đoạn đã đọc. null khi kho không có file này. */
export async function openSource(store: Store, path: string, stop?: AbortSignal): Promise<Reader | null> {
  const bytes = async (from: number, to: number) => { stop?.throwIfAborted(); const p = await partOf(store, path, from, to); return p && { from, data: new Uint8Array(await p.data.arrayBuffer()) as Bytes, size: p.size }; };
  const first = await bytes(0, FIRST);
  if (!first) return null;
  const had = [first], { size } = first;
  return {
    size,
    async read(from, to) {
      const end = Math.min(to, size), start = Math.min(from, end);
      if (start === end) return new Uint8Array();
      // Đã có sẵn phần đầu của đoạn này thì chỉ đọc nốt phần còn thiếu
      const x = had.find((h) => h.from <= start && h.from + h.data.length > start), have = x ? x.data.subarray(start - x.from, end - x.from) as Bytes : new Uint8Array(), at = start + have.length;
      if (at === end) return have;
      const got = await bytes(at, Math.min(size, Math.max(end, at + LEAST)));
      if (!got || got.size !== size || got.data.length < end - at) throw new Error("File vừa đổi trong lúc đọc");
      had.push(got);
      if (!have.length) return got.data.subarray(0, end - at) as Bytes;
      const whole = new Uint8Array(end - start);
      whole.set(have); whole.set(got.data.subarray(0, end - at), have.length);
      return whole;
    },
  };
}
