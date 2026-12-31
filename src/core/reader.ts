import type { Bytes } from "./types.ts";

/** Một file đọc được từng đoạn. Đoạn trả về ngắn hơn khi file hết trước `to` */
export interface Reader { size: number; read(from: number, to: number): Promise<Bytes> }
export const inMemory = (b: Bytes): Reader => ({ size: b.length, read: async (from, to) => b.subarray(from, to) });
