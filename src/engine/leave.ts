/**
 * Đổi kho chính mà để phần cũ ở lại nơi khác, nơi đó làm bản sao. Kho mới chỉ nhận phần khung: vài file chung của tài khoản và info.json của từng cuộc, không phải tin nhắn hay ảnh.
 * Có phần khung thì backup biết đã lưu tới đâu, Thư viện biết ngày nào có tin; cần nội dung thì đọc từ nơi cũ, xem storage/reach.ts.
 * Kho mới có sẵn backup của tài khoản này thì gộp: ngày nào nó đang có mà nơi cũ có bản khác thì ngày đó phải đủ tin của cả hai, vì từ nay Thư viện đọc ngày đó ở kho mới.
 * Số file theo số cuộc trò chuyện chứ không theo số năm. Chỉ đọc nơi cũ, dừng hay hỏng lúc nào cũng chạy lại được.
 */
import { dayOf, isoLocal } from "../core/day.ts";
import { AppError, messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import type { ConversationInfo, DayFile } from "../core/types.ts";
import { AWAY, loadBeyond, pointTo, type Away, type Beyond } from "../storage/reach.ts";
import { removable } from "../storage/remove.ts";
import { exists, readJson, writeJson, type Store } from "../storage/store.ts";
import { allDirs, conversationDirs, statsOf, TIMEZONE, writeDay, type ArchiveInfo } from "./archive.ts";
import { mediaIn } from "./full-names.ts";
import { recount, uniteDays, yearPath } from "./join.ts";
import type { Log } from "./log.ts";
import { same } from "./mirror.ts";
import { accountsOf, LANES, type MoveProgress, type MoveReport } from "./move.ts";
import { unite } from "./union.ts";

/** Thiếu ba file sau thì backup tạo bản mới chỉ có người và nhãn dán gần đây, rồi bản đó đè lên bản đủ ở nơi cũ */
const TOP = ["backup.json", "conversations.json", "folders.json", "avatars.json", "stickers.json"];

export interface LeaveDeps {
  /** Kho chính cũ. Nó cũng đang để phần cũ ở nơi khác thì phải đọc xuyên được sang đó */
  from: Store; to: Store;
  /** Nơi giữ phần cũ từ nay, đã có đủ mọi thứ của from */
  where: Away["where"]; log: Log; signal: AbortSignal; onProgress: (p: MoveProgress) => void; now?: () => number;
}
/** alike: những file chép nguyên văn, và cỡ của chúng */
export interface LeaveReport extends MoveReport { alike: Map<string, number> }

/** files và totalFiles ở đây là số cuộc trò chuyện */
export async function leave(d: LeaveDeps): Promise<LeaveReport> {
  const report: LeaveReport = { outcome: "done", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, failed: [], alike: new Map() }, now = d.now ?? Date.now;
  const tell = () => d.onProgress({ files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, totalBytes: report.totalBytes });
  try {
    const ids = await accountsOf(d.from), had = await loadBeyond(d.to), text = (x: unknown) => new Blob([`${JSON.stringify(x, null, 2)}\n`]);
    /** Đọc ở nơi cũ. File hỏng ở đó thì ở đâu cũng không đọc được, đừng để nó chặn việc đổi kho */
    const take = async (path: string) => {
      try { return await d.from.read(path); } catch (e) { if (!(e instanceof AppError) || e.code !== "other") throw e; d.log("leave-error", { file: path.split("__")[0], error: messageOf(e) }); return null; }
    };
    const parse = async <T>(b: Blob | null) => { try { return b && (JSON.parse(await b.text()) as T); } catch { return null; } };
    /** Ghi vào kho mới, trừ khi ở đó đã đúng như vậy. Đọc trước để kho mạng biết đang thay bản nào */
    const put = async (path: string, data: Blob, alike: boolean) => {
      const there = await d.to.read(path).catch((e: unknown) => { if (e instanceof AppError && e.code === "other") return null; throw e; });
      d.signal.throwIfAborted();
      if (!there || !(await same(data, there))) await d.to.write(path, data);
      if (alike) report.alike.set(path, data.size);
      report.bytes += data.size; report.totalBytes = report.bytes;
    };
    const top = async (path: string) => {
      const data = await take(path);
      if (!data) return;
      const mine = await parse(await d.to.read(path).catch(() => null)), theirs = mine && (await parse(data)), both = mine && theirs && unite(path, theirs, mine);
      await put(path, both ? text(both) : data, !both);
    };
    const away: Away = {
      schema: "khochat/away@1", note: `Tin nhắn và ảnh cũ không nằm trong kho này mà ở ${d.where.label}. Đừng xoá nơi đó, và đừng xoá file này.`,
      where: d.where, since: dayOf(now(), TIMEZONE), ready: false, accounts: { ...had.away?.accounts },
    };
    const note = async () => { await d.to.read(AWAY); await writeJson(d.to, AWAY, away); };
    const work = await Promise.all(ids.map(async (id) => ({ root: `${id}/`, id, dirs: [...(await conversationDirs(d.from, `${id}/`))], there: await allDirs(d.to, `${id}/`) })));
    report.totalFiles = work.reduce((n, w) => n + w.dirs.length, 0);
    tell();
    if (!had.away) await note();
    for (const { root, id, dirs, there } of work) {
      const mine: Away["accounts"][string] = { conversations: 0, days: 0, messages: 0 };
      for (const name of TOP) await top(root + name);
      await d.from.peek?.(dirs.map(([, dir]) => `${root}conversations/${dir}`));
      await lanes(LANES, dirs, async ([key, dir]) => {
        d.signal.throwIfAborted();
        const base = `${root}conversations/${dir}`, path = `${base}/info.json`, data = await take(path), theirs = await parse<ConversationInfo>(data);
        if (data) {
          const both = theirs && (await blend(d, `${root}conversations/`, dir, theirs, there.get(key) ?? [], isoLocal(now(), TIMEZONE)));
          await put(path, both ? text(both) : data, !both);
        }
        const days = Object.keys(theirs?.days ?? {}).sort();
        if (theirs) { mine.conversations++; mine.days += days.length; mine.messages += theirs.totals?.messages ?? 0; }
        if (days[0] && (!mine.from || days[0] < mine.from)) mine.from = days[0];
        report.files++;
        tell();
      });
      away.accounts[id] = mine;
    }
    // Phần nó từng để ở nơi khác thì nơi giữ phần cũ hôm nay cũng có, xem kiểm tra ở app/roles.ts
    if (had.where) await pointTo(d.to, d.where);
    away.ready = true;
    await note();
    d.log("leave", { accounts: Object.values(away.accounts), bytes: report.bytes });
  } catch (e) {
    if (!d.signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; d.log("failed", { ...report.error, stack: e instanceof Error ? e.stack : undefined }); }
  }
  if (d.signal.aborted) report.outcome = "stopped";
  return report;
}

/** Kho mới đã có cuộc này. dir: tên thư mục ở nơi cũ, từ nay dùng tên đó. have: các thư mục của cuộc này ở kho mới. Trả về info.json đủ của cả hai, null khi kho mới không có gì thêm */
async function blend(d: LeaveDeps, at: string, dir: string, theirs: ConversationInfo, have: string[], stamp: string): Promise<ConversationInfo | null> {
  let info = theirs;
  const left: [path: string, info: ConversationInfo][] = [];
  for (const own of have) {
    const path = `${at}${own}/info.json`, mine = await readJson<ConversationInfo>(d.to, path).catch(() => null);
    if (!mine || (mine.joined && own !== dir)) continue;
    info = (unite(path, info, mine) as ConversationInfo | null) ?? info;
    for (const [day, x] of Object.entries(mine.days)) {
      const was = theirs.days[day];
      // Cùng một bản, hoặc chỉ kho mới có: để yên
      if (own === dir && (!was || (was.at && was.at === x.at && was.messages === x.messages))) continue;
      d.signal.throwIfAborted();
      const file = await readJson<DayFile>(d.to, `${yearPath(at + own, day)}.json`);
      if (!file) continue; // ngày này kho mới cũng để ở nơi khác
      const main = own === dir ? file : await readJson<DayFile>(d.to, `${yearPath(at + dir, day)}.json`);
      const all = { ...uniteDays([was ? await readJson<DayFile>(d.from, `${yearPath(at + dir, day)}.json`) : null, main, file])!, updatedAt: stamp };
      await writeDay(d.to, yearPath(at + dir, day), main, all, await exists(d.to, `${yearPath(at + own, day)}.md`));
      info = { ...info, days: { ...info.days, [day]: { ...info.days[day], ...statsOf(all.messages), at: all.updatedAt } } };
    }
    if (own !== dir) left.push([path, mine]);
  }
  for (const [path, mine] of left) await writeJson(d.to, path, { ...mine, joined: dir } satisfies ConversationInfo);
  return info === theirs ? null : recount(info);
}

/** Mỗi tài khoản xem thử chừng này cuộc */
const SAMPLE = 5;
type Old = Pick<Beyond, "away" | "cleaned">;
const accountsIn = ({ away, cleaned }: Old) => new Set([...Object.keys(away?.accounts ?? {}), ...Object.keys(cleaned?.accounts ?? {})]);
/** Hai nơi có giữ cùng một bản backup không. Cùng một bản nhưng nơi này vẫn có thể thiếu so với nơi kia */
export async function sameArchive(main: Store, there: Store, old: Old) {
  for (const id of accountsIn(old)) {
    const [a, b] = await Promise.all([main, there].map((s) => readJson<ArchiveInfo>(s, `${id}/backup.json`)));
    if (!a || !b || a.createdAt !== b.createdAt) return false;
  }
  return true;
}
/** Bản chép từ lâu, hay chép dở, thì thiếu đúng những ngày được lưu sau cùng: xem mấy ngày đó có ở đây không và có đủ tin không */
async function upToDate(main: Store, there: Store, root: string, since: string) {
  const last = (await lanes(LANES, [...(await conversationDirs(main, root)).values()], async (dir) => {
    const path = `${root}conversations/${dir}`, days = Object.entries((await readJson<ConversationInfo>(main, `${path}/info.json`))?.days ?? {}).filter(([day, x]) => day <= since && x.messages);
    return days.map(([day, x]) => ({ file: `${path}/${day.slice(0, 4)}/${day}.json`, at: x.at ?? day, messages: x.messages })).sort((x, y) => (x.at < y.at ? 1 : -1)).slice(0, SAMPLE);
  })).flat().sort((x, y) => (x.at < y.at ? 1 : -1));
  let seen = 0;
  for (const x of last) {
    if (seen === SAMPLE) break;
    if (await exists(main, x.file)) continue;
    const file = await readJson<DayFile>(there, x.file);
    if (!file || statsOf(file.messages).messages < x.messages) return false;
    seen++;
  }
  return true;
}
/** Nơi này có đúng là nơi đang giữ phần cũ không, khi địa chỉ của nó khác với lúc đổi kho hay lúc dọn máy: cùng một kho, những ngày cũ nhất, những ngày lưu sau cùng và ảnh cũ nhất vẫn còn ở đó. Chỉ xem thử, nên còn vào được nơi đang giữ thì phải chép từ đó sang chứ đừng tin mỗi hàm này. */
export async function holdsOld(main: Store, there: Store, old: Old) {
  const { away, cleaned } = old;
  if (!(await sameArchive(main, there, old))) return false;
  for (const id of accountsIn(old)) {
    const root = `${id}/`;
    if (away?.accounts[id] && !(await upToDate(main, there, root, away.since))) return false;
    let days = 0, media = 0;
    for (const dir of (await conversationDirs(main, root)).values()) {
      const path = `${root}conversations/${dir}`, info = days < SAMPLE || (cleaned && media < SAMPLE) ? (await readJson<ConversationInfo>(main, `${path}/info.json`))?.days ?? {} : null;
      if (!info) break;
      const all = Object.keys(info).sort(), fileOf = (day: string) => `${path}/${day.slice(0, 4)}/${day}.json`;
      if (all[0] && days < SAMPLE && !(await exists(main, fileOf(all[0])))) {
        if (!(await exists(there, fileOf(all[0])))) return false;
        days++;
      }
      const pictured = cleaned && media < SAMPLE ? all.find((d) => d < cleaned.before && (info[d]!.images || info[d]!.files)) : undefined;
      if (!pictured) continue;
      const file = (await readJson<DayFile>(main, fileOf(pictured))) ?? (await readJson<DayFile>(there, fileOf(pictured)));
      for (const p of new Set(mediaIn(file?.messages))) {
        if (!removable(root + p) || (await exists(main, root + p))) continue;
        if (!(await exists(there, root + p))) return false;
        media++;
        break;
      }
    }
  }
  return true;
}
