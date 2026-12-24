/**
 * Làm mọi việc trong danh sách, nhiều nhất `size` việc cùng lúc. Kết quả theo thứ tự của danh sách.
 * Có việc ném lỗi thì không nhận việc mới, và đợi những việc đang dở xong hết rồi mới ném lỗi đó ra: nơi gọi thường làm lại ngay, lúc đó không được còn ai đang ghi dở cùng file.
 */
export async function lanes<T, R>(size: number, list: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0, failed: { e: unknown } | undefined;
  const lane = async () => {
    while (!failed && next < list.length) {
      const i = next++;
      try { out[i] = await fn(list[i]!); } catch (e) { failed ??= { e }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, lane));
  if (failed) throw failed.e;
  return out;
}

export type Slots = <T>(fn: () => Promise<T>) => Promise<T>;
/** Nhiều nơi cùng gọi nhưng nhiều nhất `size` việc chạy cùng lúc; việc nào tới trước làm trước. */
export function slots(size: number): Slots {
  const queue: (() => void)[] = [];
  let free = size;
  return async (fn) => {
    if (free) free--; else await new Promise<void>((go) => queue.push(go));
    try { return await fn(); } finally { const go = queue.shift(); if (go) go(); else free++; }
  };
}
