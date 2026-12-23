import type { Store } from "../storage/store.ts";

const HELD = new WeakMap<Store, Map<string, Blob>>();
/** Tổng số byte nhớ tạm cho mỗi kho, và cỡ lớn nhất của một file được nhớ. */
export const KEEP = { all: 80 << 20, one: 10 << 20 };

/** Đọc ảnh và nhớ tạm, để đi qua lại giữa các tin không phải tải lại từ kho trên mạng. File trên máy đọc đã nhanh, và có thể đổi, nên không nhớ. */
export async function readKept(store: Store, path: string): Promise<Blob | null> {
  const held = HELD.get(store) ?? new Map<string, Blob>();
  HELD.set(store, held);
  const have = held.get(path), b = have ?? (await store.read(path));
  if (!b || b instanceof File || b.size > KEEP.one) return b;
  held.delete(path);
  held.set(path, b);
  let sum = 0;
  for (const x of held.values()) sum += x.size;
  for (const [k, x] of held) { if (sum <= KEEP.all) break; held.delete(k); sum -= x.size; }
  return b;
}
