/**
 * Lập gói chữ của phần cũ đang nằm ở nơi khác, từ tháng mới tới tháng cũ, để Thư viện tìm được trong đó. Chạy ở nền, dừng lúc nào cũng được: tháng nào xong là ghi xong.
 * Chữ lấy từ mục lục mà Thư viện đã cất trong trình duyệt trước, ngày nào không có mới đọc từ nơi cũ. Không đụng gì tới tin nhắn hay ảnh ở cả hai nơi.
 */
import { AppError, messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import type { ConversationInfo, DayFile } from "../core/types.ts";
import { conversationDirs, type ArchiveInfo } from "../engine/archive.ts";
import type { Log } from "../engine/log.ts";
import { loadAway } from "../storage/reach.ts";
import { readJson, writeJson, type Store } from "../storage/store.ts";
import { rowsOf, stampOf, upgrade, VERSION, type Cache, type Saved } from "./library.ts";
import { marksPath, monthOf, readPack, rehome, writePack, type Pack, type Shelfmark } from "./pack.ts";
import { cacheKey, readYears } from "./years.ts";

export interface GatherReport {
  outcome: "done" | "stopped" | "failed";
  /** Số gói vừa ghi */
  packs: number;
  /** Số ngày lấy từ trình duyệt, và số ngày phải đọc ở nơi cũ */
  kept: number; read: number;
  /** Số ngày ở nơi cũ không đọc được */
  bad: number;
  error?: { code: string; message: string };
}
/** Tính theo số ngày của mọi cuộc */
export interface GatherProgress { done: number; total: number; /** Đang làm tháng này */ month?: string }
export interface GatherDeps {
  /** Kho chính, đọc xuyên được sang nơi giữ phần cũ */
  store: Store; cache: Cache; log: Log; signal: AbortSignal;
  /** Mở lại từng gói ra xem, không tin sổ: Thư viện vừa thấy có ngày còn thiếu */
  check?: boolean;
  onProgress: (p: GatherProgress) => void;
  /** Vừa có thêm chữ của tháng này */
  onMonth?: (account: string, month: string) => void;
}

const LANES = 6;
/** Gói này có đúng những ngày này không. Mã cuộc trò chuyện, ngày và dấu, không có tên ai */
async function markOf(days: Want[]) {
  const text = [VERSION, ...days.map((d) => `${d.conv.key} ${d.day} ${d.at}`).sort()].join("\n"), sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(sum, 0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
interface Want { conv: { key: string; dir: string }; day: string; at: string }
const into = <T>(m: Map<string, T[]>, key: string, x: T) => { const l = m.get(key); if (l) l.push(x); else m.set(key, [x]); };

export async function gather(d: GatherDeps): Promise<GatherReport> {
  const report: GatherReport = { outcome: "done", packs: 0, kept: 0, read: 0, bad: 0 };
  try {
    const away = await loadAway(d.store);
    for (const account of Object.keys(away?.accounts ?? {})) await one(d, account, away!.since, report);
  } catch (e) {
    if (!d.signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; d.log("failed", { ...report.error }); }
  }
  if (d.signal.aborted) report.outcome = "stopped";
  return report;
}

async function one(d: GatherDeps, account: string, since: string, report: GatherReport) {
  const root = `${account}/`, dirs = [...await conversationDirs(d.store, root)], createdAt = (await readJson<ArchiveInfo>(d.store, `${root}backup.json`))?.createdAt;
  const marks = await readJson<Shelfmark>(d.store, marksPath(account)).catch(() => null), done: Shelfmark = { schema: "khochat/words@1", months: { ...(marks?.schema === "khochat/words@1" && marks.months) } };
  const months = new Map<string, Want[]>();
  await d.store.peek?.(dirs.map(([, dir]) => `${root}conversations/${dir}`));
  await lanes(12, dirs, async ([key, dir]) => {
    d.signal.throwIfAborted();
    const info = await readJson<ConversationInfo>(d.store, `${root}conversations/${dir}/info.json`).catch((e: unknown) => { if (e instanceof AppError && e.code === "other") return null; throw e; });
    // Tin sau ngày đổi kho luôn nằm ở kho chính
    for (const [day, x] of Object.entries(info?.days ?? {})) if (day <= since) into(months, monthOf(day), { conv: { key, dir }, day, at: stampOf(x) });
  });
  const todo: [month: string, days: Want[], mark: string][] = [];
  for (const [month, days] of [...months].sort(([a], [b]) => (a < b ? 1 : -1))) { const mark = await markOf(days); if (d.check || done.months[month] !== mark) todo.push([month, days, mark]); }
  const progress: GatherProgress = { done: 0, total: todo.reduce((n, [, days]) => n + days.length, 0) };
  /** Bản trong trình duyệt của một cuộc trong năm đang làm, chỉ lấy ra khi cần */
  let seen = new Map<string, Promise<Saved | null>>(), year = "", told = false;
  const saved = (dir: string) => { let s = seen.get(dir); if (!s) seen.set(dir, (s = readYears(d.cache, cacheKey(account, createdAt, dir), [year]).then((m) => m.get(year) ?? null, () => null))); return s; };

  for (const [month, days, mark] of todo) {
    d.signal.throwIfAborted();
    d.onProgress({ ...progress, month });
    if (month.slice(0, 4) !== year) { year = month.slice(0, 4); seen = new Map(); }
    const old = await readPack(d.store, account, month), pack: Pack = { schema: "khochat/words@1", v: VERSION, convs: {} }, need: Want[] = [];
    const place = (key: string) => { const c = (pack.convs[key] ??= { people: [], days: {} }); return { c, at: new Map(c.people.map(([uid], n) => [uid, n])) }; };
    let bad = 0, fresh = 0;
    const byConv = new Map<string, Want[]>(), broken = new Set<Want>();
    for (const w of days) into(byConv, w.conv.key, w);
    for (const [key, list] of byConv) {
      const mine = old?.convs[key], have = mine && upgrade({ v: old.v, ...mine }), rest: Want[] = [];
      for (const w of list) {
        const got = (have?.days as Pack["convs"][string]["days"] | undefined)?.[w.day];
        if (!got || got.at !== w.at || got.bad) { rest.push(w); if (got?.at === w.at) broken.add(w); continue; }
        const { c, at } = place(key);
        c.days[w.day] = { at: w.at, rows: rehome(got.rows, have!.people, c.people, at) };
      }
      if (!rest.length) continue;
      // Ngày đã nằm ở kho chính thì Thư viện đọc thẳng, không cần gói
      const far = await d.store.oldDays?.(`${root}conversations/${list[0]!.conv.dir}`, rest.map((w) => w.day));
      need.push(...rest.filter((w) => far?.has(w.day)));
    }
    progress.done += days.length - need.length;
    if (need.length && !told) { told = true; d.log("words", { months: todo.length, days: progress.total }); }
    await lanes(LANES, need, async (w) => {
      d.signal.throwIfAborted();
      const { key, dir } = w.conv, have = (await saved(dir))?.days[w.day];
      let file: DayFile | null = null;
      if (have?.at === w.at) report.kept++;
      else {
        // Một ngày hỏng thì ghi lại là hỏng rồi đi tiếp; không vào được nơi cũ thì dừng cả lượt
        try { file = await readJson<DayFile>(d.store, `${root}conversations/${dir}/${w.day.slice(0, 4)}/${w.day}.json`); } catch (e) { if (!(e instanceof AppError) || e.code !== "other") throw e; }
        if (file) report.read++; else bad++;
      }
      const from = await saved(dir), { c, at } = place(key);
      c.days[w.day] = have?.at === w.at ? { at: w.at, rows: rehome(have.rows, from!.people, c.people, at) } : { at: w.at, rows: file ? rowsOf(file, c.people, at) : [], ...(!file && { bad: true as const }) };
      if (file || have?.at === w.at || !broken.has(w)) fresh++; // vẫn hỏng như lần trước thì khỏi ghi lại gói
      progress.done++;
      d.onProgress({ ...progress, month });
    });
    d.signal.throwIfAborted();
    if (fresh) { await writePack(d.store, account, month, pack); report.packs++; d.onMonth?.(account, month); }
    report.bad += bad;
    // Tháng còn ngày hỏng thì lần sau thử lại
    const next = bad ? undefined : mark;
    if (done.months[month] !== next) {
      if (next) done.months[month] = next; else delete done.months[month];
      await writeJson(d.store, marksPath(account), done);
    }
  }
}
