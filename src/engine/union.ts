/**
 * Gộp một file của kho chính vào bản đang có ở bản sao, để thứ gì từng sang bản sao thì ở lại đó, kể cả khi kho chính đã mất.
 * Kho chính luôn được ưu tiên; chỉ lấy ở bản sao những thứ kho chính không còn.
 */
import { addCoverage } from "../core/day.ts";
import { byTime, messageKey } from "../core/merge.ts";
import type { ConversationInfo, DayFile, Media, Message } from "../core/types.ts";
import { statsOf, type ConversationIndex } from "./archive.ts";

const DAY = /^\d+\/conversations\/[^/]+\/\d{4}\/[^/]+\.json$/, INFO = /^\d+\/conversations\/[^/]+\/info\.json$/, INDEX = /^\d+\/conversations\.json$/;
export const isDay = (path: string) => DAY.test(path);
/** File mà mất bớt là mất tin: tin trong ngày, danh sách ngày, danh sách cuộc trò chuyện */
export const canUnite = (path: string) => DAY.test(path) || INFO.test(path) || INDEX.test(path);

const saved = (l: Media[] | undefined) => l?.filter((x) => x.status === "saved").length ?? 0;
/** Cùng một tin ở hai nơi. Trả lại đúng m khi kho chính không thiếu gì. */
function richer(m: Message, c: Message): Message {
  // Máy mới đọc lại tin đã thu hồi thì chỉ còn vỏ, còn bản sao có thể vẫn giữ nội dung
  if (m.recalled && !m.text && !m.media?.length && (c.text || c.media?.length)) return { ...c, recalled: true, ...((c.recalledAt ?? m.recalledAt) && { recalledAt: c.recalledAt ?? m.recalledAt }) };
  // Ảnh Zalo đã xoá thì máy mới không tải được nữa, còn bản sao có thể đã lưu
  return saved(c.media) > saved(m.media) ? { ...m, media: c.media!.map((x, i) => (m.media?.[i]?.status === "saved" ? m.media[i] : x)) } : m;
}

function uniteDay(main: DayFile, copy: DayFile): DayFile | null {
  const there = new Map(copy.messages.map((m) => [messageKey(m), m]));
  let more = false;
  const messages = main.messages.map((m) => { const c = there.get(messageKey(m)), r = c ? richer(m, c) : m; there.delete(messageKey(m)); more ||= r !== m; return r; });
  if (!there.size && !more) return null;
  const all = [...messages, ...there.values()].sort(byTime);
  return { ...main, participants: { ...copy.participants, ...main.participants }, stats: statsOf(all), messages: all };
}

type Edge = ConversationInfo["oldest"];
const edge = (a: Edge, b: Edge, first: boolean) => (!a || !b ? a ?? b : a.time < b.time === first ? a : b);
const ranges = (a: ConversationInfo["coverage"] = [], b: ConversationInfo["coverage"] = []) => [...a, ...b].reduce((l, r) => addCoverage(l, r.from, r.to), [] as ConversationInfo["coverage"]);

function uniteInfo(main: ConversationInfo, copy: ConversationInfo): ConversationInfo | null {
  const kept = Object.entries(copy.days).filter(([d, x]) => !main.days[d] || x.messages > main.days[d].messages);
  if (!kept.length) return null;
  // at là lúc file ngày đổi lần cuối: theo kho chính, vì file ngày ở bản sao vừa được gộp lại
  const days = Object.fromEntries(Object.entries({ ...main.days, ...Object.fromEntries(kept.map(([d, x]) => [d, { ...x, ...(main.days[d]?.at && { at: main.days[d].at }) }])) }).sort(([a], [b]) => (a < b ? -1 : 1)));
  const total = (k: "messages" | "images" | "files") => Object.values(days).reduce((n, d) => n + d[k], 0);
  return {
    ...main, days, coverage: ranges(main.coverage, copy.coverage), oldest: edge(main.oldest, copy.oldest, true), newest: edge(main.newest, copy.newest, false),
    totals: { messages: total("messages"), images: total("images"), files: total("files"), days: Object.keys(days).length },
  };
}

function uniteIndex(main: ConversationIndex, copy: ConversationIndex): ConversationIndex | null {
  const have = new Map(main.conversations.map((c) => [c.dir, c])), only = copy.conversations.filter((c) => !have.has(c.dir));
  if (!only.length) return null;
  return { ...main, conversations: [...main.conversations, ...only].sort((a, b) => (b.newest?.time ?? "").localeCompare(a.newest?.time ?? "") || a.dir.localeCompare(b.dir)) };
}

/** null: bản sao không có gì hơn, cứ chép bản của kho chính. Ném lỗi khi một trong hai không đọc ra được. */
export function unite(path: string, main: unknown, copy: unknown): unknown {
  if (DAY.test(path)) return uniteDay(main as DayFile, copy as DayFile);
  if (INFO.test(path)) return uniteInfo(main as ConversationInfo, copy as ConversationInfo);
  if (INDEX.test(path)) return uniteIndex(main as ConversationIndex, copy as ConversationIndex);
  return null;
}
