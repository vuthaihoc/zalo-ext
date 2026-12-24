/** Trang ẩn chạy lượt backup. Ở đây chỉ có chrome.runtime và IndexedDB, không có chrome.storage. */
import { fileStamp, isoLocal } from "../core/day.ts";
import { AppError, messageOf, type ErrorCode } from "../core/errors.ts";
import type { Account } from "../core/types.ts";
import { firstDay, slotName } from "../core/schedule.ts";
import { backup } from "../engine/backup.ts";
import { clean, signMain, type CleanReport } from "../engine/clean.ts";
import { flush } from "../engine/flush.ts";
import { createLog } from "../engine/log.ts";
import { fetchMedia } from "../engine/fetch.ts";
import { leave } from "../engine/leave.ts";
import { inherit, mirror, type MirrorReport } from "../engine/mirror.ts";
import { move, type MoveProgress, type MoveReport } from "../engine/move.ts";
import type { Mark, Progress, Settings, Tired, ZaloSource } from "../engine/types.ts";
import { openCache } from "../library/cache.ts";
import { gather, type GatherReport } from "../library/gather.ts";
import { openArchive, type Saved } from "../library/library.ts";
import { Outbox } from "../storage/outbox.ts";
import { openLedger } from "../storage/ledger.ts";
import { dropNext, loadCopy, loadNext, loadPair, loadPlace, loadSpot, placeOf, savePair, tooClose, useSpot, type Place } from "../storage/place.ts";
import { removeMedia } from "../storage/remove.ts";
import type { Store } from "../storage/store.ts";
import type { Command, Commands, Reply, Target } from "../zalo/protocol.ts";
import type { BatchResult } from "./live.ts";
import { send, VERSION, type Connected, type Copying, type Job, type LastRun, type LiveReply, type ToBackground, type ToOffscreen, type ToPages, type Wording } from "./messages.ts";

async function call<C extends Command>(target: Target, cmd: C, args: Commands[C]["args"]): Promise<Commands[C]["value"]> {
  // Service worker bị tắt giữa chừng thì không có câu trả lời; mọi lệnh đều chỉ đọc nên cứ hỏi lại
  let reply: Reply | null | undefined;
  for (let i = 0; i < 3 && (!reply || (!reply.ok && reply.code === "retry")); i++) reply = await send<Reply | null>({ to: "bg", type: "zalo", target, cmd, args }).catch(() => null);
  if (!reply) throw new AppError("other", "Extension không phản hồi. Hãy thử lại.");
  if (reply.ok) return reply.value as Commands[C]["value"];
  if (reply.code === "retry") throw new Error(reply.error); // chỉ hỏng cuộc trò chuyện này
  throw new AppError(reply.code, reply.error);
}

/** Nơi lưu hỏng giữa lượt tự chạy thì chuyển sang giữ tạm */
const UNREACHABLE = new Set<ErrorCode>(["permission", "missing", "network", "key"]);

let current: { job: Job; abort: AbortController } | null = null;
/** Đã nhận một lượt backup hoặc chuyển kho, tính cả lúc còn đang đợi gói live dừng lại */
let taken = false;
/** Gói live đang ghi. Lượt nào cũng được ưu tiên hơn nó: dừng lại, phần dở để sau */
let live: { abort: AbortController; done: Promise<unknown> } | null = null;
/** Cuộc đang bị bỏ qua, tính theo thứ tự trong lượt */
let skipped = -1;
/** Các lần chờ đang dở, để bấm Dừng hoặc Bỏ qua thì có tác dụng ngay */
const waits = new Set<() => void>();
const pause = (ms: number) => new Promise<void>((ok) => {
  const end = () => { clearTimeout(t); waits.delete(end); ok(); };
  const t = setTimeout(end, ms);
  waits.add(end);
});
const wake = () => { for (const end of [...waits]) end(); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const zaloOf = (target: Target, account: Account): ZaloSource => {
  const accountId = account.id;
  return {
    account: async () => account,
    conversations: () => call(target, "conversations", { accountId }),
    messages: (key, from, to) => call(target, "messages", { accountId, key, from, to }),
    oldest: (key) => call(target, "oldest", { accountId, key }),
    older: (key: string, before: Mark | null) => call(target, "older", { accountId, key, before }),
    reacted: () => call(target, "reacted", { accountId }),
    reactions: (key, after) => call(target, "reactions", { accountId, key, after }),
    folders: () => call(target, "folders", { accountId }),
    avatars: (people, groups) => call(target, "avatars", { accountId, people, groups }),
    stickers: (list) => call(target, "stickers", { accountId, list }),
    saved: (key, from, to) => call(target, "saved", { accountId, key, from, to }),
  };
};
/** Lượt không có người trông thì không tải video quá lớn */
const lighter = (s: Settings): Settings => ({ ...s, maxMB: { ...s.maxMB, video: Math.min(s.maxMB.video, s.daily.videoMB) } });

/** Zalo vừa mở thì còn đang nhận tin mới từ máy chủ. Đợi đến khi danh sách tin cuối đứng yên. */
async function settle(target: Target, accountId: string, signal: AbortSignal) {
  let before = "", still = 0;
  for (const end = Date.now() + 90_000; Date.now() < end && still < 3 && !signal.aborted; await sleep(4000)) {
    const now = (await call(target, "conversations", { accountId })).map((c) => c.last?.id).join();
    still = now === before && navigator.onLine ? still + 1 : 0;
    before = now;
  }
}

/** Những người có tin trong mục lục mà Thư viện đã cất trong trình duyệt */
async function peopleSeen(accountId: string) {
  const cache = await openCache(), out = new Set<string>();
  for (const key of await cache.find(`${accountId}/`)) for (const [uid] of ((await cache.get(key)) as Saved | undefined)?.people ?? []) out.add(uid);
  return [...out];
}

/** Mọi nhãn dán trong kho, tra theo mục lục của Thư viện; phần nào mục lục chưa có thì đọc bù. Chưa mở Thư viện lần nào thì thôi, để khỏi đọc cả kho giữa lượt backup */
async function stickersSeen(store: Store, accountId: string) {
  const cache = await openCache(), out = new Set<string>();
  if (!(await cache.find(`${accountId}/`)).length) return null;
  const { convs, broken, away } = await openArchive(store, accountId, cache, () => {}, undefined, Infinity);
  if (away) throw new Error(`Còn ${away.days} ngày cũ chưa có chữ`);
  if (broken.length > 5) throw new Error(`Không đọc được ${broken.length} file`); // chắc do mạng, để lượt sau
  for (const c of convs) for (const rows of c.days.values()) for (const r of rows) if (r.n) out.add(r.n);
  return [...out];
}

async function run({ kind, only, reach, settings, rules, closed, repeat, version }: Extract<ToOffscreen, { type: "start" }>) {
  const abort = new AbortController();
  const job: Job = { kind, only, startedAt: Date.now(), progress: null };
  current = { job, abort };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const publish = () => { timer ??= setTimeout(() => { timer = undefined; void send({ to: "bg", type: "progress", job }).catch(() => {}); }, 250); };
  const onProgress = (p: Progress) => { job.progress = p; publish(); };

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const outbox = new Outbox(), name = repeat ? slotName(job.startedAt) : undefined;
  let logger: ReturnType<typeof createLog> | undefined;
  let result: LastRun;
  try {
    // Chạy tiếp với service worker cũ thì có thể lưu cả nhóm đã tắt
    if (version !== VERSION || !rules || !closed) throw new AppError("other", "Extension vừa có bản mới. Hãy mở chrome://extensions, bấm nút tải lại ở ZaloKeep Pro rồi chạy lại.");
    const place = await loadPlace();
    if (!place) throw new AppError("no-folder", "Chưa chọn nơi lưu backup.");
    const main = place.whole(abort.signal, true), calm = place.whole(); // calm: vẫn ghi được sau khi bấm Dừng
    const trouble = (await place.allowed()) !== "granted" ? new AppError("permission", place.need) : await main.list("").then(() => null, (e: AppError) => e);
    // Lượt tự chạy thì không có ai để hỏi: cứ lấy tin và ảnh về giữ tạm, trước khi chúng hết hạn
    if (trouble && kind !== "daily") throw trouble;
    let store: Store = trouble ? outbox : main, why = trouble?.message;

    // Nằm ở gốc, vì lúc này chưa biết tài khoản nào
    if (settings.log) logger = createLog(trouble ? outbox : calm, `_logs/${name ?? fileStamp(job.startedAt, tz)}-${kind}.jsonl`, Date.now);
    const log = logger?.log ?? (() => {});
    log("start", { at: isoLocal(job.startedAt, tz), kind, version, days: only?.days, reach, place: place.kind, sealed: place.sealed, browser: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0], platform: navigator.platform, held: trouble?.code, settings });

    if (!trouble && (await outbox.keys()).length) log("flush", await flush({ held: outbox, store, markdown: settings.markdown, now: Date.now, signal: abort.signal, log }));

    const c = await send<Connected | null>({ to: "bg", type: "connect", wake: kind === "daily" || kind === "all" });
    if (!c) throw new AppError("other", "Extension không phản hồi. Hãy thử lại.");
    if (!c.ok) throw new AppError(c.code === "retry" ? "silent" : c.code, c.error);
    const { target, account } = c.value;
    const accountId = account.id;
    const health = await call(target, "health", {}).catch((e): Record<string, unknown> => ({ error: messageOf(e) }));
    log("connected", { customised: Object.keys(rules[accountId] ?? {}).length, where: target === "panel" ? "panel" : "tab", zalo: health });
    if (kind === "daily" || kind === "all") { await settle(target, accountId, abort.signal); log("settled"); }

    const zalo = zaloOf(target, account), limits = kind === "daily" ? lighter(settings) : settings;
    // Phần giữ tạm không cần ảnh đại diện và hình nhãn dán: những hình đó không hết hạn, và chưa biết kho đã có những ảnh nào
    const once = (to: Store) => backup({ zalo: to === main ? zalo : { ...zalo, avatars: undefined, stickers: undefined }, known: () => peopleSeen(accountId), stickers: () => stickersSeen(main, accountId), store: to, closing: to === main ? calm : to, log, fetchMedia: (url, max, stop = abort.signal) => fetchMedia(url, max, stop), settings: limits, rules: rules[accountId] ?? {}, now: Date.now, onProgress, signal: abort.signal, pause, skip: () => skipped === job.progress?.done }, kind, { only, reach, name, ...(kind === "daily" && { sinceOf: (today: string) => firstDay(today, closed[accountId]) }) });
    let report = await once(store);
    if (kind === "daily" && store === main && report.error && UNREACHABLE.has(report.error.code)) {
      why = report.error.message;
      report = await once(store = outbox);
    }
    result = why ? { ...report, held: why } : report;
  } catch (e) {
    logger?.log("failed", { code: e instanceof AppError ? e.code : "other", message: messageOf(e), stack: e instanceof Error ? e.stack : undefined });
    result = { kind, only, outcome: "failed", startedAt: isoLocal(job.startedAt, tz), finishedAt: isoLocal(Date.now(), tz), error: { code: e instanceof AppError ? e.code : "other", message: messageOf(e) } };
  }
  logger?.log("end", { outcome: result.outcome, ...("totals" in result ? { since: result.since, held: !!result.held, totals: result.totals, skipped: result.skipped } : {}) });
  await logger?.close();
  clearTimeout(timer);
  timer = 0 as never; // không gửi tiến độ sau khi đã xong
  const bytes = await outbox.size().catch(() => 0);
  free();
  for (let i = 0; i < 3; i++) if (await send({ to: "bg", type: "finished", run: result, held: bytes ? { bytes } : null }).then(() => true, () => false)) break;
}

/** Chép kho sang nơi mới, đủ hết thì chuyển hẳn sang đó. */
async function runMove({ keep, log: logged, version }: Extract<ToOffscreen, { type: "move" }>) {
  const abort = new AbortController(), job: Job = { kind: "move", startedAt: Date.now(), progress: null, keep };
  current = { job, abort };
  let timer: ReturnType<typeof setTimeout> | undefined, report: MoveReport, place: Extract<ToBackground, { type: "moved" }>["place"], logger: ReturnType<typeof createLog> | undefined;
  try {
    if (version !== VERSION) throw new AppError("other", "Extension vừa có bản mới. Hãy mở chrome://extensions, bấm nút tải lại ở ZaloKeep Pro rồi chép tiếp.");
    const old = await loadPlace(), next = await loadNext(), ledger = openLedger();
    if (!old || !next) throw new AppError("no-folder", "Chưa chọn nơi lưu mới.");
    const target = placeOf(next);
    for (const p of [old, target]) if ((await p.allowed()) !== "granted") throw new AppError("permission", p.need);
    const path = `_logs/${fileStamp(job.startedAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}-move.jsonl`;
    if (logged) logger = createLog(old.open(), path, Date.now);
    const log = logger?.log ?? (() => {});
    const left = !keep && next.leave;
    if (left) job.leave = true;
    log("start", { kind: "move", keep, leave: left, version, from: old.kind, to: target.kind, sealed: [old.sealed, target.sealed] });
    const onProgress = (p: MoveProgress) => { job.move = p; timer ??= setTimeout(() => { timer = undefined; void send({ to: "bg", type: "progress", job }).catch(() => {}); }, 250); }, { signal } = abort;
    if (left) {
      const now = await loadSpot();
      if (!now || (await loadCopy()) || (await tooClose(next, now))) throw new AppError("other", "Nơi cũ không làm bản sao được, nên không để phần cũ ở lại đó được. Hãy chọn chép hết sang.");
      report = await leave({ from: old.open(signal), to: target.open(signal), where: { id: old.id, label: old.label }, ledger, log, signal, onProgress });
    } else report = await move({ from: keep ? old.whole(signal) : old.open(signal), to: target.open(signal), ledger, log, signal, skip: path, whole: keep, onProgress });
    if (report.outcome === "done" && !report.failed.length) {
      await (keep ? dropNext() : useSpot(next));
      const second = !keep && next.stay ? await loadCopy() : null;
      // Hỏng ở đây cũng không sao: lượt chép đầu tiên tự so lại hai bên
      if (second) await inherit(target.open(), await ledger.all(), openLedger("kho-chat-copy")).then(() => savePair(pairOf(target, placeOf(second)))).catch((e: unknown) => log("inherit-error", { error: messageOf(e) }));
      await ledger.clear();
      if (!keep) place = { name: target.path, always: target.kind === "local" ? null : true };
    }
  } catch (e) {
    report = { outcome: "failed", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, ...job.move, failed: [], error: { code: e instanceof AppError ? e.code : "other", message: messageOf(e) } };
  }
  logger?.log("end", { outcome: report.outcome, switched: !!place, files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, failed: report.failed.length });
  await logger?.close();
  clearTimeout(timer);
  timer = 0 as never;
  free();
  // Danh sách file hỏng chỉ để xem, không cần gửi hết
  const m = { to: "bg", type: "moved", report: { ...report, failed: report.failed.slice(0, 200) }, place } as const;
  for (let i = 0; i < 3; i++) if (await send(m).then(() => true, () => false)) break;
}

// ---- Bản sao ----

/** Lượt chép sang bản sao. Chạy song song với backup và Live mode, chỉ lúc ghi vào kho chính mới phải thay phiên nhau, xem alone; chuyển kho thì phải dừng nó trước */
interface Mirroring { state: Copying; abort: AbortController; done: Promise<void>; /** Dừng để đổi nơi lưu, không phải một lần chép hỏng */ halted?: true }
let copying: Mirroring | null = null;

/** Đang ghi bản gộp vào kho chính. Backup và Live mode đợi nó xong: thư mục trên máy không tự phát hiện được hai bên cùng ghi một file */
let mending: Promise<unknown> | null = null;
async function alone<T>(fn: () => Promise<T>): Promise<T | null> {
  await live?.done; // gói live chỉ vài giây
  if (taken || live || mending) return null;
  const p = fn();
  mending = p.catch(() => {});
  try { return await p; } finally { mending = null; }
}

const pairOf = (main: Place, copy: Place) => `${main.id} ${copy.id}`;

async function runCopy({ force, forget, clean: before, near, log: logged, version }: Extract<ToOffscreen, { type: "copy" }>, state: Copying, signal: AbortSignal): Promise<{ report: MirrorReport; cleaned?: CleanReport }> {
  let timer: ReturnType<typeof setTimeout> | undefined, logger: ReturnType<typeof createLog> | undefined, report: MirrorReport, cleaned: CleanReport | undefined;
  const not = (error: CleanReport["error"], outcome: CleanReport["outcome"] = "failed"): CleanReport => ({ outcome, before: before!, files: 0, bytes: 0, kept: 0, ...(error && { error }) });
  const none = { files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, failed: [], held: 0, left: 0, opened: 0, mended: 0, healed: 0 };
  const failed = (code: ErrorCode, message: string, side?: "main" | "copy"): MirrorReport => ({ ...none, outcome: "failed", error: { code, message, ...(side && { side }) } });
  try {
    if (version !== VERSION) throw new AppError("other", "Extension vừa có bản mới. Hãy mở chrome://extensions và bấm nút tải lại ở ZaloKeep Pro.");
    const main = await loadPlace(), spot = await loadCopy(), home = await loadSpot();
    if (!main || !spot) throw new AppError("no-folder", "Chưa chọn nơi giữ bản sao.");
    const to = placeOf(spot), closed = async (p: Place, side: "main" | "copy") => ((await p.allowed()) === "granted" ? null : failed("permission", p.need, side)), shut = (await closed(main, "main")) ?? (await closed(to, "copy"));
    if (shut) return { report: shut, ...(before && { cleaned: not(shut.error) }) };
    // Sổ của cặp nơi lưu khác thì bỏ; lượt này tự so hai bên rồi ghi lại từ đầu
    const ledger = openLedger("kho-chat-copy"), pair = pairOf(main, to);
    const fresh = (await loadPair()) !== pair;
    if (fresh) { near = undefined; await ledger.clear(); }
    if (home?.kind === "local") await signMain(main.open(), fresh).catch(() => {}); // chỉ cần khi dọn máy
    if (fresh) await savePair(pair);
    if (logged) logger = createLog(main.open(), `_logs/${fileStamp(state.startedAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}-copy.jsonl`, Date.now);
    const log = logger?.log ?? (() => {});
    log("start", { kind: "copy", force, forget, clean: before, near: !!near, version, from: main.kind, to: to.kind, sealed: [main.sealed, to.sealed] });
    const onProgress = (p: MoveProgress) => { state.progress = p; timer ??= setTimeout(() => { timer = undefined; void send({ to: "bg", type: "copying", copying: state }).catch(() => {}); }, 500); };
    report = await mirror({
      from: main.open(signal), to: to.open(signal), back: { store: main.open(), alone }, ledger, log, signal, force, forget, near: before ? undefined : near, onProgress,
    });
    if (before) {
      if (report.outcome !== "done") cleaned = not(report.error, report.outcome);
      else if (report.lost) cleaned = not({ code: "lost", message: "Bản sao vừa bị mất file. Hãy xem lại ở mục Nơi lưu trước khi dọn." });
      else if (home?.kind !== "local") cleaned = not({ code: "other", message: "Chỉ dọn được khi kho chính là thư mục trên máy." });
      else {
        state.cleaning = "now";
        cleaned = await clean({ main: main.open(), copy: to.open(signal), where: { id: to.id, label: to.label }, before, ledger, log, signal, onProgress, remove: (f) => removeMedia(home.folder, f) });
        // Kho chính vừa nhẹ đi, bản sao thì vẫn giữ đủ
        report.totalFiles -= cleaned.files; report.files -= cleaned.files; report.totalBytes -= cleaned.bytes; report.bytes -= cleaned.bytes; report.held += cleaned.files;
      }
    }
    log("end", { outcome: report.outcome, files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, failed: report.failed.length, held: report.held, left: report.left, opened: report.opened, mended: report.mended, healed: report.healed, lost: report.lost?.files, near: report.near });
  } catch (e) { report = failed(e instanceof AppError ? e.code as ErrorCode : "other", messageOf(e)); if (before) cleaned = not(report.error); }
  await logger?.close();
  clearTimeout(timer);
  timer = 0 as never; // không gửi tiến độ sau khi đã xong
  return { report, cleaned };
}
function startCopy(m: Extract<ToOffscreen, { type: "copy" }>) {
  if (copying) return;
  const abort = new AbortController(), state: Copying = { startedAt: Date.now(), progress: null, ...(m.clean && { cleaning: true }) }, mine: Mirroring = { state, abort, done: Promise.resolve() };
  copying = mine;
  mine.done = runCopy(m, state, abort.signal).then(async ({ report, cleaned }) => {
    copying = null;
    if (!mine.halted) for (let i = 0; i < 3; i++) if (await send({ to: "bg", type: "copied", report: { ...report, failed: report.failed.slice(0, 50) }, cleaned }).then(() => true, () => false)) break;
  });
}
/** Dừng mọi việc nền đang dùng nơi lưu cũ */
async function haltCopy() {
  const all = [copying, gathering].filter((x) => x !== null);
  for (const x of all) { x.halted = true; x.abort.abort(); }
  for (const x of all) await x.done;
}

// ---- Chữ của tin cũ, để tìm ----

/** Lập gói chữ của phần cũ, xem library/gather.ts. Chỉ ghi vào _index nên chạy song song được với mọi việc khác, trừ chuyển kho */
interface Gathering { state: Wording; abort: AbortController; done: Promise<void>; halted?: true }
let gathering: Gathering | null = null;
async function runWords({ check, log: logged, version }: Extract<ToOffscreen, { type: "words" }>, state: Wording, signal: AbortSignal): Promise<GatherReport> {
  let timer: ReturnType<typeof setTimeout> | undefined, logger: ReturnType<typeof createLog> | undefined, report: GatherReport;
  try {
    if (version !== VERSION) throw new AppError("other", "Extension vừa có bản mới. Hãy mở chrome://extensions và bấm nút tải lại ở ZaloKeep Pro.");
    const main = await loadPlace();
    if (!main) throw new AppError("no-folder", "Chưa chọn nơi lưu backup.");
    if ((await main.allowed()) !== "granted") throw new AppError("permission", main.need);
    const path = `_logs/${fileStamp(state.startedAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}-words.jsonl`;
    report = await gather({
      store: main.whole(signal), cache: await openCache(), signal, check,
      log: (event, data) => { if (logged) (logger ??= createLog(main.open(), path, Date.now)).log(event, data); }, // không có gì phải làm thì không có file nhật ký
      onProgress: (p) => { state.progress = p; timer ??= setTimeout(() => { timer = undefined; void send({ to: "bg", type: "wording", wording: state }).catch(() => {}); }, 500); },
      onMonth: (account, month) => void chrome.runtime.sendMessage<ToPages>({ to: "pages", type: "words", account, month }).catch(() => {}),
    });
  } catch (e) { report = { outcome: "failed", packs: 0, kept: 0, read: 0, bad: 0, error: { code: e instanceof AppError ? e.code : "other", message: messageOf(e) } }; }
  logger?.log("end", { ...report });
  await logger?.close();
  clearTimeout(timer);
  timer = 0 as never; // không gửi tiến độ sau khi đã xong
  return report;
}
function startWords(m: Extract<ToOffscreen, { type: "words" }>) {
  if (gathering) return;
  const abort = new AbortController(), state: Wording = { startedAt: Date.now(), progress: null }, mine: Gathering = { state, abort, done: Promise.resolve() };
  gathering = mine;
  mine.done = runWords(m, state, abort.signal).then(async (report) => {
    gathering = null;
    if (!mine.halted) for (let i = 0; i < 3; i++) if (await send({ to: "bg", type: "worded", report }).then(() => true, () => false)) break;
  });
}

async function haltLive() { live?.abort.abort(); wake(); await live?.done; }
/** Xong lượt thì sẵn sàng nhận lượt sau: Live mode giữ trang này mở. Phải gọi trước khi báo xong. */
function free() { current = null; taken = false; skipped = -1; }
async function begin(fn: () => Promise<void>) {
  if (taken) return;
  taken = true;
  await haltLive();
  await mending;
  await fn();
}

// ---- Live mode: ghi từng gói nhỏ ----

/** Nhớ giữa các gói: ảnh đại diện của ai đã xét, ảnh nào vừa tải hỏng. Đổi tài khoản, kho hoặc sang ngày mới thì bỏ */
let kept = { who: "", met: new Set<string>(), tired: new Map() as Tired, until: 0 };
/** Nửa giờ một file nhật ký, hôm sau ghi đè, như lượt lặp lại */
let diary: { name: string; logger: ReturnType<typeof createLog>; lines: number } | null = null;
const LINES = 3000;
async function closeDiary() { const d = diary; diary = null; await d?.logger.close(); }

async function runLive({ target, account, batch, settings, rules, version }: Extract<ToOffscreen, { type: "live" }>, signal: AbortSignal): Promise<LiveReply> {
  const picked = Object.keys(batch.since), out: BatchResult = { done: [], again: [], blocked: [], saved: 0 }, accountId = account.id, now = Date.now();
  // Báo thẳng cho Thư viện, không qua service worker, vì nó có thể vừa bị tắt
  const tell = (dir: string) => void chrome.runtime.sendMessage<ToPages>({ to: "pages", type: "saved", account: accountId, dir }).catch(() => {});
  try {
    if (version !== VERSION) throw new AppError("other", "Extension vừa có bản mới. Hãy mở chrome://extensions và bấm nút tải lại ở ZaloKeep Pro.");
    const place = await loadPlace();
    if (!place) throw new AppError("no-folder", "Chưa chọn nơi lưu backup.");
    if ((await place.allowed()) !== "granted") throw new AppError("permission", place.need);
    const calm = place.whole(), who = `${place.id} ${accountId} ${new Date(now).toDateString()}`, name = `live-${slotName(now).slice(-4)}`;
    if (kept.who !== who) kept = { who, met: new Set(), tired: new Map(), until: 0 };
    if (now > kept.until) { kept.tired.clear(); kept.until = now + 600_000; }
    if (diary && (diary.name !== `${who} ${name}` || !settings.log)) await closeDiary();
    if (settings.log && !diary) {
      diary = { name: `${who} ${name}`, logger: createLog(calm, `_logs/${name}.jsonl`, Date.now, 60_000), lines: 0 };
      diary.logger.log("start", { at: isoLocal(now, Intl.DateTimeFormat().resolvedOptions().timeZone), kind: "live", version, place: place.kind });
    }
    const book = diary, log = (event: string, data?: Record<string, unknown>) => { if (book && book.lines++ < LINES) book.logger.log(event, data); };

    const report = await backup({
      zalo: { ...zaloOf(target, account), conversations: () => call(target, "conversations", { accountId, ...(!batch.order && { only: picked }) }), reacted: async () => batch.reacted },
      store: place.whole(signal, true), closing: calm, log, tired: kept.tired, fetchMedia: (url, max, stop = signal) => fetchMedia(url, max, stop), settings: lighter(settings), rules, now: Date.now, onProgress: () => {}, signal, pause,
    }, "live", { part: { since: batch.since, order: batch.order, met: kept.met, note: (key, r) => {
      (r.blocked ? out.blocked : r.again ? out.again : out.done).push(key);
      if (!r.dir) return;
      out.saved++;
      tell(r.dir);
    } } });
    if (out.saved || batch.order) tell("");
    if (report.outcome === "failed") out.error = report.error;
    // Cuộc Zalo không còn nữa thì không ai nhắc tới, nhưng cũng là đã xong
    if (report.outcome === "done") { const known = new Set([...out.done, ...out.again, ...out.blocked]); out.done.push(...picked.filter((k) => !known.has(k))); }
    log("batch", { ms: Date.now() - now, asked: picked.length, saved: out.saved, again: out.again.length, outcome: report.outcome, error: report.error?.code });
  } catch (e) {
    out.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) };
  }
  return out;
}

chrome.runtime.onMessage.addListener((m: ToOffscreen, _sender, reply) => {
  if (m?.to !== "offscreen") return;
  if (m.type === "live") {
    if (taken || live || mending) { reply({ busy: true, done: [], again: [], blocked: [], saved: 0 } satisfies LiveReply); return; }
    const abort = new AbortController(), done = runLive(m, abort.signal);
    live = { abort, done };
    void done.then((r) => { live = null; reply(r); });
    return true;
  }
  if (m.type === "rest") { void haltLive().then(closeDiary).then(() => reply(true), () => reply(false)); return true; }
  if (m.type === "running") { reply(taken); return; }
  if (m.type === "mirroring") { reply(!!copying); return; }
  if (m.type === "gathering") { reply(!!gathering); return; }
  if (m.type === "copy-halt") { void haltCopy().then(() => reply(true), () => reply(false)); return true; }
  if (m.type === "copy") startCopy(m);
  if (m.type === "copy-stop" && copying) { copying.state.stopping = true; copying.abort.abort(); void send({ to: "bg", type: "copying", copying: copying.state }).catch(() => {}); }
  if (m.type === "words") startWords(m);
  if (m.type === "words-stop" && gathering) { gathering.state.stopping = true; gathering.abort.abort(); void send({ to: "bg", type: "wording", wording: gathering.state }).catch(() => {}); }
  if (m.type === "start") void begin(() => run(m));
  if (m.type === "move") void begin(async () => { await haltCopy(); await runMove(m); });
  if (m.type === "stop" && current) { current.job.stopping = true; current.abort.abort(); wake(); void send({ to: "bg", type: "progress", job: current.job }).catch(() => {}); }
  if (m.type === "skip" && current?.job.progress) { skipped = current.job.progress.done; wake(); }
  reply(true);
});
