import type { LiveState } from "../app/live.ts";
import { isQuiet, type Settings } from "../engine/types.ts";
import { useSettings, useStored } from "./hooks.ts";
import { liveLine } from "./library/Live.tsx";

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
        ? <p className="hint">Lưu hôm nay và đọc lại 7 ngày trước, kèm những ngày máy tắt. Bạn không cần mở Zalo: lúc đó extension tự chạy Zalo Web ẩn rồi đóng lại.</p>
        : <p className="hint">Tự lưu tin mới mỗi ngày hoặc vài giờ một lần, không cần bấm nút. Lỡ giờ thì chạy bù khi bạn mở Chrome.</p>}
      <While settings={settings} set={(live) => set({ live })} />
    </section>
  );
}

/** Tự lưu tin mới trong lúc Zalo đang mở */
function While({ settings, set }: { settings: Settings; set: (on: boolean) => void }) {
  const on = isQuiet(settings), now = useStored<LiveState>("session", "quiet"), line = on && now && now.at !== "off" ? liveLine(now, now.account?.id ?? "") : null;
  return (
    <>
      <label className="line"><input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => set(e.target.checked)} /><strong>Lưu tin mới khi đang dùng Zalo</strong></label>
      <p className="hint">Zalo Web còn mở thì tin mới tự được lưu: mỗi phút với thư mục trên máy, 5 phút với kho trên mạng. Nhờ vậy kịp giữ nhiều tin trước khi bị thu hồi.</p>
      {line && <p className="hint state"><i className={`dot ${line.tone}`} aria-hidden="true" /> {line.text}</p>}
    </>
  );
}
