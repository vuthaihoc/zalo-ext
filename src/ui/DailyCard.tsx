import { useSettings } from "./hooks.ts";

const EVERY = [30, 60, 120, 180, 360, 720];
const gap = (m: number) => (m < 60 ? `${m} phút` : `${m / 60} giờ`);

/** Bật tắt và lịch chạy của tự động backup. Còn thiếu gì thì Setup nói. */
export function DailyCard({ title = "Tự động backup" }: { title?: string }) {
  const [settings, save] = useSettings();
  if (!settings) return null;
  const { daily } = settings;
  const set = (x: Partial<typeof daily>) => save({ ...settings, daily: { ...daily, ...x } });
  return (
    <section className="daily">
      <label className="line"><input type="checkbox" role="switch" className="switch" checked={daily.on} onChange={(e) => set({ on: e.target.checked, skip: !e.target.checked })} /><strong>{title}</strong></label>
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
        ? <p className="hint">Lưu hôm nay và đọc lại 7 ngày trước, kèm những ngày máy tắt. {daily.every ? "Lượt đầu trong ngày tự mở Zalo ở tab nền nếu cần; các lượt sau cần Zalo đang mở, lỡ lượt thì chạy bù khi bạn mở Zalo." : "Zalo chưa mở thì tự mở ở tab nền rồi đóng lại."}</p>
        : <p className="hint">Tự lưu tin mới mỗi ngày hoặc vài giờ một lần, không cần bấm nút. Lỡ giờ thì chạy bù khi bạn mở Chrome.</p>}
    </section>
  );
}
