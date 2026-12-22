import { useState } from "react";
import type { AllState } from "../app/messages.ts";
import type { Reach } from "../engine/types.ts";
import { number, useStored } from "./hooks.ts";

const SPANS = { all: ["Xa nhất có thể", 0], year: ["1 năm gần đây", 365], half: ["6 tháng gần đây", 183], quarter: ["3 tháng gần đây", 92] } as const;
const SCOPES = { all: "Nhóm và cá nhân", group: "Chỉ nhóm", user: "Chỉ cá nhân" };
type Span = keyof typeof SPANS;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return new Intl.DateTimeFormat("sv-SE").format(d); };

/** Backup tất cả: nói rõ sẽ lấy được gì và mất bao lâu trước khi chạy. */
export function AllCard({ start }: { start: (reach: Reach) => void }) {
  const last = useStored<AllState>("local", "all");
  const [open, setOpen] = useState(false);
  const [span, setSpan] = useState<Span>("all");
  const [scope, setScope] = useState<Reach["scope"]>("all");
  if (last === undefined) return null;
  const unfinished = !!last && !last.complete;
  return (
    <section className="daily">
      <strong>Backup tất cả tin cũ</strong>
      {unfinished
        ? <p className="hint">Lần trước dừng giữa chừng{last.total > 0 && `, đã xong ${number(last.done)}/${number(last.total)} cuộc trò chuyện`}. Chạy tiếp sẽ bỏ qua nhanh những cuộc đã xong.</p>
        : <p className="hint">{last ? `Lần gần nhất xong ngày ${new Date(last.startedAt).toLocaleDateString("vi-VN")}. ` : ""}Lùi dần về tin cũ nhất mà Zalo còn giữ, cho các cuộc đang bật trong Chọn nhóm.</p>}
      {!open && (
        <div className="row">
          {unfinished && <button className="main" onClick={() => start(last.reach)}>Chạy tiếp</button>}
          <button onClick={() => setOpen(true)}>{unfinished ? "Chạy lại từ đầu…" : "Chuẩn bị…"}</button>
        </div>
      )}
      {open && (
        <>
          <label className="limit">Lấy tin từ <select value={span} onChange={(e) => setSpan(e.target.value as Span)}>{Object.entries(SPANS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <label className="limit">Cuộc trò chuyện <select value={scope} onChange={(e) => setScope(e.target.value as Reach["scope"])}>{Object.entries(SCOPES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <ul className="points">
            <li><b>Nhóm:</b> Zalo còn giữ tin cũ trên máy chủ. Extension tải dần từng ít một để tài khoản không bị hạn chế, nên nhóm lớn mất nhiều phút, cả tài khoản có thể mất vài giờ.</li>
            <li><b>Cá nhân:</b> chỉ lưu được tin có trên máy này. Muốn có tin cũ hơn, hãy đồng bộ tin nhắn từ điện thoại trong Zalo Web trước.</li>
            <li>Không mở từng cuộc trò chuyện, nên không ai thấy "Đã xem".</li>
          </ul>
          <div className="row">
            <button className="main" onClick={() => start({ since: SPANS[span][1] ? daysAgo(SPANS[span][1]) : null, scope })}>Bắt đầu</button>
            <button onClick={() => setOpen(false)}>Để sau</button>
          </div>
        </>
      )}
    </section>
  );
}
