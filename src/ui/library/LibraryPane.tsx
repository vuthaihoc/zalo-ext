import { useMemo } from "react";
import { openPlace } from "../../app/go.ts";
import { askPlace, askText, Need } from "../Allow.tsx";
import { useHome } from "../hooks.ts";
import { LibraryView } from "./LibraryView.tsx";
import type { Place } from "./Timeline.tsx";

/** Ghi nơi đang xem vào địa chỉ trang. Đi giữa các tin trong cùng một cuộc thì không thêm bước Quay lại. */
export function goHash(base: string, now: Place | null, p: Place | null) {
  const to = `#${[base, ...(p ? [p.conv, p.day, p.id] : [])].filter(Boolean).join("/")}`;
  if (to === (location.hash || "#")) return;
  if (now && p && now.conv === p.conv) location.replace(to); else location.hash = to;
}

/** Mở kho rồi mới vào Thư viện: chưa chọn nơi lưu hoặc chưa được phép đọc thì hỏi trước. */
export function LibraryPane({ first, go, expand }: { first?: Place | null; go?: (p: Place | null) => void; expand?: (p: Place | null) => void }) {
  const [home, reload] = useHome();
  // Nơi lưu được đọc lại mỗi khi có thay đổi; vẫn là kho cũ thì giữ nguyên để Thư viện khỏi mở lại từ đầu
  const id = home && `${home.place.id} ${home.place.copy ?? ""}`, granted = home?.state === "granted";
  const store = useMemo(() => (home && granted ? home.place.whole() : null), [id, granted]);
  if (home === undefined) return null;
  if (!home) return <div className="gate"><p>Chưa chọn nơi lưu backup.</p><button className="main" onClick={() => void openPlace()}>Chọn nơi lưu</button></div>;
  if (!store) return <div className="gate"><Need place={home.place} to="đọc" /><button className="main" onClick={() => void askPlace(home.place).then(reload)}>{askText(home.place)}</button></div>;
  return <LibraryView key={id} store={store} first={first} go={go} expand={expand} />;
}
