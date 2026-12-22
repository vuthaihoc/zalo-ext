import type { DailyState } from "../app/messages.ts";
import { useSettings, useStored } from "./hooks.ts";

function when(ts: number) {
  const d = new Date(ts), day = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toDateString(); };
  const time = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const name = d.toDateString() === day(0) ? "hôm nay" : d.toDateString() === day(1) ? "ngày mai" : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  return `${time} ${name}`;
}

/** Bật tắt và giờ chạy của backup hàng ngày. */
export function DailyCard({ openSettings }: { openSettings: () => void }) {
  const [settings, save] = useSettings();
  const state = useStored<DailyState>("local", "daily");
  const always = useStored<boolean>("local", "folderAlways");
  if (!settings || state === undefined || always === undefined) return null;
  const { daily } = settings;
  const set = (x: Partial<typeof daily>) => save({ ...settings, daily: { ...daily, ...x } });
  return (
    <section className="daily">
      <div className="line">
        <label className="line"><input type="checkbox" role="switch" className="switch" checked={daily.on} onChange={(e) => set({ on: e.target.checked })} /><strong>Backup hàng ngày</strong></label>
        <input type="time" required aria-label="Giờ chạy" value={daily.time} disabled={!daily.on} onChange={(e) => { if (e.target.value) set({ time: e.target.value }); }} />
      </div>
      {daily.on
        ? <p className="hint">{state?.next && state.next > Date.now() ? `Lần tới: ${when(state.next)}. ` : ""}Lưu hôm nay và đọc lại 7 ngày trước, kèm những ngày máy tắt. Zalo chưa mở thì tự mở ở tab nền rồi đóng lại.</p>
        : <p className="hint">Tự lưu tin mới mỗi ngày, không cần bấm nút. Lỡ giờ thì chạy bù khi bạn mở Chrome.</p>}
      {daily.on && state?.problem && <p className="warn">Lượt gần nhất chưa xong: {state.problem}</p>}
      {daily.on && !always && (
        <div className="note">
          <p>Chrome chưa cho extension tự ghi khi không mở trang nào. Trong lúc đó, tin và ảnh được giữ tạm trong extension.</p>
          <button onClick={openSettings}>Cho phép tự ghi</button>
        </div>
      )}
    </section>
  );
}
