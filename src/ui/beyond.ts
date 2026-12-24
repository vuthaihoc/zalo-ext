import type { Beyond } from "../storage/reach.ts";

export const vn = (day: string) => day.split("-").reverse().join("/");
/** Những gì chỉ bản sao giữ, nói thành lời. Đứng đầu câu. */
export function partOf({ away, cleaned }: Beyond) {
  const old = away && `Tin cũ tới ngày ${vn(away.since)}`, heavy = cleaned && `ảnh, video và tệp gửi trước ngày ${vn(cleaned.before)}`;
  return old && heavy ? `${old}, cùng ${heavy},` : old || (heavy ? heavy[0]!.toUpperCase() + heavy.slice(1) : "");
}
