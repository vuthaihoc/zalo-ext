import { useState, type ReactNode } from "react";
import type { Settings } from "../engine/types.ts";
import { openCache } from "../library/cache.ts";
import { openZalo } from "../app/go.ts";
import { DailyCard } from "./DailyCard.tsx";
import { Setup } from "./Setup.tsx";
import { useSettings } from "./hooks.ts";

function Check(p: { label: string; note?: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={p.on} disabled={p.disabled} onChange={(e) => p.set(e.target.checked)} />
      <span>{p.label}{p.note && <small>{p.note}</small>}</span>
    </label>
  );
}

/** Bỏ qua video hay tệp quá lớn */
function Limit(p: { what: string; note?: string; value: number; set: (v: number) => void }) {
  return (
    <label className="over">
      <span>Bỏ qua {p.what} lớn hơn <input type="number" min={1} max={1000} value={p.value} onChange={(e) => { const n = Math.round(e.target.valueAsNumber); if (n >= 1 && n <= 1000) p.set(n); }} /> MB</span>
      {p.note && <small>{p.note}</small>}
    </label>
  );
}

/** Thư viện cất chữ của tin nhắn trong trình duyệt để mở nhanh; ai cần thì xoá được. */
function ClearIndex() {
  const [said, say] = useState("");
  const clear = () => void openCache().then((c) => c.clear()).then(() => say("Đã xoá."), () => say("Chưa xoá được, hãy thử lại."));
  return (
    <section>
      <h2>Dữ liệu trong trình duyệt này</h2>
      <p className="hint">Thư viện giữ một bản mục lục, có cả chữ trong tin nhắn, để mở nhanh. Xoá đi thì lần mở sau đọc lại từ kho; bản backup không bị đụng tới.</p>
      <div className="row"><button onClick={clear}>Xoá mục lục Thư viện</button><span role="status">{said}</span></div>
    </section>
  );
}

export type Part = "content" | "auto" | "zalo" | "photos" | "more";

/** Một phần của trang Cài đặt; tên phần nằm ở đầu trang. */
export function SettingsForm({ part }: { part: Part }) {
  const [s, save] = useSettings();
  if (!s) return null;
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => save({ ...s, [k]: v });
  const parts: Record<Part, ReactNode> = {
    content: (
      <section>
        <Check label="Tin nhắn dạng Markdown" note="Để đọc bằng mắt. Bản JSON luôn được lưu." on={s.markdown} set={set("markdown")} />
        <Limit what="video" value={s.maxMB.video} set={(video) => set("maxMB")({ ...s.maxMB, video })} />
        <Limit what="tệp" note="Tin nhắn vẫn được lưu, chỉ không tải video hay tệp đó về." value={s.maxMB.file} set={(file) => set("maxMB")({ ...s.maxMB, file })} />
        <p className="hint">Bật tắt từng nhóm và từng loại nội dung ở mục Chọn nhóm.</p>
      </section>
    ),
    auto: (
      <section>
        <Setup showZalo={() => void openZalo()} choose={() => { location.hash = "choose"; }} />
        <DailyCard title="Bật tự động backup" />
        <Limit what="video" note={`Chỉ tính khi tự chạy, cho đỡ tốn mạng và dung lượng. Khi bạn tự bấm backup thì giới hạn là ${s.maxMB.video} MB, đặt ở phần Nội dung lưu.`} value={s.daily.videoMB} set={(videoMB) => set("daily")({ ...s.daily, videoMB })} />
        <label className="over">
          <span>Hiện thông báo <select value={String(s.daily.notifyDone)} onChange={(e) => set("daily")({ ...s.daily, notifyDone: e.target.value === "true" })}><option value="false">chỉ khi có lỗi</option><option value="true">khi có lỗi hoặc lưu được tin mới</option></select></span>
          <small>Lỗi chỉ báo một lần mỗi ngày.</small>
        </label>
      </section>
    ),
    zalo: (
      <section>
        <Check label="Hiện ZaloKeep Pro trong Zalo" note="Hai nút ở đầu mỗi cuộc trò chuyện: xem bản backup và backup ngay. Thêm lời mời xem tiếp khi cuộn tới chỗ Zalo hết tin. Không ghi gì vào Zalo." on={s.inZalo} set={set("inZalo")} />
      </section>
    ),
    photos: (
      <section>
        <Check label="Người gửi, giờ gửi, tên cuộc trò chuyện" note="Lưu trong EXIF và XMP để tìm được ảnh về sau. Ai nhận ảnh từ kho này cũng đọc được các thông tin đó." on={s.exif} set={set("exif")} />
        <Check label="Đoạn chat liên quan đến ảnh" on={s.exif && s.exifContext} disabled={!s.exif} set={set("exifContext")} />
      </section>
    ),
    more: (
      <>
        <section>
          <h2>Tìm lỗi</h2>
          <Check label="Ghi nhật ký từng lượt chạy" note="Nằm trong thư mục _logs của kho. Có mã cuộc trò chuyện, số đếm và lỗi; không có tên hay nội dung tin." on={s.log} set={set("log")} />
        </section>
        <ClearIndex />
        <section>
          <h2>Không bao giờ lưu</h2>
          <p>Cuộc trò chuyện bật "Chặn chia sẻ", tin mã hoá đầu cuối và tin tự xoá.</p>
        </section>
      </>
    ),
  };
  return parts[part];
}
