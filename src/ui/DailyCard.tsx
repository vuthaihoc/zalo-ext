import { openPlace } from "../app/go.ts";
import type { DailyState } from "../app/messages.ts";
import { useSettings, useStored } from "./hooks.ts";

function when(ts: number) {
  const d = new Date(ts), day = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toDateString(); };
  const time = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const name = d.toDateString() === day(0) ? "hôm nay" : d.toDateString() === day(1) ? "ngày mai" : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  return `${time} ${name}`;
}

const EVERY = [30, 60, 120, 180, 360, 720];
const gap = (m: number) => (m < 60 ? `${m} phút` : `${m / 60} giờ`);

/** Bật tắt và lịch chạy của tự động backup. */
export function DailyCard({ title = "Tự động backup" }: { title?: string }) {
  const [settings, save] = useSettings();
  const state = useStored<DailyState>("local", "daily");
  const always = useStored<boolean>("local", "folderAlways");
  if (!settings || state === undefined || always === undefined) return null;
  const { daily } = settings;
  const set = (x: Partial<typeof daily>) => save({ ...settings, daily: { ...daily, ...x } });
  return (
    <section className="daily">
      <label className="line"><input type="checkbox" role="switch" className="switch" checked={daily.on} onChange={(e) => set({ on: e.target.checked })} /><strong>{title}</strong></label>
      {daily.on && (
        <div className="when">
          <select aria-label="Bao lâu chạy một lần" value={daily.every} onChange={(e) => set({ every: Number(e.target.value) })}>
            <option value={0}>Mỗi ngày, lúc</option>
            {EVERY.map((m) => <option key={m} value={m}>{gap(m)} một lần</option>)}
          </select>
          {!daily.every && <input type="time" required aria-label="Giờ chạy" value={daily.time} onChange={(e) => { if (e.target.value) set({ time: e.target.value }); }} />}
        </div>
      )}
      {daily.on
        ? <p className="hint">{state?.next && state.next > Date.now() && <><b>Lần tới: {when(state.next)}.</b> </>}Lưu hôm nay và đọc lại 7 ngày trước, kèm những ngày máy tắt. {daily.every ? "Lượt đầu trong ngày tự mở Zalo ở tab nền nếu cần; các lượt sau chỉ chạy khi Zalo đang mở." : "Zalo chưa mở thì tự mở ở tab nền rồi đóng lại."}</p>
        : <p className="hint">Tự lưu tin mới mỗi ngày hoặc vài giờ một lần, không cần bấm nút. Lỡ giờ thì chạy bù khi bạn mở Chrome.</p>}
      {daily.on && state?.problem && <p className="warn">Lượt gần nhất chưa xong: {state.problem}</p>}
      {daily.on && !always && (
        <div className="note">
          <p>Chrome chưa cho extension tự ghi khi không mở trang nào. Trong lúc đó, tin và ảnh được giữ tạm trong extension.</p>
          <button onClick={() => void openPlace()}>Cho phép tự ghi</button>
        </div>
      )}
    </section>
  );
}
