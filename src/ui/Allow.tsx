import { openPlace } from "../app/go.ts";
import type { Place } from "../storage/place.ts";

/** Nơi lưu đang thiếu quyền: nói rõ cần gì. to: cần để làm gì, ví dụ "đọc". */
export const Need = ({ place, to }: { place: Place; to: string }) => <p>{__DRIVE__ && place.kind === "drive" ? place.need : <>Chrome cần bạn cho phép {to} <strong>{place.label}</strong>.</>}</p>;
export const askText = (place: Place) => (__DRIVE__ && place.kind === "drive" ? "Đăng nhập Google" : "Cho phép");
/** Đăng nhập Google không xong thì mở Nơi lưu, vì ở đó mới nói được vì sao. */
export async function askPlace(place: Place): Promise<PermissionState> {
  const s = await place.allow();
  if (__DRIVE__ && s !== "granted" && place.kind === "drive") void openPlace();
  return s;
}
