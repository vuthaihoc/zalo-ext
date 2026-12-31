import { withContext } from "../core/context.ts";
import { addDays, dayOf, fileStamp, isoLocal, startOfDay } from "../core/day.ts";
import { AppError, messageOf } from "../core/errors.ts";
import { embed, sniff } from "../core/image/embed.ts";
import { lanes, slots, type Slots } from "../core/lanes.ts";
import { merge } from "../core/merge.ts";
import { gather, withReactions } from "../core/reactions.ts";
import { cleanFileName, convDir, convKey, mediaPath } from "../core/naming.ts";
import { normalize } from "../core/normalize.ts";
import { CONTENT, resolveRule, savesNothing, type Rule } from "../core/rules.ts";
import type { Account, Bytes, ConversationInfo, DayFile, Folders, HistoryEnd, Kept, Media, Message, ZaloConversation, ZaloMessage, ZaloReacted } from "../core/types.ts";
import { isAway } from "../storage/reach.ts";
import { readJson, StoreError, writeJson, type Store } from "../storage/store.ts";
import { again, conversationDirs, FATAL, hasFailed, saveFolders, statsOf, TIMEZONE, TRIES, updateIndex, updateInfo, writeDay, type ArchiveInfo } from "./archive.ts";
import { cardSaver } from "./cards.ts";
import { faceSaver } from "./faces.ts";
import { stickerSaver } from "./stickers.ts";
import { Breaker, walkBack } from "./history.ts";
import { hostOf } from "./log.ts";
import { MediaError, type Deps, type Only, type Part, type Progress, type Reach, type RunKind, type RunReport, type Settings, type ZaloSource } from "./types.ts";

/** Làm cùng lúc: bao nhiêu cuộc trò chuyện, bao nhiêu ngày của một cuộc, bao nhiêu ảnh và tệp của cả lượt, và bao nhiêu lần đọc ghi kho của cả lượt */
const CONVERSATIONS = 6, DAYS = 4, MEDIA = 6, CALLS = 6;
const MB = 1024 * 1024;

export interface Options { sinceOf?: (today: string) => string; only?: Only; /** Bắt buộc khi kind là "all" */ reach?: Reach; /** Tên file báo cáo, mặc định theo giờ bắt đầu */ name?: string; /** Bắt buộc khi kind là "live" */ part?: Part }

/**
 * Backup từ ngày `sinceOf` (mặc định là hôm nay) đến hôm nay, hoặc lùi hết tin cũ khi kind là "all": đọc tin của mọi cuộc trò chuyện từ kho trên máy của Zalo, gộp vào bản đã lưu.
 * Chạy lại bao nhiêu lần cũng được. Mất kho lưu trữ hoặc mất Zalo (AppError) thì dừng cả lượt; lỗi của một cuộc trò chuyện thì ghi lại và đi tiếp.
 */
export async function backup(given: Deps, kind: RunKind = "today", { sinceOf = (today) => today, only, reach, name, part }: Options = {}): Promise<RunReport> {
  const { deps, halt, lost } = together(given), { zalo, store, now } = deps, { signal } = given;
  const account = await zalo.account();
  if (!/^\w+$/.test(account.id)) throw new Error("Mã tài khoản Zalo không hợp lệ.");
  const root = `${account.id}/`;
  const started = now();

  // Dùng kho vẫn mở sau khi bấm Dừng: bấm Dừng trước cả lúc này thì vẫn là dừng, không phải lỗi
  const calm = deps.closing ?? store;
  let archive = await readJson<ArchiveInfo>(calm, `${root}backup.json`);
  if (!archive) {
    archive = { schema: "khochat/archive@1", accountId: account.id, timezone: TIMEZONE, createdAt: isoLocal(started, TIMEZONE) };
    await writeJson(calm, `${root}backup.json`, archive);
  }
  const tz = archive.timezone;
  const day = dayOf(started, tz);
  const since = only ? addDays(day, 1 - only.days) : sinceOf(day);

  const report: RunReport = {
    schema: "khochat/run@1", kind, since, day, startedAt: isoLocal(started, tz), finishedAt: "", account, outcome: "done",
    totals: { conversations: 0, messages: 0, newMessages: 0, images: 0, files: 0 },
    skipped: { off: 0, blocked: 0, e2ee: 0, selfDestruct: 0, media: 0 }, incomplete: [], mediaFailed: [], errors: [], ...(only && { only }), ...(reach && { reached: [] }),
  };
  const infos: ConversationInfo[] = [];

  try {
    let dirs = await conversationDirs(store, root), listed = now();
    /** Lượt dài hàng giờ thì máy khác có thể vừa tạo thư mục cho cuộc này */
    const dirOf = async (key: string) => { if (!dirs.has(key) && now() - listed > 600_000) { dirs = await conversationDirs(store, root); listed = now(); } return dirs.get(key); };
    const all = await zalo.conversations();
    const extra = <T,>(what: string, p: Promise<T> | undefined) => (p ?? Promise.resolve(undefined)).catch((e) => { deps.log("extra-error", { what, error: messageOf(e) }); return undefined; });
    if (!part || part.order) await saveOrder(deps, root, all, isoLocal(started, tz), extra);
    // Lấy mốc trước khi đọc tin: lượt thích tới sau mốc này để lượt sau
    const reacted = await extra("reacted", zalo.reacted?.());
    // Bấm riêng một cuộc thì lưu kể cả khi nó đang tắt; loại nội dung vẫn theo lựa chọn của cuộc đó
    const ruleOf = (c: ZaloConversation) => ({ ...resolveRule(deps.settings.base, deps.rules[convKey(c.type, c.id)]), ...(only && { on: true }) });
    const asked = part ? all.filter((c) => part.since[c.key]) : only ? all.filter((c) => convKey(c.type, c.id) === only.key)
      : reach ? all.filter((c) => reach.scope === "all" || (c.type === "group") === (reach.scope === "group")).sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0)) : all;
    const breaker = new Breaker();
    if (only && !asked.length) throw new Error("Zalo không còn cuộc trò chuyện này.");
    const list = asked.filter((c) => !savesNothing(ruleOf(c)));
    report.skipped.off = asked.length - list.length;
    deps.log("conversations", { total: all.length, off: report.skipped.off, blocked: list.filter((c) => c.blocked).length, unnamed: list.filter((c) => !c.name).length });
    const faces = faceSaver(deps, root, day, () => isoLocal(now(), tz), part?.met), stickers = stickerSaver(deps, root, day, () => isoLocal(now(), tz), part?.met), shown = list.filter((c) => !c.blocked), seen = new Set<string>();
    await faces({ people: [account.id, ...shown.filter((c) => c.type !== "group").map((c) => c.id)], groups: shown.filter((c) => c.type === "group").map((c) => c.id) }, !only && !part);
    const progress: Progress = { done: 0, total: list.length, current: "", messages: 0, images: 0, files: 0 }, media = slots(MEDIA), cards = cardSaver(deps, root, media);
    /** Lấy danh sách ra trước rồi mới lưu, vì trong lúc lưu các cuộc khác vẫn thêm người vào */
    const saveSeen = async () => { const people = [...seen]; seen.clear(); await faces({ people, groups: [] }); };
    if (shown.length > 1) await store.peek?.(shown.flatMap((c) => { const dir = dirs.get(convKey(c.type, c.id)); return dir ? [`${root}conversations/${dir}`] : []; }));

    // Lùi về tin cũ thì từng cuộc một: phải hỏi máy chủ Zalo và giãn nhịp như người cuộn tay
    await lanes(reach ? 1 : CONVERSATIONS, list, async (conv) => {
      if (deps.signal.aborted) return;
      progress.current = conv.name ?? "";
      deps.onProgress({ ...progress });
      try {
        if (conv.blocked) { report.skipped.blocked++; part?.note(conv.key, { blocked: true }); }
        else {
          const job: Job = { deps, account, root, tz, day, conv, rule: ruleOf(conv), dir: await dirOf(convKey(conv.type, conv.id)), info: null, low: addDays(day, 1), counted: false, wrote: false, seen, stickers, cards, media, report, progress };
          const saved = await again(() => (reach ? backupHistory(job, reach.since, breaker) : backupRecent(job, part?.since[conv.key] ?? since, !part)));
          const info = (await again(() => lateReactions(job, reacted?.[conv.key] ?? 0))) ?? saved;
          const { away } = job;
          if (away?.days.size && !deps.signal.aborted) report.errors.push({ conversation: job.info?.name ?? conv.name ?? conv.id, message: `Còn ${away.days.size} ngày chưa ghi được, lần backup sau thử lại. Phần cũ của những ngày đó ${away.why.replace(/^Đ/, "đ")}` });
          if (info && (!part || part.order || job.wrote)) infos.push(info);
          if (!deps.signal.aborted) part?.note(conv.key, { ...(job.wrote && { dir: job.info?.dir ?? job.dir }), ...((away?.days.size || report.incomplete.some((x) => x.id === conv.id)) && { again: true }) });
          // Lùi về tin cũ có khi chạy nhiều giờ rồi bị dừng, nên lưu dần
          if (reach || seen.size >= 200) { await saveSeen(); await stickers.save(); }
        }
      } catch (e) {
        if (e instanceof AppError && FATAL.has(e.code)) return halt(e);
        if (!deps.signal.aborted) { report.errors.push({ conversation: conv.name ?? conv.id, message: messageOf(e) }); part?.note(conv.key, { again: true }); }
        deps.log("conversation-error", { conv: convKey(conv.type, conv.id), error: messageOf(e), stack: e instanceof Error ? e.stack : undefined });
      }
      progress.done++;
      delete progress.back;
      deps.onProgress({ ...progress });
    });
    const why = lost();
    if (why && !signal.aborted) throw why;
    await saveSeen();
    await stickers.save(!only && !part);
    if (signal.aborted) report.outcome = "stopped";
    deps.onProgress({ ...progress, current: "" });
  } catch (e) {
    if (signal.aborted) report.outcome = "stopped";
    else { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; }
    deps.log("failed", { ...report.error, stopped: signal.aborted || undefined, stack: e instanceof Error ? e.stack : undefined });
  }

  report.finishedAt = isoLocal(now(), tz);
  if (report.reached) report.since = report.reached.reduce((a, r) => (r.from && r.from < a ? r.from : a), day);
  try {
    const store = deps.closing ?? deps.store;
    if (infos.length) await updateIndex(store, root, infos, report.finishedAt);
    if (!part) await writeJson(store, `${root}_runs/${name ?? report.startedAt.slice(0, 19).replaceAll(":", "")}-${kind}.json`, report);
  } catch (e) {
    // Mục lục dựng lại được từ các file info.json, nhưng vẫn phải báo
    if (report.outcome !== "failed") { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; }
  }
  return report;
}

/**
 * Để nhiều cuộc cùng chạy mà không dồn dập: Zalo vẫn được hỏi từng câu một, kho thì có hạn số lần đọc ghi cùng lúc.
 * Mất kho hoặc mất Zalo thì `halt` cho mọi cuộc đang dở dừng lại; `lost` là lý do.
 */
function together(given: Deps) {
  const stop = new AbortController(), ask = slots(1), call = slots(CALLS), signal = AbortSignal.any([given.signal, stop.signal]);
  let why: AppError | undefined;
  const halt = (e: AppError) => { why ??= e; stop.abort(); };
  const s = given.store, to = <T,>(fn: () => Promise<T>) => call(fn).catch((e) => { if (e instanceof AppError && FATAL.has(e.code)) halt(e); throw e; });
  const store: Store = {
    read: (p) => to(() => s.read(p)), write: (p, d) => to(() => s.write(p, d)), list: (d) => to(() => s.list(d)),
    ...(s.has && { has: (p: string) => to(() => s.has!(p)) }), ...(s.peek && { peek: (d: string[]) => to(() => s.peek!(d)) }),
  };
  const zalo = Object.fromEntries(Object.entries(given.zalo).map(([k, fn]) => [k, fn && ((...a: unknown[]) => ask(() => (fn as (...a: unknown[]) => Promise<unknown>).apply(given.zalo, a)))])) as unknown as ZaloSource;
  const deps: Deps = { ...given, signal, store, zalo, fetchMedia: (url, max) => given.fetchMedia(url, max, signal) };
  return { deps, halt, lost: () => why };
}

interface Job {
  deps: Deps; account: Account; root: string; tz: string; /** Hôm nay */ day: string;
  conv: ZaloConversation; rule: Rule; /** Có khi cuộc này đã có thư mục trong kho */ dir: string | undefined; /** Bản mới nhất của info.json mà lượt này biết */ info: ConversationInfo | null; /** Đã đọc lại mọi ngày từ đây tới nay */ low: string; /** Những ngày có tin mới mà phần cũ nằm ở bản sao đang không vào được: chưa ghi, vì ghi thì thành một bản thiếu */ away?: { days: Set<string>; why: string }; counted: boolean; /** Đã ghi lại info.json, nghĩa là cuộc này có gì đó mới */ wrote: boolean; /** Những người có trong các ngày đã đọc, để lưu ảnh đại diện */ seen: Set<string>; stickers: ReturnType<typeof stickerSaver>; cards: ReturnType<typeof cardSaver>; /** Chỗ tải ảnh và tệp, dùng chung cho cả lượt */ media: Slots; report: RunReport; progress: Progress;
}

interface Got { raw: number; missing: boolean; newest: number }
/** Tin mỗi lần đọc nên nằm quanh khoảng này: đọc cả nhóm lớn một lượt sẽ quá cỡ tin nhắn giữa các phần của extension. */
const BATCH = { few: 300, many: 2000 };

const saveInfo = async (job: Job, info: ConversationInfo) => { await writeJson(job.deps.store, `${job.root}conversations/${info.dir}/info.json`, info); job.wrote = true; };

/** Lưu lùi dần từng đoạn ngày, từ hôm nay. `top`: đã lưu từ ngày này trở đi. `gap`: Zalo báo có tin mới hơn mọi tin đọc được. `newest`: ngày của tin mới nhất đọc được. */
function sweeper(job: Job) {
  const { deps, conv, tz, day: today } = job;
  const s = {
    top: addDays(today, 1), gap: false, newest: null as string | null, info: null as ConversationInfo | null,
    async down(from: string, verified: boolean) {
      for (let days = 7; s.top > from && !deps.signal.aborted;) {
        const until = addDays(s.top, -1), start = addDays(s.top, -days) > from ? addDays(s.top, -days) : from;
        const got: Got = { raw: 0, missing: false, newest: 0 };
        s.info = (await saveSpan(job, start, until, verified, got)) ?? s.info;
        if (deps.signal.aborted) return;
        // Chỉ để Zalo bớt giữ tin trong bộ nhớ, hỏng thì không sao
        await deps.zalo.saved?.(conv.key, startOfDay(start, tz), startOfDay(s.top, tz)).catch(() => {});
        if (got.missing) s.gap = true;
        if (got.newest) s.newest ??= dayOf(got.newest, tz);
        s.top = start;
        if (start < job.low) job.low = start;
        days = got.raw > BATCH.many ? Math.max(1, Math.floor(days / 2)) : got.raw < BATCH.few ? Math.min(366, days * 2) : days;
      }
    },
  };
  return s;
}

/** Mục Khác, ghim và nhãn Phân loại, để Thư viện xếp được như trong Zalo. Hỏng thì thôi, tin nhắn mới là chính. */
async function saveOrder(deps: Deps, root: string, all: ZaloConversation[], at: string, extra: <T>(what: string, p: Promise<T> | undefined) => Promise<T | undefined>) {
  const f = await extra("folders", deps.zalo.folders?.());
  if (!f) return;
  const names = new Map(all.map((c) => [c.key, convKey(c.type, c.id)])), keys = (list: string[]) => [...new Set(list.flatMap((k) => names.get(k) ?? []))];
  const next: Folders = { schema: "khochat/folders@1", updatedAt: at, other: f.other && keys(f.other).sort(), pinned: f.pinned && keys(f.pinned), labels: f.labels && f.labels.map(({ keys: k, ...l }) => ({ ...l, conversations: keys(k).sort() })) };
  await saveFolders(deps.store, root, next).catch((e) => { if (e instanceof AppError && FATAL.has(e.code)) throw e; deps.log("extra-error", { what: "folders", error: messageOf(e) }); });
}

const HOUR = 3_600_000;
/**
 * Lượt thích tới sau, cho tin của những ngày không đọc lại trong lượt này. `latest`: lượt thích mới nhất Zalo có của cuộc này.
 * Lần đầu thì ghi cho mọi tin đã lưu mà Zalo còn nhớ lượt thích.
 */
async function lateReactions(job: Job, latest: number): Promise<ConversationInfo | null> {
  const { deps, tz } = job, { store, signal } = deps;
  if (!deps.zalo.reactions || !job.dir || !job.info || latest <= (job.info.reactedAt ?? 0) || signal.aborted) return null;
  const path = `${job.root}conversations/${job.dir}`, old = await readJson<ConversationInfo>(store, `${path}/info.json`);
  if (!old) return null;
  // Zalo nhận bù lượt thích không theo thứ tự, nên lùi thêm một chút
  const todo = new Map<string, ZaloReacted[]>(), files: DayFile[] = [];
  for (let after = Math.max(0, (old.reactedAt ?? 0) - HOUR), more = true; more && !signal.aborted;) {
    const r = await deps.zalo.reactions(job.conv.key, after).catch((e) => { deps.log("extra-error", { what: "reactions", error: messageOf(e) }); return null; });
    if (!r) return null; // chưa ghi mốc nên lượt sau thử lại
    for (const x of r.list) {
      // Mã phía người gửi là giờ gửi theo máy họ, nên có thể lệch sang ngày bên cạnh
      const sent = Number(x.cliMsgId), day = sent > 0 && sent < 1e14 ? dayOf(sent, tz) : null;
      if (day && day < job.low) for (const d of [day, addDays(day, -1), addDays(day, 1)]) if (old.days[d]) { todo.set(d, [...(todo.get(d) ?? []), x]); }
    }
    more = r.more && r.upTo > after;
    after = r.upTo;
  }
  const found = new Set<string>();
  let away = false; // ngày nằm ở bản sao đang không vào được: để lượt sau
  // Ngày đúng xét trước, ngày bên cạnh chỉ phải mở khi còn tin chưa thấy
  for (const own of [true, false]) for (const [day, list] of [...todo].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (signal.aborted) break;
    const mine = list.filter((x) => (dayOf(Number(x.cliMsgId), tz) === day) === own && !found.has(x.id));
    if (!mine.length) continue;
    const file = `${path}/${day.slice(0, 4)}/${day}`, saved = await readJson<DayFile>(store, `${file}.json`).catch((e: unknown) => { if (!isAway(e)) throw e; away = true; return null; });
    if (!saved) continue;
    for (const uid of Object.keys(saved.participants)) job.seen.add(uid);
    const by = new Map(mine.map((x) => [x.id, x])), participants = { ...saved.participants };
    const messages = saved.messages.map((m) => {
      const x = by.get(m.id);
      if (!x) return m;
      found.add(m.id);
      for (const r of x.reactions) if (r.name && r.uid !== job.account.id) participants[r.uid] = { name: r.name };
      return withReactions(m, gather(x.reactions, (uid) => (uid === "0" ? job.account.id : uid)));
    });
    const next: DayFile = { ...saved, participants, messages, updatedAt: isoLocal(deps.now(), tz) };
    // Lần trước ghi được file mà chưa kịp ghi info.json thì nay phải ghi bù, để Thư viện biết mà đọc lại
    await job.stickers.learn(messages);
    if ((await writeDay(store, file, saved, next, deps.settings.markdown, job.stickers.label)) || old.days[day]!.at !== next.updatedAt) files.push(next);
  }
  const info: ConversationInfo = { ...updateInfo(old, { conv: job.conv, name: old.name, dir: old.dir, today: job.day, files: files.sort((a, b) => (a.date < b.date ? -1 : 1)), covered: [] }), ...(!signal.aborted && !away && { reactedAt: latest }) };
  await saveInfo(job, info);
  deps.log("reactions", { conv: convKey(job.conv.type, job.conv.id), asked: todo.size, found: found.size, days: files.length });
  return (job.info = info);
}

/** Thử lại ảnh, tệp lần trước tải hỏng ở những ngày nằm trước khoảng vừa đọc. */
async function retryFailed(job: Job, before: string): Promise<ConversationInfo | null> {
  let info: ConversationInfo | null = null;
  for (const day of Object.entries(job.info?.days ?? {}).filter(([d, x]) => x.pending && d < before).map(([d]) => d)) {
    if (job.deps.signal.aborted) break;
    info = (await saveSpan(job, day, day)) ?? info;
  }
  return info;
}

async function backupRecent(job: Job, since: string, retry = true): Promise<ConversationInfo | null> {
  const s = sweeper(job);
  await s.down(since, false);
  let info = (retry ? await retryFailed(job, since) : null) ?? s.info;
  if (info && job.rule.messages && !s.gap && !job.away?.days.size && !job.deps.signal.aborted) {
    // Đoạn không ai nhắn cũng là đã quét. Đo trên tài khoản thật: Zalo Web chỉ chắc chắn giữ đủ tin của khoảng một tuần gần nhất
    const next = updateInfo(info, { conv: job.conv, name: info.name, dir: info.dir, today: job.day, files: [], covered: [{ from: since > week(job.day) ? since : week(job.day), to: job.day }] });
    if (JSON.stringify(next) !== JSON.stringify(info)) await saveInfo(job, info = next);
  }
  return info;
}
const week = (today: string) => addDays(today, -7);

const keptNow = (rule: Rule, s: Settings) => ({ ...Object.fromEntries(CONTENT.map((c) => [c, rule[c]])), maxMB: { ...s.maxMB } }) as unknown as Kept;
const covers = (old: Kept | undefined, now: Kept) => !!old && CONTENT.every((c) => !now[c] || old[c]) && (["video", "file"] as const).every((c) => !now[c] || old.maxMB[c] >= now.maxMB[c]);
const both = (a: Kept, b: Kept) => ({ ...Object.fromEntries(CONTENT.map((c) => [c, a[c] && b[c]])), maxMB: { video: Math.min(a.maxMB.video, b.maxMB.video), file: Math.min(a.maxMB.file, b.maxMB.file) } }) as unknown as Kept;

/** Lùi về tin cũ nhất có thể rồi lưu hết. Lần sau chỉ lấy phần mới, nếu lần trước đã lùi đủ xa và lưu đủ loại nội dung. */
async function backupHistory(job: Job, since: string | null, breaker: Breaker): Promise<ConversationInfo | null> {
  const { deps, conv, day: today, tz, progress, report } = job;
  const key = convKey(conv.type, conv.id), path = () => `${job.root}conversations/${job.dir}/info.json`;
  const before = job.dir ? (await readJson<ConversationInfo>(deps.store, path()))?.history : undefined;
  let s = sweeper(job);

  // Lần trước đã tới tận cùng hoặc đủ xa: phần cũ không đổi nữa, chỉ nối từ hôm đó tới nay
  const wanted = keptNow(job.rule, deps.settings);
  const enough = !!before && covers(before.kept, wanted) && (before.end === "end" || (before.end === "limit" && !!since && before.from <= since));
  const kept = enough ? both(before.kept!, wanted) : wanted;
  const goal = enough ? addDays(before.at, -1) : since;
  const noteReach = (from: string | null, end: HistoryEnd, loaded: number) => report.reached!.push({ key, name: progress.current, from, end, loaded });
  /** Thiếu tin mới nhất thì chỉ chắc tới tin mới nhất đọc được; lần sau nối tiếp từ ngày đó */
  const joinedTo = () => (s.gap ? s.newest ?? lowest : today);
  const remember = async (history: NonNullable<ConversationInfo["history"]>, covered: { from: string; to: string }[]) => {
    const old = job.dir ? await readJson<ConversationInfo>(deps.store, path()) : null;
    if (!old || job.away?.days.size) return s.info; // còn ngày chưa ghi được thì chưa xong, lần sau đi lại đoạn này
    // Đoạn không ai nhắn giữa các lần lưu cũng là đã quét
    const next = updateInfo(old, { conv, name: old.name, dir: old.dir, today, files: [], covered: job.rule.messages ? covered.filter((r) => r.from <= r.to) : [], history });
    if (JSON.stringify(next) !== JSON.stringify(old)) await writeJson(deps.store, path(), next);
    return next;
  };
  // Tin của một tuần gần nhất thì Zalo Web thường có sẵn, không cần hỏi máy chủ
  if (enough && goal! >= addDays(today, -7)) {
    await s.down(goal!, true);
    if (!deps.signal.aborted && !s.gap) await retryFailed(job, goal!);
    if (deps.signal.aborted) return s.info;
    if (!s.gap) {
      noteReach(before.from, before.end, 0);
      return remember({ ...before, kept, at: today }, [{ from: goal!, to: today }]);
    }
    // Lại thiếu tin mới nhất: làm lại, lần này có hỏi máy chủ
    s = sweeper(job);
    report.incomplete = report.incomplete.filter((x) => x.id !== conv.id);
  }

  const walk = await walkBack(deps, conv.key, {
    limit: goal ? startOfDay(goal, tz) : null, breaker,
    onStep: (w) => { if (w.reached) progress.back = { day: dayOf(w.reached.ts, tz), messages: w.messages }; deps.onProgress({ ...progress }); },
    // Ngày vừa chạm tới có thể mới có một nửa, để đợt sau
    save: async (reached) => { const from = addDays(dayOf(reached.ts, tz), 1); if (from < s.top) await s.down(from, true); },
  });
  deps.log("history", { conv: key, end: walk.end, from: walk.reached && dayOf(walk.reached.ts, tz), loads: walk.loads, messages: walk.messages });
  const cloud = walk.end !== "local" && !!walk.reached;
  const oldest = await deps.zalo.oldest(conv.key);
  const lowest = oldest ? dayOf(oldest.ts, tz) : today;
  /** Từ ngày này tới nay là liền mạch. Chỉ khi hết tin thì ngày vừa chạm tới mới chắc là đủ */
  const sure = !cloud ? null : walk.end === "limit" ? goal! : walk.end === "end" ? dayOf(walk.reached!.ts, tz) : addDays(dayOf(walk.reached!.ts, tz), 1);
  if (sure && sure < s.top) await s.down(sure, true);
  // Tin lẻ cũ hơn trên máy này thì vẫn lưu, nhưng không coi là đã quét đủ
  await s.down(enough ? goal! : goal && goal > lowest ? goal : lowest, false);
  const from = walk.end === "limit" ? goal! : sure && walk.end === "end" && sure < lowest ? sure : lowest;
  if (!deps.signal.aborted) await retryFailed(job, enough ? goal! : from);
  if (deps.signal.aborted) return s.info;
  if (walk.refused) breaker.refuse();
  if (walk.end === "stopped") return s.info; // bấm Bỏ qua: lần sau đi tiếp

  const to = joinedTo();
  if (enough) {
    const joined = walk.end === "end" || walk.end === "limit";
    noteReach(before.from, joined ? before.end : "stuck", walk.messages);
    return joined && to >= before.at ? remember({ ...before, kept, at: to }, [{ from: goal!, to: s.gap ? addDays(to, -1) : to }]) : s.info;
  }
  noteReach(oldest || cloud ? from : null, walk.end, walk.messages);
  return remember({ from, end: walk.end, at: to, kept }, sure ? [{ from: sure, to: s.gap ? addDays(to, -1) : to }] : []);
}

/**
 * Lưu tin từ ngày `since` đến hết ngày `until`. verified: biết chắc Zalo có đủ tin của khoảng này trên máy.
 * Trả về null khi không có gì để lưu.
 */
async function saveSpan(job: Job, since: string, until: string, verified = false, got?: Got): Promise<ConversationInfo | null> {
  const { deps, account, root, tz, day: today, conv, rule, report, progress } = job;
  const { store, now, signal } = deps;
  const from = startOfDay(since, tz), to = startOfDay(addDays(until, 1), tz);
  const began = now(), key = convKey(conv.type, conv.id);
  const raw = await deps.zalo.messages(conv.key, from, to);
  const readMs = now() - began;

  const byDay = new Map<string, Message[]>();
  let kept = 0;
  for (const r of raw) {
    const m = normalize(r, account.id, tz);
    if (m === "e2ee") report.skipped.e2ee++;
    else if (m === "self-destruct") report.skipped.selfDestruct++;
    else if (m !== "local") { const d = dayOf(m.ts, tz); byDay.set(d, [...(byDay.get(d) ?? []), m]); kept++; }
  }

  const infoOf = (dir: string) => readJson<ConversationInfo>(store, `${root}conversations/${dir}/info.json`);
  let old = job.dir ? await infoOf(job.dir) : null;
  const other = raw.find((r) => conv.type === "user" && r.from === conv.id && r.fromName)?.fromName;
  const name = conv.name || other || old?.name || (conv.type === "group" ? `Nhóm ${conv.id.slice(-4)}` : `Người dùng ${conv.id.slice(-4)}`);
  progress.current = name;

  const last = conv.last;
  const missing = !!last && /^\d+$/.test(last.id) && last.ts >= from && last.ts < to && !raw.some((r) => r.id === last.id || r.ts >= last.ts);
  if (got) Object.assign(got, { raw: raw.length, missing, newest: raw.reduce((t, r) => Math.max(t, r.ts), 0) } satisfies Got);
  if (missing && !report.incomplete.some((x) => x.id === conv.id)) report.incomplete.push({ id: conv.id, name, lastAt: isoLocal(last.ts, tz) });
  if (raw.length || missing) {
    const types: Record<string, number> = {};
    for (const r of raw) types[r.type] = (types[r.type] ?? 0) + 1;
    deps.log("read", { conv: key, ms: readMs, raw: raw.length, kept, days: byDay.size, types, missing: missing || undefined });
  }

  const dir = job.dir ?? convDir(conv.type, conv.id, name);
  // Lúc liệt kê chưa có, nhưng máy khác có thể vừa tạo. Đọc trước thì kho S3 và Drive mới biết để không ghi đè
  if (!job.dir && byDay.size) old = await infoOf(dir);
  job.info = old;
  // Ngày cũ đã lưu mà Zalo không còn tin vẫn phải ghé qua, để chốt sổ và thử lại ảnh còn thiếu
  const days = new Set([...byDay.keys(), ...Object.keys(old?.days ?? {}).filter((d) => d >= since && d <= until && (d < today || old!.days[d]!.pending))]);
  const files = (await lanes(DAYS, [...days].sort(), async (day) => (signal.aborted ? null : saveDay(job, { day, incoming: byDay.get(day) ?? [], raw, name, dir }).then((f) => { job.away?.days.delete(day); return f; }, (e: unknown) => {
    if (!isAway(e)) throw e;
    if (byDay.has(day)) { job.away ??= { days: new Set(), why: e.message }; job.away.days.add(day); }
    return null;
  })))).filter((f) => f !== null);
  if (signal.aborted) return null; // bỏ dở: lần sau làm lại cuộc này từ đầu
  if (!files.length) return null;
  job.dir = dir;
  if (!job.counted) { job.counted = true; report.totals.conversations++; }

  // Còn thiếu tin, hoặc tắt lưu tin nhắn, thì chưa được coi là đã quét những ngày này
  const low = verified || since > week(today) ? since : week(today);
  const info = updateInfo(old, { conv, name, dir, today, files, covered: !missing && !job.away?.days.size && rule.messages && low <= until ? [{ from: low, to: until }] : [] });
  if (JSON.stringify(info) !== JSON.stringify(old)) await saveInfo(job, info);
  return (job.info = info);
}

async function saveDay(job: Job, x: { day: string; incoming: Message[]; raw: ZaloMessage[]; name: string; dir: string }): Promise<DayFile | null> {
  const { deps, account, root, tz, conv, rule, report, progress } = job;
  const { store, now, signal } = deps;
  const { day, name } = x, began = now(), past = day < job.day;
  const path = `${root}conversations/${x.dir}/${day.slice(0, 4)}/${day}`;
  const saved = await readJson<DayFile>(store, `${path}.json`);
  const wanted = rule.messages ? x.incoming : mediaOnly(x.incoming, rule, saved?.messages ?? []);
  if (!wanted.length && !(saved && past && !saved.closed) && !hasFailed(saved) && !allowedNow(saved, rule, deps.settings)) return null;
  const seenAt = isoLocal(now(), tz);
  let messages = withContext(merge(saved?.messages ?? [], wanted, seenAt));

  const participants: DayFile["participants"] = { ...saved?.participants, [account.id]: { name: account.name, self: true } };
  const senders = new Set(wanted.map((m) => m.from));
  for (const r of x.raw) if (senders.has(r.from) && r.from !== account.id && r.fromName) participants[r.from] = { name: r.fromName };
  const mine = new Set(wanted.map((m) => m.id));
  for (const r of x.raw) if (r.reactions && mine.has(r.id)) for (const y of r.reactions) if (y.name && y.uid !== account.id) participants[y.uid] ??= { name: y.name };
  for (const { id, deletedBy: by } of x.raw) if (by?.name && by.uid !== account.id && mine.has(id)) participants[by.uid] ??= { name: by.name };

  for (const uid of Object.keys(participants)) job.seen.add(uid);
  messages = await job.cards(await saveMedia(job, messages, name, participants), rule.image);
  if (signal.aborted) return null;

  await job.stickers.learn(messages);
  const file: DayFile = {
    schema: "khochat/day@1", accountId: account.id, conversation: { id: conv.id, type: conv.type, name }, date: day, timezone: tz,
    closed: past, updatedAt: seenAt, stats: statsOf(messages), participants, messages,
  };
  const changed = await writeDay(store, path, saved, file, deps.settings.markdown, job.stickers.label);

  const added = messages.length - (saved?.messages.length ?? 0);
  report.totals.messages += messages.length;
  report.totals.newMessages += added;
  progress.messages += messages.length;
  deps.log("saved", { conv: convKey(conv.type, conv.id), day, ms: now() - began, messages: messages.length, added, changed, closed: past || undefined });
  return file;
}

/** Tắt lưu tin nhắn: chỉ giữ ảnh, video, tệp đang bật, kèm chú thích của chính nó; bỏ lời của người khác. */
function mediaOnly(incoming: Message[], rule: Rule, saved: Message[]): Message[] {
  const known = new Set(saved.map((m) => m.id));
  return incoming.filter((m) => m.media?.some((x) => rule[x.kind]) || (m.recalled && known.has(m.id)))
    .map(({ quote: _q, mentions: _m, ...m }) => m);
}

// ---- Ảnh, video, thoại, file ----

const OFF = "Tắt trong cài đặt";
/** Lần trước bỏ qua vì đang tắt hoặc quá cỡ, nay đã được phép */
const allowedNow = (file: DayFile | null, rule: Rule, s: Settings) => !!file?.messages.some((m) => !m.recalled && m.media?.some((x) => x.status === "skipped" && x.urls?.length && limitOf(x, rule, s) >= (x.size ?? (x.reason === OFF ? 1 : Infinity))));

function limitOf(m: Media, rule: Rule, s: Settings): number {
  if (!rule[m.kind]) return 0;
  return m.kind === "image" ? 200 * MB : m.kind === "voice" ? 50 * MB : s.maxMB[m.kind] * MB;
}

async function saveMedia(job: Job, messages: Message[], convName: string, participants: DayFile["participants"]): Promise<Message[]> {
  const { deps, tz, report, progress } = job;
  const out = messages.map((m) => (m.media ? { ...m, media: m.media.map((x) => ({ ...x })) } : m));
  const jobs = out.flatMap((m) => (m.media ?? []).map((media, index) => ({ m, media, index, count: m.media!.length })))
    .filter(({ m, media, index }) => {
      if (media.status === "saved" || !media.urls?.length || m.recalled) return false;
      const failed = deps.tired?.get(`${m.id}/${index}`);
      return failed ? (Object.assign(media, failed), false) : true;
    });

  await lanes(MEDIA, jobs, ({ m, media, index, count }) => job.media(async () => {
    if (deps.signal.aborted) return;
    const sender = participants[m.from]?.name ?? m.from;
    const began = deps.now();
    const id = { conv: convKey(job.conv.type, job.conv.id), msg: m.id, kind: media.kind };
    try {
      await saveOne(job, m, media, { convName, sender, index, count });
      if (media.kind === "image") { report.totals.images++; progress.images++; } else { report.totals.files++; progress.files++; }
      deps.log("media", { ...id, ms: deps.now() - began, bytes: media.size, mime: media.mime, quality: media.quality });
    } catch (e) {
      if (e instanceof StoreError && e.code !== "blocked") throw e;
      if (deps.signal.aborted) return; // chưa tải xong chứ không phải hỏng
      const kind = e instanceof MediaError ? e.kind : "failed";
      media.status = kind === "too-big" ? "skipped" : kind;
      media.reason = messageOf(e);
      if (kind === "failed") media.tries = Math.min(TRIES, (media.tries ?? 0) + 1);
      deps.log("media-error", { ...id, ms: deps.now() - began, status: media.status, reason: media.reason });
      deps.tired?.set(`${m.id}/${index}`, { status: media.status, reason: media.reason, ...(media.tries && { tries: media.tries }) });
      if (media.status === "skipped") report.skipped.media++;
      else report.mediaFailed.push({ conversation: convName, time: isoLocal(m.ts, tz), what: media.name ?? { image: "Ảnh", video: "Video", voice: "Tin nhắn thoại", file: "File" }[media.kind], reason: media.reason });
    }
    deps.onProgress({ ...progress });
  }));
  return out;
}

async function saveOne(job: Job, m: Message, media: Media, x: { convName: string; sender: string; index: number; count: number }) {
  const { deps, account, root, tz, conv } = job;
  const limit = limitOf(media, job.rule, deps.settings);
  if (!limit) throw new MediaError("too-big", OFF);
  if (media.size && media.size > limit) throw new MediaError("too-big", `Lớn hơn ${limit / MB} MB`);

  const got = await download(deps, media.urls!, limit);
  const kind = sniff(got.bytes);
  if (media.kind === "image" && !kind && /^text\/|json/.test(got.mime)) throw new MediaError("failed", "Máy chủ trả về trang web thay vì ảnh");
  const ext = kind?.ext ?? (media.kind === "file" && media.name ? cleanFileName(media.name).ext : "bin");
  const caption = m.text.trim(), context = m.context?.text ?? "";
  const path = mediaPath({ kind: media.kind, stamp: fileStamp(m.ts, tz), conversation: x.convName, sender: x.sender, description: caption || context, originalName: media.name, msgId: m.id, index: x.index, count: x.count, ext });

  const withMeta = media.kind === "image" && deps.settings.exif ? embed(got.bytes, {
    accountId: account.id, msgId: m.id, convId: convKey(conv.type, conv.id), convName: x.convName, senderId: m.from, senderName: x.sender, sentAt: m.time,
    caption, context: deps.settings.exifContext ? context : "", contextSource: deps.settings.exifContext ? (m.context?.source ?? "") : "",
  }) : null;
  const bytes = withMeta ?? got.bytes;
  await deps.store.write(root + path, bytes);

  Object.assign(media, { status: "saved", path, mime: kind?.mime ?? (got.mime || undefined), size: bytes.length, sha256: await sha256(got.bytes), quality: media.kind === "image" ? got.quality : undefined });
  delete media.urls;
  delete media.reason;
  delete media.tries;
}

/** Thử lần lượt từ bản tốt nhất. Chỉ báo hết hạn khi mọi bản đều hết hạn. */
async function download(deps: Deps, urls: { quality: string; url: string }[], limit: number) {
  let worst: MediaError | undefined;
  for (const { quality, url } of urls) {
    try { return { ...(await deps.fetchMedia(url, limit)), quality }; } catch (e) {
      if (deps.signal.aborted) throw e;
      const err = e instanceof MediaError ? e : new MediaError("failed", messageOf(e));
      deps.log("download-error", { quality, host: hostOf(url), kind: err.kind, reason: err.message });
      if (!worst || worst.kind === "expired") worst = err;
    }
  }
  throw worst;
}

async function sha256(b: Bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
