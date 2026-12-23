import type { Job, LastRun } from "../app/messages.ts";
import { number } from "./hooks.ts";

/** Lượt backup riêng một cuộc đang làm tới đâu */
export const doing = ({ stopping, progress: p }: Job) => stopping ? "Đang dừng…" : p?.back ? `Đang tải tin cũ, đã tới ${p.back.day.split("-").reverse().join("/")}…`
  : p?.messages || p?.images ? `Đang backup: ${number(p.messages)} tin, ${number(p.images)} ảnh mới…` : "Đang backup…";

/** Kết quả của lượt backup riêng vừa bấm, hiện ngay dưới dòng đó. */
export function Outcome({ run }: { run: LastRun }) {
  if (!("totals" in run) || run.outcome === "failed") return <p className="problem bad" role="alert">{run.outcome === "failed" ? run.error?.message : "Backup không hoàn tất."}</p>;
  const t = run.totals, bad = run.errors[0]?.message ?? (run.incomplete.length ? "Zalo chưa tải tin mới nhất về máy này. Mở cuộc này trên Zalo rồi backup lại." : null);
  if (run.outcome === "stopped") return <p className="problem">Đã dừng giữa chừng.</p>;
  if (run.skipped.off) return <p className="problem">Cuộc này đang tắt hết loại nội dung nên không có gì để lưu.</p>;
  const news = [[t.newMessages, "tin mới"], [t.images, "ảnh mới"], [t.files, "tệp mới"]].filter(([n]) => n).map(([n, w]) => `${number(n as number)} ${w}`).join(", ");
  return (
    <p className={`problem ${bad ? "" : "good"}`} role="status">
      {!t.conversations && !bad ? "Không có tin nào trong thời gian này." : news ? `Đã lưu ${news}.` : "Đã lưu đủ từ trước, không có gì mới."}
      {run.mediaFailed.length > 0 && ` ${number(run.mediaFailed.length)} ảnh hoặc tệp chưa tải được.`}
      {bad && <span className="warn"> {bad}</span>}
    </p>
  );
}
