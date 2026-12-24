import type { Message, Sticker, Stickers } from "./types.ts";

export type StickerId = NonNullable<Message["sticker"]>;
/** Mã nhãn chỉ chắc chắn là riêng trong một bộ, nên khoá có cả mã bộ */
export const stickerKey = (s: StickerId) => `${s.catId}_${s.id}`;
export function stickerOf(key: string): StickerId | null {
  const m = /^(-?\d+)_([1-9]\d*)$/.exec(key);
  return m && { catId: Number(m[1]), id: Number(m[2]) };
}
const said = (s: Sticker | undefined) => !!s?.text && /\p{L}/u.test(s.text);
/** Đã biết hết những gì Zalo nói được về nhãn này */
export const isKnown = (s: Sticker | undefined) => said(s) || (s?.text !== undefined && s.pack !== undefined);
/** Tên để gọi một nhãn: chữ Zalo ghi cho nhãn đó. Không có, hoặc chỉ là ký hiệu, thì dùng tên bộ nhãn. */
export const stickerName = (s: Sticker | undefined) => (said(s) ? s!.text! : s?.pack ?? "");
/** Chữ thay cho hình nhãn */
export const stickerLabel = (list: Stickers | null | undefined, key: string | undefined) => {
  const name = key && stickerName(list?.stickers[key]);
  return name ? `[Nhãn dán: ${name}]` : "[Nhãn dán]";
};
