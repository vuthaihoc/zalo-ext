import { useState } from "react";
import { send, type Job, type MoveState } from "../app/messages.ts";
import { accountsOf } from "../engine/move.ts";
import { openLedger } from "../storage/ledger.ts";
import { loadNext, loadSpot, placeOf, saveNext, sameSpot, type Spot } from "../storage/place.ts";
import { messageOf } from "../core/errors.ts";
import { number } from "./hooks.ts";

const size = (n: number) => (n < 1000 * 1048576 ? `${number(Math.ceil(n / 1048576))} MB` : `${(n / 1024 ** 3).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} GB`);

/** Đang chép tới đâu. Hiện ở mục Nơi lưu và mục Backup. */
export function Moving({ job }: { job: Job }) {
  const p = job.move;
  return (
    <section className="running" aria-busy="true">
      <h2>{job.stopping ? "Đang dừng…" : !p?.totalFiles ? "Đang xem hai nơi lưu…" : p.checking ? "Đang kiểm tra lại…" : job.keep ? "Đang xuất bản thường" : "Đang chép sang nơi lưu mới"}</h2>
      <progress max={p?.totalBytes || 1} value={p?.totalBytes ? p.bytes : undefined} aria-label="Tiến độ chép" />
      <p className="hint">{p?.totalFiles ? `${number(p.files)}/${number(p.totalFiles)} file, ${size(p.bytes)}/${size(p.totalBytes)}` : "\u00a0"}</p>
      <button disabled={job.stopping} onClick={() => void send({ to: "bg", type: "stop" })}>Dừng</button>
      <p className="hint">Giữ trang này mở cho tới khi xong. Trong lúc chép, backup tự động tạm đợi. Dừng rồi thì lần sau chép tiếp từ chỗ dở.</p>
    </section>
  );
}

/** Đổi từ nơi đang dùng sang nơi vừa chọn */
export interface Change {
  now: Spot; next: Spot;
  /** Nơi cũ có gì để chép không */
  any: boolean;
  /** Nơi mới đã có backup của cùng tài khoản, mà không phải do lần chép dở của ta */
  clash: boolean;
  /** Không xem được một trong hai nơi */
  problem?: string;
}
export async function survey(now: Spot, next: Spot): Promise<Change> {
  const change: Change = { now, next, any: true, clash: false };
  try {
    const here = await accountsOf(placeOf(now).open()), there = await accountsOf(placeOf(next).open()), before = await loadNext();
    const ours = !!before && (await sameSpot(before, next)) && (await openLedger().all()).size > 0;
    return { ...change, any: here.length > 0, clash: !ours && there.some((a) => here.includes(a)) };
  } catch (e) { return { ...change, problem: messageOf(e) }; }
}

/** Bắt đầu chép, hoặc chép tiếp. Phải gọi ngay trong cú bấm vì có thể phải xin quyền. keep: chỉ chép ra, không chuyển. Trả về lý do nếu chưa chạy được. */
export async function copy(now: Spot, next: Spot, keep?: true): Promise<Change | string | null> {
  for (const p of [placeOf(now), placeOf(next)]) if ((await p.allowed()) !== "granted" && (await p.allow().catch(() => "denied")) !== "granted") return `Chưa dùng được ${p.label}. ${p.need} Bấm lại để thử lần nữa.`;
  const c = await survey(now, next), before = await loadNext();
  if (c.problem) return c.problem;
  if (c.clash) return c;
  if (!before || !(await sameSpot(before, next))) await openLedger().clear();
  await saveNext(next);
  await send({ to: "bg", type: "move", keep });
  return null;
}

/** Hỏi có chép bản backup đang có sang nơi mới không. */
export function AskMove({ change, busy, set, adopt }: { change: Change; busy: boolean; set: (c: Change | null) => void; adopt: (s: Spot) => void }) {
  const [said, say] = useState("");
  const { now, next, clash } = change, from = placeOf(now).label, to = placeOf(next).label;
  const go = async () => {
    say("");
    const r = await copy(now, next).catch(messageOf);
    if (typeof r === "string") say(r); else set(r);
  };
  return (
    <section className="daily">
      <h2>Chuyển sang {to}?</h2>
      {clash
        ? <p>Ở đó đã có bản backup của chính tài khoản Zalo này. Chép vào sẽ ghi đè lên nhau, nên chỉ có thể dùng luôn bản ở đó. Những tin chỉ có ở {from} vẫn nằm lại đó.</p>
        : <p>Bản backup đang có ở {from} sẽ được {next.seal && !now.seal ? "mã hoá, " : ""}chép sang và kiểm tra đủ file, rồi mới chuyển. Bản cũ giữ nguyên, bạn tự xoá khi không cần nữa.</p>}
      {now.seal && !next.seal && <p className="warn">Bản ở {to} sẽ không được mã hoá: ai mở được nơi đó thì đọc được tin nhắn.</p>}
      {(said || change.problem) && <p className="bad" role="alert">{said || change.problem}</p>}
      {busy && !clash && <p className="hint">Đang có một lượt backup chạy. Đợi xong rồi chép.</p>}
      <div className="row">
        {!clash && <button className="main" disabled={busy} onClick={() => void go()}>Chép sang rồi chuyển</button>}
        <button className={clash ? "main" : ""} onClick={() => adopt(next)}>{clash ? "Dùng luôn bản ở đó" : "Chuyển luôn, không chép"}</button>
        <button onClick={() => set(null)}>Huỷ</button>
      </div>
    </section>
  );
}

/** Kết quả lần chuyển gần nhất: đã xong, hoặc còn dở để chép tiếp. */
export function MoveResult({ move, busy, close, adopt }: { move: MoveState; busy: boolean; close: () => void; adopt: (s: Spot) => void }) {
  const [said, say] = useState("");
  const r = move.report;
  if (move.keep && r?.outcome === "done" && !r.failed.length) return (
    <section className="daily" role="status">
      <h2 className="good">Đã xuất xong ra {move.to}</h2>
      <p>Đã chép và kiểm tra đủ {number(r.totalFiles)} file, {size(r.totalBytes)}. Bản này không mã hoá, ai mở được thư mục thì đọc được. ZaloKeep Pro vẫn lưu vào {move.from}.</p>
      <div className="row"><button onClick={close}>Đã hiểu</button></div>
    </section>
  );
  if (r?.outcome === "done" && !r.failed.length) return (
    <section className="daily" role="status">
      <h2 className="good">Đã chuyển sang {move.to}</h2>
      <p>Đã chép và kiểm tra đủ {number(r.totalFiles)} file, {size(r.totalBytes)}. Bản cũ ở {move.from} vẫn còn nguyên; khi thấy mọi thứ ổn, bạn có thể tự xoá.</p>
      <div className="row"><button onClick={close}>Đã hiểu</button></div>
    </section>
  );
  const go = async () => {
    say("");
    const [now, next] = [await loadSpot(), await loadNext()];
    if (!now || !next) return close();
    const c = await copy(now, next, move.keep).catch(messageOf);
    if (c) say(typeof c === "string" ? c : "Nơi mới đã có bản backup khác của cùng tài khoản, nên không chép tiếp được.");
  };
  const partial = r?.outcome === "done";
  return (
    <section className="daily">
      <h2>{partial ? `Còn ${number(r.failed.length)} file chưa chép được` : `Đang ${move.keep ? "xuất dở ra" : "chuyển dở sang"} ${move.to}`}</h2>
      <p>{r?.totalFiles ? `Đã chép ${number(r.files)}/${number(r.totalFiles)} file. ` : ""}ZaloKeep Pro vẫn đang lưu vào {move.from}.</p>
      {(said || r?.error) && <p className="bad" role="alert">{said || r!.error!.message}</p>}
      {partial && <details><summary>Xem các file này</summary><ul>{r.failed.map((f) => <li key={f.path}>{f.path.split("/").slice(-1)[0]}<small>{f.reason}</small></li>)}</ul></details>}
      <div className="row">
        <button className="main" disabled={busy} onClick={() => void go()}>{partial ? "Thử lại" : "Chép tiếp"}</button>
        {partial && !move.keep && <button onClick={() => void loadNext().then((s) => s && adopt(s))}>Vẫn chuyển, bỏ qua các file này</button>}
        <button onClick={close}>{move.keep ? "Thôi, không xuất nữa" : "Thôi, vẫn dùng nơi cũ"}</button>
      </div>
      <p className="hint">Nếu thôi, phần đã chép vẫn nằm ở {move.to}. Chọn lại nơi đó thì chép tiếp từ chỗ dở.</p>
    </section>
  );
}
