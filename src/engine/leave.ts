/**
 * Đổi kho chính mà để phần cũ ở lại nơi cũ, nơi đó thành bản sao. Kho mới chỉ nhận phần khung: vài file chung của tài khoản và info.json của từng cuộc, không phải tin nhắn hay ảnh.
 * Có phần khung thì backup biết đã lưu tới đâu, Thư viện biết ngày nào có tin; cần nội dung thì đọc từ nơi cũ, xem storage/reach.ts.
 * Số file theo số cuộc trò chuyện chứ không theo số năm. Chỉ đọc nơi cũ, dừng hay hỏng lúc nào cũng chạy lại được.
 */
import { dayOf } from "../core/day.ts";
import { AppError, messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import type { ConversationInfo, DayFile } from "../core/types.ts";
import type { Ledger } from "../storage/ledger.ts";
import { AWAY, type Away, type Beyond } from "../storage/reach.ts";
import { removable } from "../storage/remove.ts";
import { exists, readJson, writeJson, type Store } from "../storage/store.ts";
import { conversationDirs, TIMEZONE, type ArchiveInfo } from "./archive.ts";
import { mediaIn } from "./full-names.ts";
import type { Log } from "./log.ts";
import { same } from "./mirror.ts";
import { accountsOf, clash, LANES, type MoveProgress, type MoveReport } from "./move.ts";

/** Thiếu ba file sau thì backup tạo bản mới chỉ có người và nhãn dán gần đây, rồi bản đó đè lên bản đủ ở nơi cũ */
const TOP = ["backup.json", "conversations.json", "folders.json", "avatars.json", "stickers.json"];

export interface LeaveDeps { from: Store; to: Store; /** Nơi cũ */ where: Away["where"]; ledger: Ledger; log: Log; signal: AbortSignal; onProgress: (p: MoveProgress) => void; now?: () => number }

/** files và totalFiles ở đây là số cuộc trò chuyện */
export async function leave(d: LeaveDeps): Promise<MoveReport> {
  const report: MoveReport = { outcome: "done", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, failed: [] };
  const tell = () => d.onProgress({ files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, totalBytes: report.totalBytes });
  try {
    const rows = await d.ledger.all(), ids = await accountsOf(d.from);
    if (!rows.size && (await accountsOf(d.to)).some((a) => ids.includes(a))) throw clash();
    const carry = async (path: string) => {
      let data: Blob | null;
      // File hỏng ở nơi cũ thì ở đâu cũng không đọc được, đừng để nó chặn việc đổi kho
      try { data = await d.from.read(path); } catch (e) { if (!(e instanceof AppError) || e.code !== "other") throw e; d.log("leave-error", { file: path.split("__")[0], error: messageOf(e) }); return null; }
      if (!data) return null;
      d.signal.throwIfAborted();
      const there = await d.to.read(path), mine = rows.get(path);
      if (there && !mine) throw clash();
      if (!there || !(await same(data, there))) {
        await d.ledger.put(path, { mark: "", size: data.size, ok: false });
        await d.to.write(path, data);
      }
      await d.ledger.put(path, { mark: "", size: data.size, ok: true });
      report.bytes += data.size; report.totalBytes = report.bytes;
      return data;
    };
    const away: Away = {
      schema: "khochat/away@1", note: `Tin nhắn và ảnh cũ không nằm trong kho này mà ở ${d.where.label}. Đừng xoá nơi đó, và đừng xoá file này.`,
      where: d.where, since: dayOf((d.now ?? Date.now)(), TIMEZONE), ready: false, accounts: {},
    };
    const note = async () => { await d.to.read(AWAY); await writeJson(d.to, AWAY, away); }; // đọc trước để kho mạng biết đang thay bản nào
    const work = await Promise.all(ids.map(async (id) => ({ root: `${id}/`, id, dirs: [...(await conversationDirs(d.from, `${id}/`)).values()] })));
    report.totalFiles = work.reduce((n, w) => n + w.dirs.length, 0);
    tell();
    await note();
    for (const { root, id, dirs } of work) {
      const mine: Away["accounts"][string] = { conversations: 0, days: 0, messages: 0 };
      for (const name of TOP) await carry(root + name);
      await d.from.peek?.(dirs.map((dir) => `${root}conversations/${dir}`));
      await lanes(LANES, dirs, async (dir) => {
        d.signal.throwIfAborted();
        const data = await carry(`${root}conversations/${dir}/info.json`), info = data && await data.text().then((t) => JSON.parse(t) as ConversationInfo).catch(() => null);
        const days = Object.keys(info?.days ?? {}).sort();
        if (info) { mine.conversations++; mine.days += days.length; mine.messages += info.totals?.messages ?? 0; }
        if (days[0] && (!mine.from || days[0] < mine.from)) mine.from = days[0];
        report.files++;
        tell();
      });
      away.accounts[id] = mine;
    }
    await d.ledger.put(AWAY, { mark: "", size: 0, ok: true });
    away.ready = true;
    await note();
    d.log("leave", { accounts: Object.values(away.accounts), bytes: report.bytes });
  } catch (e) {
    if (!d.signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; d.log("failed", { ...report.error, stack: e instanceof Error ? e.stack : undefined }); }
  }
  if (d.signal.aborted) report.outcome = "stopped";
  return report;
}

/** Mỗi tài khoản xem thử chừng này cuộc */
const SAMPLE = 5;
/** Nơi này có đúng là nơi đang giữ phần cũ không, khi địa chỉ của nó khác với lúc đổi kho hay lúc dọn máy: cùng một kho, và những ngày cũ nhất cùng ảnh cũ nhất vẫn còn ở đó. */
export async function holdsOld(main: Store, there: Store, { away, cleaned }: Pick<Beyond, "away" | "cleaned">) {
  for (const id of new Set([...Object.keys(away?.accounts ?? {}), ...Object.keys(cleaned?.accounts ?? {})])) {
    const root = `${id}/`, [a, b] = await Promise.all([main, there].map((s) => readJson<ArchiveInfo>(s, `${root}backup.json`)));
    if (!a || !b || a.createdAt !== b.createdAt) return false;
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
