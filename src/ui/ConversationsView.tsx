import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { send, type Connected, type Held, type LastRun, type Opened, type Roster } from "../app/messages.ts";
import { convKey, fold } from "../core/naming.ts";
import { CONTENT, resolveRule, savesNothing, type Content, type Rule } from "../core/rules.ts";
import type { Reply } from "../zalo/protocol.ts";
import { number, startRun, useHome, useJob, useRules, useSettings, useStored } from "./hooks.ts";
import { DotsIcon, RowMenu, type MenuItem } from "./RowMenu.tsx";
import { SavedInfo } from "./SavedInfo.tsx";

const LABEL: Record<Content, string> = { messages: "Tin nhắn", image: "Ảnh", video: "Video", voice: "Thoại", file: "Tệp" };
const TYPE = { group: "Nhóm", user: "Cá nhân", me: "Cloud của tôi", oa: "Trang OA" };
const FILTERS = { all: "Tất cả", group: "Nhóm", user: "Cá nhân", custom: "Đã chỉnh" };
type Filter = keyof typeof FILTERS;
type Row = Roster["list"][number] & { key: string; label: string };

const ChatIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 5.5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8.5L7 21v-3.5H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" /><path d="M7.5 10h9M7.5 13.5h5.5" />
  </svg>
);

/** Đọc danh sách mới từ Zalo; không được thì dùng danh sách lần trước. */
function useRoster(): [Roster | null | undefined, string | null, () => void] {
  const roster = useStored<Roster>("local", "roster");
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    setProblem(null);
    const c = await send<Connected | null>({ to: "bg", type: "connect" });
    if (!c?.ok) return setProblem(c?.error ?? "Extension không phản hồi. Hãy thử lại.");
    const { target, account } = c.value;
    const r = await send<Reply<Roster["list"]> | null>({ to: "bg", type: "zalo", target, cmd: "conversations", args: { accountId: account.id } });
    if (!r?.ok) return setProblem(r?.error ?? "Extension không phản hồi. Hãy thử lại.");
    const list = r.value.map(({ id, type, name, blocked, last }) => ({ id, type, name, blocked, last }));
    await chrome.storage.local.set({ roster: { account, at: Date.now(), list } satisfies Roster });
  }, []);
  useEffect(() => { void load(); }, [load]);
  return [roster, problem, load];
}

const day = (ts: number) => new Date(ts).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
function summary(rule: Rule) {
  if (!rule.on) return "Đã tắt";
  const kept = CONTENT.filter((c) => rule[c]);
  if (kept.length === CONTENT.length) return "Lưu tất cả";
  return kept.length ? `Chỉ lưu ${kept.map((c) => LABEL[c].toLowerCase()).join(", ")}` : "Không lưu gì";
}

function Chips({ rule, set, name }: { rule: Rule; set: (c: Partial<Rule>) => void; name: string }) {
  return (
    <div className="chips" role="group" aria-label={`Nội dung lưu: ${name}`}>
      {CONTENT.map((c) => <button key={c} aria-pressed={rule[c]} disabled={!rule.on} onClick={() => set({ [c]: !rule[c] })}>{LABEL[c]}</button>)}
    </div>
  );
}

function Switch({ on, set, name, disabled }: { on: boolean; set: (v: boolean) => void; name: string; disabled?: boolean }) {
  return <input type="checkbox" role="switch" className="switch" checked={on} disabled={disabled} aria-label={`Backup ${name}`} onChange={(e) => set(e.target.checked)} />;
}

export function ConversationsView({ showZalo, read }: { showZalo: () => void; /** Mở tin đã lưu của một cuộc trong Thư viện */ read: (key: string) => void }) {
  const [settings, save] = useSettings();
  const [roster, problem, reload] = useRoster();
  const [rules, change] = useRules(roster?.account.id);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ key: string; what: "rule" | "saved" } | null>(null);
  const [menu, setMenu] = useState<{ row: Row; at: HTMLElement } | null>(null);
  /** Bấm lại nút ba chấm khi menu đang mở: Chrome đã đóng menu trước khi tới cú bấm, nên phải nhớ để khỏi mở lại */
  const pressed = useRef<string | null>(null);
  const [home, reloadHome] = useHome();
  const job = useJob();
  const last = useStored<LastRun>("local", "lastRun");
  const held = useStored<Held>("local", "held");
  /** Lúc bấm backup riêng, để chỉ hiện kết quả của lần vừa bấm */
  const [asked, setAsked] = useState(0);
  /** Cuộc đang được mở trên Zalo, hoặc lý do không mở được */
  const [visit, setVisit] = useState<{ key: string; error?: string } | null>(null);

  const rows = useMemo((): Row[] => (roster?.list ?? [])
    .map((c) => ({ ...c, key: convKey(c.type, c.id), label: c.name ?? `${TYPE[c.type]} ${c.id.slice(-4)}` }))
    .sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0)), [roster]);
  const shown = useMemo(() => {
    const q = fold(query.trim());
    return rows.filter((r) => (filter === "all" || (filter === "custom" ? !!rules[r.key] : filter === "group" ? r.type === "group" : r.type !== "group")) && (!q || fold(r.label).includes(q)));
  }, [rows, rules, filter, query]);

  if (!settings || roster === undefined) return null;
  const { base } = settings;
  const goTo = async (r: Row) => {
    setVisit({ key: r.key });
    const o = await send<Opened | null>({ to: "bg", type: "open", accountId: roster!.account.id, key: r.type === "group" ? `g${r.id}` : r.id }).catch(() => null);
    setVisit(o?.ok ? null : { key: r.key, error: o?.error ?? "Extension không phản hồi. Hãy thử lại." });
    if (o?.ok && o.value === "panel") showZalo();
  };
  const run = (r: Row, days: number) => { setAsked(Date.now()); void startRun(home, reloadHome, "one", { key: r.key, days }); };
  const allow = async () => { await home?.place.allow(); await reloadHome(); };
  const showSaved = (r: Row) => {
    if (!home) return chrome.runtime.openOptionsPage();
    if (home.state !== "granted") void allow();
    setOpen({ key: r.key, what: "saved" });
  };
  const itemsOf = (r: Row): MenuItem[] => [
    { label: "Xem tin đã lưu", act: () => read(r.key) },
    { label: "Thông tin đã backup", act: () => showSaved(r) },
    ...(r.blocked ? [] : [
      { label: "Backup ngay", note: job ? "Đợi lượt đang chạy xong" : "Tin hôm nay", disabled: !!job, act: () => run(r, 1) },
      { label: "Backup 30 ngày gần đây", note: job ? undefined : "Những tin Zalo còn giữ trên máy này", disabled: !!job, act: () => run(r, 30) },
      { label: "Backup toàn bộ tin cũ", note: job ? undefined : r.type === "group" || r.type === "me" ? "Tải dần từ Zalo, có thể lâu" : "Mọi tin có trên máy này", disabled: !!job, act: () => { setAsked(Date.now()); void startRun(home, reloadHome, "all", { key: r.key, days: 1 }, { since: null, scope: "all" }); } },
      { label: "Chọn nội dung lưu", apart: true, act: () => setOpen({ key: r.key, what: "rule" }) },
      ...(rules[r.key] ? [{ label: "Về mặc định", act: () => change(base, [r.key], base) }] : []),
    ]),
    { label: "Mở trên Zalo", apart: r.blocked, disabled: !!visit && !visit.error, act: () => void goTo(r) },
  ];
  const active = rows.filter((r) => !r.blocked && !savesNothing(resolveRule(base, rules[r.key]))).length;
  const usable = shown.filter((r) => !r.blocked);
  const narrowed = filter !== "all" || query.trim() !== "";

  return (
    <div className="choose">
      <section className="base">
        <label className="line"><Switch on={base.on} name="các cuộc chưa chỉnh riêng" set={(on) => save({ ...settings, base: { ...base, on } })} />
          <span>Mặc định<small>{base.on ? "Backup mọi cuộc trò chuyện chưa chỉnh riêng, kể cả cuộc mới." : "Chỉ backup những cuộc bạn bật bên dưới."}</small></span></label>
        {/* Mặc định tắt thì các nút này vẫn quyết định cuộc được bật sẽ lưu gì */}
        <Chips rule={{ ...base, on: true }} name="mặc định" set={(c) => save({ ...settings, base: { ...base, ...c } })} />
      </section>

      {!roster ? (
        <div className="gate">{problem ? <><p>{problem}</p><button onClick={reload}>Thử lại</button></> : <p>Đang đọc danh sách từ Zalo…</p>}</div>
      ) : (
        <>
          <div className="tools">
            <input type="search" placeholder="Tìm tên nhóm hoặc người" aria-label="Tìm cuộc trò chuyện" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="filters" role="group" aria-label="Lọc">
              {(Object.keys(FILTERS) as Filter[]).map((f) => <button key={f} aria-pressed={f === filter} onClick={() => setFilter(f)}>{FILTERS[f]}</button>)}
            </div>
            <p className="hint">Sẽ backup {number(active)}/{number(rows.length)} cuộc trò chuyện.{problem && ` Danh sách lúc ${new Date(roster.at).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}, mở Zalo để cập nhật.`}</p>
            {narrowed && usable.length > 1 && (
              <div className="row">
                <button onClick={() => change(base, usable.map((r) => r.key), { on: true })}>Bật cả {number(usable.length)}</button>
                <button onClick={() => change(base, usable.map((r) => r.key), { on: false })}>Tắt cả {number(usable.length)}</button>
              </div>
            )}
          </div>
          {shown.length ? (
            <ul className="list">
              {shown.map((r) => {
                const rule = resolveRule(base, rules[r.key]);
                const own = rules[r.key];
                return (
                  <li key={r.key} className={savesNothing(rule) || r.blocked ? "off" : ""}>
                    <div className="line">
                      <Switch on={rule.on && !r.blocked} disabled={r.blocked} name={r.label} set={(on) => change(base, [r.key], { on })} />
                      <button className="name" aria-expanded={open?.key === r.key} disabled={r.blocked && open?.key !== r.key} onClick={() => setOpen(open?.key === r.key ? null : { key: r.key, what: "rule" })}>
                        <span>{r.label}</span>
                        <small>{r.blocked ? "Không backup được vì bật Chặn chia sẻ" : <>{TYPE[r.type]}{r.last && `, ${day(r.last.ts)}`}{own && <em>{summary(rule)}</em>}</>}</small>
                      </button>
                      <span className="acts">
                      <button className="icon" title="Mở trên Zalo" aria-label={`Mở ${r.label} trên Zalo`} aria-busy={visit?.key === r.key && !visit.error} disabled={!!visit && !visit.error} onClick={() => goTo(r)}><ChatIcon /></button>
                      <button className="icon" title="Thêm" aria-label={`Thêm lựa chọn cho ${r.label}`} aria-haspopup="menu" aria-expanded={menu?.row.key === r.key}
                        onPointerDown={() => { pressed.current = menu?.row.key ?? null; }}
                        onClick={(e) => { const was = pressed.current; pressed.current = null; setMenu(was === r.key ? null : { row: r, at: e.currentTarget }); }}><DotsIcon /></button>
                      </span>
                    </div>
                    {visit?.key === r.key && visit.error && <p className="problem bad" role="alert">{visit.error}</p>}
                    {job?.only?.key === r.key
                      ? <p className="problem" role="status">{job.stopping ? "Đang dừng…" : job.progress?.back ? `Đang tải tin cũ, đã tới ${job.progress.back.day.split("-").reverse().join("/")}…` : job.progress?.messages || job.progress?.images ? `Đang backup: ${number(job.progress.messages)} tin, ${number(job.progress.images)} ảnh mới…` : "Đang backup…"} <button className="link" disabled={job.stopping} onClick={() => send({ to: "bg", type: "stop" })}>Dừng</button></p>
                      : !job && last?.only?.key === r.key && Date.parse(last.startedAt) >= asked - 1000 && asked > 0 && <Outcome run={last} />}
                    {open?.key === r.key && open.what === "saved" && home && <SavedInfo home={home} allow={allow} accountId={roster.account.id} id={r.key} held={!!held} stamp={last?.finishedAt} />}
                    {open?.key === r.key && open.what === "rule" && !r.blocked && (
                      <div className="detail">
                        <Chips rule={rule} name={r.label} set={(c) => change(base, [r.key], c)} />
                        {own && <button className="link" onClick={() => change(base, [r.key], base)}>Về mặc định</button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : <p className="hint">{filter === "custom" && !query ? "Chưa có cuộc trò chuyện nào được chỉnh riêng." : "Không tìm thấy cuộc trò chuyện nào."}</p>}
          {menu && <RowMenu key={menu.row.key} at={menu.at} name={menu.row.label} items={itemsOf(menu.row)} close={() => setMenu(null)} />}
        </>
      )}
    </div>
  );
}

/** Kết quả của lượt backup riêng vừa bấm, hiện ngay dưới dòng đó. */
function Outcome({ run }: { run: LastRun }) {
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
