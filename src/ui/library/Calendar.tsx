import { useState } from "react";
import { dayState } from "../../library/library.ts";
import type { Shelf } from "../../library/shelf.ts";
import { number } from "../hooks.ts";
import { vn } from "./parts.tsx";

const pad = (n: number) => String(n).padStart(2, "0");
const SAY = { quiet: "không có tin", missing: "chưa backup" };

/** Lịch tháng: ngày có tin thì đậm, ngày chưa backup thì gạch chéo để khỏi nhầm với ngày không ai nhắn. */
export function Calendar({ conv, at, pick }: { conv: Shelf; at: string; pick: (day: string) => void }) {
  const [month, setMonth] = useState(at.slice(0, 7));
  const days = [...conv.days.keys()], first = (days[0] ?? at).slice(0, 7), last = (days.at(-1) ?? at).slice(0, 7);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const move = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n)); setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`); };
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const years = Array.from({ length: Number(last.slice(0, 4)) - Number(first.slice(0, 4)) + 1 }, (_, i) => Number(first.slice(0, 4)) + i);
  return (
    <div className="calendar">
      <div className="line">
        <button className="icon" aria-label="Tháng trước" disabled={month <= first} onClick={() => move(-1)}>‹</button>
        <span className="months">
          <select aria-label="Tháng" value={m} onChange={(e) => setMonth(`${y}-${pad(Number(e.target.value))}`)}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select>
          <select aria-label="Năm" value={y} onChange={(e) => setMonth(`${e.target.value}-${pad(m)}`)}>{years.map((n) => <option key={n}>{n}</option>)}</select>
        </span>
        <button className="icon" aria-label="Tháng sau" disabled={month >= last} onClick={() => move(1)}>›</button>
      </div>
      <div className="grid">
        {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => <small key={d}>{d}</small>)}
        {Array.from({ length: lead }, (_, i) => <span key={i} />)}
        {Array.from({ length: count }, (_, i) => {
          const day = `${month}-${pad(i + 1)}`, state = dayState(conv, day), n = conv.days.get(day)?.length ?? 0;
          // Có tin nhưng chưa quét trọn ngày, ví dụ chỉ bấm "Backup hôm nay" lúc sáng
          const part = state === "messages" && !conv.info.coverage.some((r) => r.from <= day && day <= r.to);
          return <button key={day} className={day > today || (day === today && state === "missing") ? "later" : part ? "messages part" : state} disabled={state !== "messages"} aria-current={day === at ? "date" : undefined} title={day > today ? undefined : `${vn(day)}: ${state === "messages" ? `${number(n)} tin${part ? ", có thể chưa đủ" : ""}` : day === today ? "chưa có tin nào được lưu" : SAY[state]}`} onClick={() => pick(day)}>{i + 1}</button>;
        })}
      </div>
      <p className="hint"><i className="key missing" /> chưa backup <i className="key part" /> có thể chưa đủ</p>
    </div>
  );
}
