import { useEffect, type ReactNode } from "react";
import { openPage, openPlace } from "../app/go.ts";
import { send, type AllState, type CopyState, type Held, type Job, type LastRun, type Roster } from "../app/messages.ts";
import { convKey } from "../core/naming.ts";
import type { RunReport } from "../engine/types.ts";
import { AllCard } from "./AllCard.tsx";
import { DailyCard } from "./DailyCard.tsx";
import { Moving } from "./Move.tsx";
import { Setup } from "./Setup.tsx";
import { useUsed } from "./Usage.tsx";
import { sizeOf } from "./library/parts.tsx";
import { number, startRun, useCopying, useHome, useJob, useStored, when } from "./hooks.ts";

const openSettings = () => void openPlace();

export function BackupView({ showZalo, choose }: { showZalo: () => void; choose: () => void }) {
  const [home, reload] = useHome();
  const { used } = useUsed(home);
  const job = useJob();
  const last = useStored<LastRun>("local", "lastRun");
  const held = useStored<Held>("local", "held");
  const roster = useStored<Roster>("local", "roster");
  const all = useStored<AllState>("local", "all");
  const copy = useStored<CopyState>("local", "copy"), copying = useCopying();
  useEffect(() => { void send({ to: "bg", type: "sync" }); }, []);

  if (home === undefined || job === undefined || last === undefined) return null;
  if (!home) return <div className="backup"><Setup showZalo={showZalo} choose={choose} /></div>;

  const start = () => void startRun(home, reload, "today");
  const again = () => (last?.kind === "all" ? void startRun(home, reload, "all", last.only, last.only ? { since: null, scope: "all" } : all?.reach ?? { since: null, scope: "all" }) : last?.only ? void startRun(home, reload, "one", last.only) : start());
  const only = last?.only && (roster?.list.find((c) => convKey(c.type, c.id) === last.only!.key)?.name ?? "một cuộc trò chuyện");
  return (
    <div className="backup">
      {job ? job.kind === "move" ? <Moving job={job} /> : <Running job={job} /> : <button className="main big" onClick={start}>Backup hôm nay</button>}
      {!job && <p className="hint">Lưu vào <strong>{home.place.label}</strong>. Chạy lại nhiều lần trong ngày không bị trùng tin.</p>}
      {!job && used && used.files > 0 && <p className="hint">Đã lưu <strong>{sizeOf(used.bytes)}</strong>, {number(used.files)} file. <button className="link" onClick={() => void openPage("usage")}>Xem dung lượng</button></p>}
      {copy && (copying || copy.done || copy.error) && <p className={copy.error && !copying ? "warn" : "hint"}>Bản sao: {copying ? "đang chép" : copy.error ? "chưa chép được" : `chép xong ${when(copy.done!)}`}. <button className="link" onClick={openSettings}>Xem</button></p>}
      {!job && held && (
        <div className="note" role="status">
          <p><strong>Đang giữ tạm {number(Math.max(1, Math.round(held.bytes / 1048576)))} MB</strong> chưa ghi được vào nơi lưu.</p>
          <button onClick={start}>Ghi ngay</button>
        </div>
      )}
      {job?.kind !== "move" && <Setup showZalo={showZalo} choose={choose} busy={!!job} />}
      <DailyCard />
      {!job && <AllCard start={(reach) => void startRun(home, reload, "all", undefined, reach)} />}
      {!job && last && <Result run={last} only={only} retry={again} showZalo={showZalo} />}
    </div>
  );
}

function Running({ job }: { job: Job }) {
  const p = job.progress;
  return (
    <section className="running" aria-busy="true">
      <h2>{job.stopping ? "Đang dừng…" : p ? job.only ? "Đang backup riêng một cuộc" : `Đang backup ${number(p.done)}/${number(p.total)} cuộc trò chuyện` : "Đang kết nối với Zalo…"}</h2>
      <progress max={p?.total || 1} value={p ? p.done : undefined} aria-label="Tiến độ" />
      <p className="current">{p?.current || "\u00a0"}</p>
      {p?.back && <p className="hint">Đang tải tin cũ, đã tới {p.back.day.split("-").reverse().join("/")}, nhận {number(p.back.messages)} tin.</p>}
      {p && <Numbers messages={p.messages} images={p.images} files={p.files} />}
      <div className="row">
        <button disabled={job.stopping} onClick={() => send({ to: "bg", type: "stop" })}>Dừng</button>
        {job.kind === "all" && !job.only && p?.back && <button disabled={job.stopping} onClick={() => send({ to: "bg", type: "skip" })}>Bỏ qua cuộc này</button>}
      </div>
      <p className="hint">{job.kind === "all" ? "Giữ Zalo mở. Có thể làm việc khác; dừng hay tắt máy thì lần sau chạy tiếp từ chỗ dở." : job.kind === "daily" ? "Backup đang tự chạy. Zalo đang mở ở đâu thì cứ để nguyên cho tới khi xong." : "Giữ ZaloKeep Pro và Zalo mở cho tới khi xong."}</p>
    </section>
  );
}

const Numbers = (p: { messages: number; images: number; files: number }) => (
  <dl className="numbers">
    <div><dt>tin nhắn</dt><dd>{number(p.messages)}</dd></div>
    <div><dt>ảnh mới</dt><dd>{number(p.images)}</dd></div>
    <div><dt>tệp mới</dt><dd>{number(p.files)}</dd></div>
  </dl>
);

const TITLE = { done: "Đã backup xong", stopped: "Đã dừng giữa chừng", failed: "Backup không hoàn tất" };
const isReport = (r: LastRun): r is RunReport => "totals" in r;

function Result({ run, only, retry, showZalo }: { run: LastRun; only: string | undefined; retry: () => void; showZalo: () => void }) {
  const full = isReport(run) ? run : null;
  const warnings = full ? full.incomplete.length + full.errors.length + full.mediaFailed.length : 0;
  const state = run.outcome === "failed" ? "bad" : run.outcome === "stopped" || warnings ? "warn" : "good";
  const when = `${run.finishedAt.slice(11, 16)}, ${run.finishedAt.slice(8, 10)}/${run.finishedAt.slice(5, 7)}`;
  return (
    <section className={`result ${state}`} role="status">
      <h2>{run.outcome === "done" && warnings ? "Đã backup, có mục cần xem" : TITLE[run.outcome]}</h2>
      <p className="hint">{when}{run.kind === "daily" && ", tự chạy"}{run.kind === "all" && ", backup tất cả"}{only && `, riêng ${only}`}{full && full.outcome === "done" && `, ${only ? "" : `${number(full.totals.conversations)} cuộc trò chuyện có tin, `}${number(full.totals.newMessages)} tin mới`}</p>
      {run.outcome === "failed" && run.error && <Problem error={run.error} retry={retry} showZalo={showZalo} />}
      {full && <Numbers messages={full.totals.messages} images={full.totals.images} files={full.totals.files} />}
      {!!full?.skipped.off && !only && <p className="hint">{number(full.skipped.off)} cuộc trò chuyện đang tắt trong mục Chọn nhóm nên không được backup.</p>}
      {full?.held && <p className="hint">{full.held} Lượt này đang được giữ tạm trong extension, chưa nằm trong kho.</p>}
      {full && <Details run={full} />}
    </section>
  );
}

function Problem({ error, retry, showZalo }: { error: NonNullable<RunReport["error"]>; retry: () => void; showZalo: () => void }) {
  const fix: Partial<Record<typeof error.code, [string, () => void]>> = {
    permission: ["Cho phép và chạy lại", retry], "no-folder": ["Chọn nơi lưu", openSettings], missing: ["Xem lại nơi lưu", openSettings], key: ["Xem lại khoá", openSettings],
    "no-zalo": ["Mở Zalo", showZalo], login: ["Mở Zalo để đăng nhập", showZalo], silent: ["Mở Zalo", showZalo],
  };
  const [label, act] = fix[error.code] ?? ["Chạy lại", retry];
  return <><p>{error.message}</p><button onClick={act}>{label}</button></>;
}

function Details({ run }: { run: RunReport }) {
  /** Lượt nhiều ngày thì phải kèm ngày */
  const at = (iso: string) => iso.slice(11, 16) + (iso.startsWith(run.day) ? "" : ` ${iso.slice(8, 10)}/${iso.slice(5, 7)}`);
  const s = run.skipped;
  const skipped = [
    [s.blocked, "cuộc trò chuyện bật Chặn chia sẻ"], [s.e2ee, "tin mã hoá đầu cuối"], [s.selfDestruct, "tin tự xoá"], [s.media, "ảnh, video hoặc tệp đang tắt hay quá cỡ"],
  ].filter(([n]) => n) as [number, string][];
  return (
    <>
      <More title="Còn thiếu tin mới nhất" count={run.incomplete.length} note="Zalo Web chưa tải tin về máy này. Mở từng cuộc trò chuyện trong Zalo rồi backup lại.">
        {run.incomplete.slice(0, SHOWN).map((x) => <li key={x.id}>{x.name}<small>tin cuối lúc {at(x.lastAt)}</small></li>)}
      </More>
      <More title="Không đọc được" count={run.errors.length}>
        {run.errors.slice(0, SHOWN).map((x, i) => <li key={i}>{x.conversation}<small>{x.message}</small></li>)}
      </More>
      <More title="Ảnh hoặc tệp chưa tải được" count={run.mediaFailed.length} note="Lần backup sau sẽ thử lại.">
        {run.mediaFailed.slice(0, SHOWN).map((x, i) => <li key={i}>{x.what}, {x.conversation}<small>{at(x.time)}: {x.reason}</small></li>)}
      </More>
      {run.reached && <Reached list={run.reached} />}
      <More title="Đã bỏ qua" count={skipped.reduce((n, [k]) => n + k, 0)}>
        {skipped.map(([n, what]) => <li key={what}>{number(n)} {what}</li>)}
      </More>
    </>
  );
}

/** Backup tất cả: từng cuộc đã lùi tới ngày nào và vì sao dừng ở đó. */
function Reached({ list }: { list: NonNullable<RunReport["reached"]> }) {
  const why = { end: "đã tới tin đầu tiên", limit: "tới ngày bạn chọn", local: "chỉ có tin trên máy này", stuck: "Zalo không trả thêm, chạy lại để lấy tiếp" };
  const have = list.filter((x) => x.from).sort((a, b) => Number(b.end === "stuck") - Number(a.end === "stuck")), none = list.length - have.length;
  return (
    <>
      <More title="Đã lùi tới ngày nào" count={have.length}>
        {have.slice(0, SHOWN).map((x) => <li key={x.key}>{x.name}<small className={x.end === "stuck" ? "warn" : ""}>từ {x.from!.split("-").reverse().join("/")}, {why[x.end]}</small></li>)}
      </More>
      {none > 0 && <p className="hint">{number(none)} cuộc trò chuyện không có tin nào trên máy này. Với chat cá nhân, hãy đồng bộ tin nhắn từ điện thoại trong Zalo Web rồi chạy lại.</p>}
    </>
  );
}
/** Danh sách dài hơn thì cắt bớt trên màn hình; báo cáo trong thư mục vẫn đủ */
const SHOWN = 200;

function More({ title, count, note, children }: { title: string; count: number; note?: string; children: ReactNode }) {
  if (!count) return null;
  return <details><summary>{title} <b>{number(count)}</b></summary>{note && <p className="hint">{note}</p>}<ul>{children}</ul>{count > SHOWN && <p className="hint">Chỉ hiện {SHOWN} mục đầu. Danh sách đủ nằm trong thư mục _runs của kho.</p>}</details>;
}
