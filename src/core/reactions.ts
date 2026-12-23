/** Lượt thích và các biểu tượng khác thả vào tin nhắn. */
import type { Message, Reaction, ZaloReaction } from "./types.ts";

/** Mã của Zalo → hình gần nhất. Mã lạ thì hiện nguyên mã, còn hơn là đoán. */
const EMOJI: Record<string, string> = {
  "/-strong": "👍", "/-weak": "👎", "/-heart": "❤️", "/-break": "💔", ":>": "😆", ":o": "😮", ":-((": "😭", ":-h": "😡", ":-*": "😘", ":')": "😂", ":d": "😁", ":b": "😛", ":p": "😛", ":(": "🙁", ":)": "🙂", ":((": "😢",
  "8-)": "😎", "/-rose": "🌹", "/-fade": "🥀", "/-ok": "👌", "/-v": "✌️", "/-thanks": "🙏", "_()_": "🙏", "/-punch": "👊", "/-shit": "💩", "/-no": "🙅", "/-loveu": "🤟", ":-bye": "👋", ":handclap": "👏", "/-bd": "🎂", "/-bome": "💣",
};
export const emojiOf = (icon: string) => EMOJI[icon] ?? EMOJI[icon.toLowerCase()] ?? icon;

const sum = (by: Record<string, number>) => Object.values(by).reduce((n, x) => n + x, 0);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Gom theo biểu tượng, nhiều nhất trước. Thứ tự luôn như nhau, để file không bị ghi lại khi chẳng có gì đổi. */
export function gather(list: ZaloReaction[], uid: (id: string) => string): Reaction[] {
  const all = new Map<string, Map<string, number>>();
  for (const r of list) {
    if (!r.icon || !(r.count > 0)) continue;
    const by = all.get(r.icon) ?? new Map<string, number>();
    by.set(uid(r.uid), (by.get(uid(r.uid)) ?? 0) + r.count);
    all.set(r.icon, by);
  }
  return [...all].map(([icon, by]) => ({ icon, by: Object.fromEntries([...by].sort(([a], [b]) => cmp(a, b))) }))
    .sort((a, b) => sum(b.by) - sum(a.by) || cmp(a.icon, b.icon));
}

/** Gắn lượt thích vào tin, luôn ở cùng một chỗ trong file. Danh sách rỗng là không còn ai thích. */
export function withReactions(m: Message, reactions: Reaction[] | undefined): Message {
  if (!reactions?.length && !m.reactions) return m;
  const { reactions: _old, context, ...rest } = m;
  return { ...rest, ...(reactions?.length && { reactions }), ...(context && { context }) };
}

/** people: bao nhiêu người đã thả. total: bao nhiêu lượt, như số Zalo hiện. icons: ba hình nhiều nhất */
export function summary(list: Reaction[] | undefined) {
  const people = new Set(list?.flatMap((r) => Object.keys(r.by)));
  return { people: people.size, total: list?.reduce((n, r) => n + sum(r.by), 0) ?? 0, icons: [...new Set(list?.map((r) => emojiOf(r.icon)))].slice(0, 3).join("") };
}
