import type { Room } from "../core/usage.ts";
import { sizeOf } from "./library/parts.tsx";

const GB = 1024 ** 3;
/** Câu nói về chỗ trống. low: sắp hết, hoặc đã hết */
export function roomText({ limit, used }: Room): { text: string; low: boolean } {
  const free = Math.max(0, limit - used), all = sizeOf(limit);
  if (!free) return { text: `Tài khoản Google đã hết ${all}, không lưu thêm vào đây được. Hãy dọn bớt Gmail, Google Photos hoặc file khác trên Drive.`, low: true };
  return free < GB ? { text: `Tài khoản Google chỉ còn trống ${sizeOf(free)} trên ${all}. Hết chỗ thì không lưu thêm vào đây được, nên dọn bớt Gmail, Google Photos hoặc file khác trên Drive.`, low: true }
    : { text: `Tài khoản Google còn trống ${sizeOf(free)} trên ${all}, dùng chung với Gmail và Google Photos.`, low: false };
}
