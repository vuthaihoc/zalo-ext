import { useMemo } from "react";
import { openPlace } from "../../app/go.ts";
import { useHome } from "../hooks.ts";
import { LibraryView } from "./LibraryView.tsx";
import type { Place } from "./Timeline.tsx";

/** Mở kho rồi mới vào Thư viện: chưa chọn nơi lưu hoặc chưa được phép đọc thì hỏi trước. */
export function LibraryPane({ first, expand }: { first?: Place | null; expand?: (p: Place | null) => void }) {
  const [home, reload] = useHome();
  // Nơi lưu được đọc lại mỗi khi có thay đổi; vẫn là kho cũ thì giữ nguyên để Thư viện khỏi mở lại từ đầu
  const id = home?.place.id, granted = home?.state === "granted";
  const store = useMemo(() => (home && granted ? home.place.open() : null), [id, granted]);
  if (home === undefined) return null;
  if (!home) return <div className="gate"><p>Chưa chọn nơi lưu backup.</p><button className="main" onClick={() => void openPlace()}>Chọn nơi lưu</button></div>;
  if (!store) return <div className="gate"><p>Chrome cần bạn cho phép đọc <strong>{home.place.label}</strong>.</p><button className="main" onClick={() => void home.place.allow().then(reload)}>Cho phép</button></div>;
  return <LibraryView key={id} store={store} first={first} expand={expand} />;
}
