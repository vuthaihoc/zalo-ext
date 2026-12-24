/** Việc giữa các nơi lưu: đang làm tới đâu, và lần gần nhất ra sao. */
import { send, type Job, type MoveState } from "../app/messages.ts";
import { savePlan, type Around } from "../storage/place.ts";
import { number, useStored } from "./hooks.ts";
import { begin, reach } from "./roles.ts";
import { useTask } from "./Seal.tsx";

export const size = (n: number) => (n < 1000 * 1048576 ? `${number(Math.ceil(n / 1048576))} MB` : `${(n / 1024 ** 3).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} GB`);

/** Hiện ở mục Nơi lưu và mục Backup */
export function Moving({ job }: { job: Job }) {
  const move = useStored<MoveState>("local", "move"), p = job.move, chats = job.stage === "leave", changing = !!move && move.do !== "send";
  return (
    <section className="running" aria-busy="true">
      <h2>{job.stopping ? "Đang dừng…" : !p?.totalFiles ? "Đang xem các nơi lưu…" : p.checking ? "Đang kiểm tra lại…" : chats ? "Đang ghi lại nơi cũ có những gì" : job.stage === "sync" ? "Đang chép nốt phần mới sang bản sao" : `Đang chép sang ${move?.to ?? "nơi khác"}`}</h2>
      <progress {...(chats ? { max: p?.totalFiles || 1, value: p?.totalFiles ? p.files : undefined } : { max: p?.totalBytes || 1, value: p?.totalBytes ? p.bytes : undefined })} aria-label="Tiến độ chép" />
      <p className="hint">{!p?.totalFiles ? "\u00a0" : chats ? `${number(p.files)}/${number(p.totalFiles)} cuộc trò chuyện` : `${number(p.files)}/${number(p.totalFiles)} file, ${size(p.bytes)}/${size(p.totalBytes)}`}</p>
      <button disabled={job.stopping} onClick={() => void send({ to: "bg", type: "stop" })}>Dừng</button>
      <p className="hint">{changing && "Chép đủ rồi mới đổi vai trò. "}Giữ trang này mở cho tới khi xong. Trong lúc chép, backup tự động tạm đợi. Dừng rồi thì lần sau làm tiếp từ chỗ dở.</p>
    </section>
  );
}

const GOOD: Record<MoveState["do"], (m: MoveState) => string> = {
  send: (m) => `Đã chép xong sang ${m.to}`, main: (m) => `Kho chính giờ là ${m.to}`, swap: (m) => `Kho chính giờ là ${m.to}`, copy: (m) => `Bản sao giờ là ${m.to}`,
};
/** Kết quả lần gần nhất: đã xong, hoặc còn dở để làm tiếp */
export function MoveResult({ move, homes, busy }: { move: MoveState; homes: Around; busy: boolean }) {
  const { from, to, report: r, leave, open } = move, { plan } = homes, task = useTask(), close = () => void task.run(async () => { await savePlan(null); await chrome.storage.local.remove("move"); });
  if (r && (r.changed || !plan)) {
    const counted = r.totalFiles > 0 && !leave && `Đã chép và kiểm tra đủ ${number(r.files)} file, ${size(r.bytes)}. `;
    return (
      <section className="daily" role="status">
        <h2 className="good">{GOOD[move.do](move)}</h2>
        {leave ? <><p>Tin mới từ giờ lưu ở đây. Tin cũ của {number(r.totalFiles)} cuộc trò chuyện vẫn nằm ở {r.second}, mở Thư viện vẫn xem được khi vào được nơi đó.</p><p className="warn">Tin cũ chỉ có ở {r.second}, nên đừng xoá nơi đó.</p></>
          : move.do === "send" ? <p>{counted}{from} vẫn còn nguyên.{open && " Bản vừa chép không mã hoá, ai mở được nơi đó thì đọc được."}</p>
          : move.do === "copy" ? <p>{counted}{from} vẫn còn nguyên và ở lại danh sách, nhưng không tự nhận tin mới nữa.</p>
          : <p>{counted}{r.second === from ? `${from} giờ là bản sao, mỗi ngày tự nhận phần mới.` : `${from} vẫn còn nguyên và ở lại danh sách, nhưng không tự nhận tin mới nữa.${r.second ? ` Bản sao vẫn là ${r.second}.` : ""}`}</p>}
        {r.whole && <p>Phần cũ đã về đủ, không còn phải lấy từ nơi khác.</p>}
        {r.failed.length > 0 && <Failed list={r.failed} />}
        <div className="row"><button disabled={task.busy} onClick={close}>Đã hiểu</button></div>
      </section>
    );
  }
  if (!plan) return null;
  const go = (anyway?: true) => void task.run(async () => { const of = (id: string) => homes.list.find((c) => c.id === id) ?? null; await reach([of(plan.to), "from" in plan ? of(plan.from) : null, ...(plan.do === "send" ? [] : [homes.main, homes.copy])]); await begin(plan, anyway); });
  const partial = r?.outcome === "done", short = partial ? r.failed.length + r.left : 0;
  return (
    <section className="daily">
      <h2>{partial ? `Còn ${number(short)} file chưa chép được` : move.do === "send" ? `Đang chép dở sang ${to}` : move.do === "copy" ? `Đang thay dở bản sao bằng ${to}` : `Đang đổi dở kho chính sang ${to}`}</h2>
      <p>{!!r?.totalFiles && (r.stage === "leave" ? `Đã xem ${number(r.files)}/${number(r.totalFiles)} cuộc trò chuyện. ` : `Đã có đủ ${number(r.files)}/${number(r.totalFiles)} file. `)}{move.do !== "send" && "Các vai trò vẫn như cũ."}</p>
      {!task.said && r?.error && <p className="bad" role="alert">{r.error.message}</p>}
      {task.said}
      {partial && r.failed.length > 0 && <Failed list={r.failed} />}
      <div className="row">
        <button className="main" disabled={busy || task.busy} onClick={() => go()}>{partial || r?.error ? "Thử lại" : "Làm tiếp"}</button>
        {partial && move.do !== "send" && <button disabled={busy || task.busy} onClick={() => go(true)}>Vẫn đổi, bỏ qua các file này</button>}
        <button disabled={task.busy} onClick={close}>Thôi</button>
      </div>
      <p className="hint">Thôi thì phần đã chép vẫn nằm ở {to}. Lần sau chọn lại thì làm tiếp từ chỗ dở.</p>
    </section>
  );
}
const Failed = ({ list }: { list: { path: string; reason: string }[] }) => <details><summary>{number(list.length)} file không chép được</summary><ul>{list.map((f) => <li key={f.path}>{f.path.split("/").at(-1)}<small>{f.reason}</small></li>)}</ul></details>;
