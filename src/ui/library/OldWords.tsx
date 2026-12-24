import { useEffect } from "react";
import { send, type WordsState } from "../../app/messages.ts";
import { addDays } from "../../core/day.ts";
import { useStored, useWording } from "../hooks.ts";

const vn = (day: string) => day.split("-").reverse().join("/");

/** Tin cũ nằm ở nơi khác mà máy này chưa có chữ để tìm: nói rõ đang tìm được tới đâu, và nhờ trang chạy ngầm lấy nốt. newest: ngày mới nhất còn thiếu */
export function OldWords({ newest, today }: { newest: string; today: string }) {
  const now = useWording(), last = useStored<WordsState>("local", "words"), next = addDays(newest, 1), month = now?.progress?.month;
  useEffect(() => { void send({ to: "bg", type: "words" }).catch(() => {}); }, []);
  if (now === undefined || last === undefined) return null;
  const known = next > today ? "Chưa tìm được trong tin cũ." : `Mới tìm được trong tin từ ${vn(next)} tới nay.`;
  return (
    <div className="hint words">
      <span role="status">{known} {now ? (now.stopping ? "Đang dừng…" : `Đang lấy chữ của tin cũ hơn${month ? `, tới tháng ${vn(month)}` : ""}…`) : last?.error ? `Chưa lấy được chữ của tin cũ hơn: ${last.error.message}` : "Chưa lấy chữ của tin cũ hơn."}</span>{" "}
      {now ? <button className="link" disabled={now.stopping} onClick={() => void send({ to: "bg", type: "words-stop" }).catch(() => {})}>Dừng</button> : <button className="link" onClick={() => void send({ to: "bg", type: "words", hand: true }).catch(() => {})}>{last?.error ? "Thử lại" : "Lấy tiếp"}</button>}
    </div>
  );
}
