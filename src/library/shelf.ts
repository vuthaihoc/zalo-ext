/** Mở riêng một cuộc trò chuyện trong kho, không đọc mục lục cả kho. Dùng để xem tiếp tin cũ ngay trong Zalo. Chỉ đọc. */
import { dayOf } from "../core/day.ts";
import type { Avatars, ConversationInfo, DayFile, Stickers } from "../core/types.ts";
import { conversationDirs, TIMEZONE, type ArchiveInfo } from "../engine/archive.ts";
import { avatarsPath } from "../engine/faces.ts";
import { stickersPath } from "../engine/stickers.ts";
import type { Mark } from "../engine/types.ts";
import { isAway } from "../storage/reach.ts";
import { readJson, type Store } from "../storage/store.ts";
import type { Saved } from "./library.ts";

/** Đủ để vẽ dòng thời gian và lịch */
export interface Shelf { dir: string; key: string; info: ConversationInfo; name: string; days: Map<string, { length: number }> }
export interface Older { shelf: Shelf; root: string; timezone: string; count: number; /** Ngày cũ nhất */ from: string; avatars: Avatars | null; stickers: Stickers | null }

/** Zalo gọi nhóm là g123, còn người, Cloud của tôi và OA đều chỉ là số. */
export const keysOf = (zalo: string) => (/^g\d+$/.test(zalo) ? [`g_${zalo.slice(1)}`] : ["u", "me", "oa"].map((p) => `${p}_${zalo}`));

/** Mã tin là số rất dài nên so bằng độ dài rồi mới tới chữ. */
const smaller = (a: string, b: string) => (a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)) < 0;
/** Tin nằm trước mốc `until`. Không có mốc nghĩa là Zalo không có tin nào. */
export const isBefore = (m: { id: string; ts: number }, until: Mark | null) => !until || m.ts < until.ts || (m.ts === until.ts && smaller(m.id, until.id));

/** Phần của một cuộc nằm trước tin cũ nhất mà Zalo có. null khi kho không có gì cũ hơn. */
export async function openOlder(store: Store, account: string, zaloKey: string, until: Mark | null): Promise<Older | null> {
  const root = `${account}/`, dirs = await conversationDirs(store, root);
  const key = keysOf(zaloKey).find((k) => dirs.has(k));
  if (!key) return null;
  const dir = dirs.get(key)!, path = `${root}conversations/${dir}`;
  const [info, archive, avatars, stickers] = await Promise.all([readJson<ConversationInfo>(store, `${path}/info.json`), readJson<ArchiveInfo>(store, `${root}backup.json`), readJson<Avatars>(store, avatarsPath(root)).catch(() => null), readJson<Stickers>(store, stickersPath(root)).catch(() => null)]);
  if (!info) return null;
  const timezone = archive?.timezone ?? TIMEZONE, edge = until ? dayOf(until.ts, timezone) : null;
  const days = new Map<string, { length: number }>();
  for (const [day, d] of Object.entries(info.days).sort(([a], [b]) => (a < b ? -1 : 1))) {
    let n = d.messages;
    if (edge && day > edge) continue;
    // Ngày giáp ranh: chỉ tính tin Zalo không có
    if (n && day === edge) n = await readJson<DayFile>(store, `${path}/${day.slice(0, 4)}/${day}.json`).then((f) => (f?.messages ?? []).filter((m) => isBefore(m, until)).length, (e: unknown) => { if (!isAway(e)) throw e; return n; });
    if (n) days.set(day, { length: n });
  }
  const from = days.keys().next().value;
  return from ? { shelf: { dir, key, info, name: info.name, days }, root, timezone, count: [...days.values()].reduce((a, d) => a + d.length, 0), from, avatars, stickers } : null;
}

/** Chưa được phép đọc thư mục thì nhìn mục lục Thư viện đã cất trong trình duyệt, để biết có đáng hỏi hay không. */
export function countCached(saved: Saved[], until: Mark | null): { count: number; from: string } | null {
  let count = 0, from = "";
  const days = Object.assign({}, ...saved.map((s) => s.days)) as Saved["days"];
  for (const day of Object.keys(days).sort()) {
    const n = days[day]!.rows.filter((r) => isBefore({ id: r.id, ts: r.t }, until)).length;
    if (n && !from) from = day;
    count += n;
  }
  return count ? { count, from } : null;
}
