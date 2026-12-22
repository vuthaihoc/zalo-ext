import { useState } from "react";
import type { Settings } from "../engine/types.ts";
import { openCache } from "../library/cache.ts";
import { useSettings } from "./hooks.ts";

function Check(p: { label: string; note?: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={p.on} disabled={p.disabled} onChange={(e) => p.set(e.target.checked)} />
      <span>{p.label}{p.note && <small>{p.note}</small>}</span>
    </label>
  );
}

function Limit(p: { label: string; value: number; set: (v: number) => void }) {
  return (
    <label className="limit">{p.label}
      <span>tối đa <input type="number" min={1} max={1000} value={p.value} onChange={(e) => { const n = Math.round(e.target.valueAsNumber); if (n >= 1 && n <= 1000) p.set(n); }} /> MB</span>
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

export function SettingsForm() {
  const [s, save] = useSettings();
  if (!s) return null;
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => save({ ...s, [k]: v });
  return (
    <>
      <section>
        <h2>Nội dung lưu</h2>
        <Check label="Tin nhắn dạng Markdown" note="Để đọc bằng mắt. Bản JSON luôn được lưu." on={s.markdown} set={set("markdown")} />
        <Limit label="Mỗi video" value={s.maxMB.video} set={(video) => set("maxMB")({ ...s.maxMB, video })} />
        <Limit label="Mỗi tệp" value={s.maxMB.file} set={(file) => set("maxMB")({ ...s.maxMB, file })} />
        <p className="hint">Bật tắt từng nhóm và từng loại nội dung ở mục Chọn nhóm của bảng bên cạnh.</p>
      </section>
      <section>
        <h2>Backup hàng ngày</h2>
        <Limit label="Mỗi video" value={s.daily.videoMB} set={(videoMB) => set("daily")({ ...s.daily, videoMB })} />
        <Check label="Báo cả khi chạy xong" note="Khi lỗi thì luôn báo, mỗi ngày một lần." on={s.daily.notifyDone} set={(notifyDone) => set("daily")({ ...s.daily, notifyDone })} />
        <p className="hint">Bật tắt và chọn giờ ở mục Backup của bảng bên cạnh. Video lớn hơn mức này bị bỏ qua khi tự chạy; bấm Backup hôm nay để lấy.</p>
      </section>
      <section>
        <h2>Trong Zalo</h2>
        <Check label="Xem tiếp tin cũ ngay trong Zalo" note="Cuộn tới chỗ Zalo hết tin thì hiện tiếp tin từ bản backup. Chỉ để xem, không ghi gì vào Zalo." on={s.inZalo} set={set("inZalo")} />
      </section>
      <section>
        <h2>Thông tin gắn vào ảnh</h2>
        <Check label="Người gửi, giờ gửi, tên cuộc trò chuyện" note="Lưu trong EXIF và XMP để tìm được ảnh về sau. Ai nhận ảnh từ kho này cũng đọc được các thông tin đó." on={s.exif} set={set("exif")} />
        <Check label="Đoạn chat liên quan đến ảnh" on={s.exif && s.exifContext} disabled={!s.exif} set={set("exifContext")} />
      </section>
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
  );
}
