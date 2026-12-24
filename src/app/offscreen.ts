/** Trang ẩn chạy lượt backup. Ở đây chỉ có chrome.runtime và IndexedDB, không có chrome.storage. */
import { fileStamp, isoLocal } from "../core/day.ts";
import { AppError, messageOf, type ErrorCode } from "../core/errors.ts";
import { firstDay, slotName } from "../core/schedule.ts";
import { backup } from "../engine/backup.ts";
import { flush } from "../engine/flush.ts";
import { createLog } from "../engine/log.ts";
import { fetchMedia } from "../engine/fetch.ts";
import { move, type MoveReport } from "../engine/move.ts";
import type { Mark, Progress, ZaloSource } from "../engine/types.ts";
import { openCache } from "../library/cache.ts";
import type { Saved } from "../library/library.ts";
import { Outbox } from "../storage/outbox.ts";
import { openLedger } from "../storage/ledger.ts";
import { loadNext, loadPlace, placeOf, useSpot } from "../storage/place.ts";
import type { Store } from "../storage/store.ts";
import type { Command, Commands, Reply, Target } from "../zalo/protocol.ts";
import { send, VERSION, type Connected, type Job, type LastRun, type ToBackground, type ToOffscreen } from "./messages.ts";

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
    const main = place.open(abort.signal), calm = place.open(); // calm: vẫn ghi được sau khi bấm Dừng
    const trouble = (await place.allowed()) !== "granted" ? new AppError("permission", place.need) : await main.list("").then(() => null, (e: AppError) => e);
    // Lượt tự chạy thì không có ai để hỏi: cứ lấy tin và ảnh về giữ tạm, trước khi chúng hết hạn
    if (trouble && kind !== "daily") throw trouble;
    let store: Store = trouble ? outbox : main, why = trouble?.message;

    // Nằm ở gốc, vì lúc này chưa biết tài khoản nào
    if (settings.log) logger = createLog(trouble ? outbox : calm, `_logs/${name ?? fileStamp(job.startedAt, tz)}-${kind}.jsonl`, Date.now);
    const log = logger?.log ?? (() => {});
    log("start", { at: isoLocal(job.startedAt, tz), kind, version, days: only?.days, reach, place: place.kind, browser: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0], platform: navigator.platform, held: trouble?.code, settings });

    if (!trouble && (await outbox.keys()).length) log("flush", await flush({ held: outbox, store, markdown: settings.markdown, now: Date.now, signal: abort.signal, log }));

    const c = await send<Connected | null>({ to: "bg", type: "connect", wake: kind === "daily" || kind === "all" });
    if (!c) throw new AppError("other", "Extension không phản hồi. Hãy thử lại.");
    if (!c.ok) throw new AppError(c.code === "retry" ? "silent" : c.code, c.error);
    const { target, account } = c.value;
    const accountId = account.id;
    const health = await call(target, "health", {}).catch((e): Record<string, unknown> => ({ error: messageOf(e) }));
    log("connected", { customised: Object.keys(rules[accountId] ?? {}).length, where: target === "panel" ? "panel" : "tab", zalo: health });
    if (kind === "daily" || kind === "all") { await settle(target, accountId, abort.signal); log("settled"); }

    const zalo: ZaloSource = {
      account: async () => account,
      conversations: () => call(target, "conversations", { accountId }),
      messages: (key, from, to) => call(target, "messages", { accountId, key, from, to }),
      oldest: (key) => call(target, "oldest", { accountId, key }),
      older: (key: string, before: Mark | null) => call(target, "older", { accountId, key, before }),
      reacted: () => call(target, "reacted", { accountId }),
      reactions: (key, after) => call(target, "reactions", { accountId, key, after }),
      folders: () => call(target, "folders", { accountId }),
      avatars: (people, groups) => call(target, "avatars", { accountId, people, groups }),
      saved: (key, from, to) => call(target, "saved", { accountId, key, from, to }),
    };
    const limits = kind === "daily" ? { ...settings, maxMB: { ...settings.maxMB, video: Math.min(settings.maxMB.video, settings.daily.videoMB) } } : settings;
    // Phần giữ tạm không cần ảnh đại diện: ảnh đó không hết hạn, và chưa biết kho đã có những ảnh nào
    const once = (to: Store) => backup({ zalo: to === main ? zalo : { ...zalo, avatars: undefined }, known: () => peopleSeen(accountId), store: to, closing: to === main ? calm : to, log, fetchMedia: (url, max) => fetchMedia(url, max, abort.signal), settings: limits, rules: rules[accountId] ?? {}, now: Date.now, onProgress, signal: abort.signal, pause, skip: () => skipped === job.progress?.done }, kind, { only, reach, name, ...(kind === "daily" && { sinceOf: (today: string) => firstDay(today, closed[accountId]) }) });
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
  for (let i = 0; i < 3; i++) if (await send({ to: "bg", type: "finished", run: result, held: bytes ? { bytes } : null }).then(() => true, () => false)) break;
}

/** Chép kho sang nơi mới, đủ hết thì chuyển hẳn sang đó. */
async function runMove({ log: logged, version }: Extract<ToOffscreen, { type: "move" }>) {
  const abort = new AbortController(), job: Job = { kind: "move", startedAt: Date.now(), progress: null };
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
    log("start", { kind: "move", version, from: old.kind, to: target.kind });
    report = await move({
      from: old.open(abort.signal), to: target.open(abort.signal), ledger, log, signal: abort.signal, skip: path,
      onProgress: (p) => { job.move = p; timer ??= setTimeout(() => { timer = undefined; void send({ to: "bg", type: "progress", job }).catch(() => {}); }, 250); },
    });
    if (report.outcome === "done" && !report.failed.length) {
      await useSpot(next);
      await ledger.clear();
      place = { name: target.path, always: target.kind === "local" ? null : true };
    }
  } catch (e) {
    report = { outcome: "failed", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, ...job.move, failed: [], error: { code: e instanceof AppError ? e.code : "other", message: messageOf(e) } };
  }
  logger?.log("end", { outcome: report.outcome, switched: !!place, files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, failed: report.failed.length });
  await logger?.close();
  clearTimeout(timer);
  timer = 0 as never;
  // Danh sách file hỏng chỉ để xem, không cần gửi hết
  const m = { to: "bg", type: "moved", report: { ...report, failed: report.failed.slice(0, 200) }, place } as const;
  for (let i = 0; i < 3; i++) if (await send(m).then(() => true, () => false)) break;
}

chrome.runtime.onMessage.addListener((m: ToOffscreen, _sender, reply) => {
  if (m?.to !== "offscreen") return;
  if (m.type === "start" && !current) void run(m);
  if (m.type === "move" && !current) void runMove(m);
  if (m.type === "stop" && current) { current.job.stopping = true; current.abort.abort(); wake(); void send({ to: "bg", type: "progress", job: current.job }).catch(() => {}); }
  if (m.type === "skip" && current?.job.progress) { skipped = current.job.progress.done; wake(); }
  reply(true);
});
