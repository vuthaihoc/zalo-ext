import type { Context, Message } from "./types.ts";

const MINUTE = 60_000;
const usable = (m: Message) => m.type === "text" && !m.recalled && m.text.trim() !== "";

/** Tìm đoạn chat giúp hiểu một ảnh gửi không kèm chú thích. `list` đã xếp theo thời gian. */
export function findContext(list: Message[], i: number): Context | undefined {
  const img = list[i];
  if (!img || img.text.trim()) return undefined;
  const near = (from: number, to: number) => list.filter((m) => usable(m) && m.ts >= from && m.ts <= to);
  const make = (source: Context["source"], found: Message[]): Context | undefined => {
    if (!found.length) return undefined;
    return { source, messageIds: found.map((m) => m.id), text: [...found.map((m) => m.text.trim()).join(" · ")].slice(0, 300).join("") };
  };
  const mine = (m: Message) => m.from === img.from;
  return make("reply", list.filter((m) => usable(m) && m.quote?.id === img.id).slice(0, 3))
    ?? make("same-sender-before", near(img.ts - 2 * MINUTE, img.ts).filter(mine).slice(-3))
    ?? make("same-sender-after", near(img.ts, img.ts + 2 * MINUTE).filter(mine).slice(0, 3))
    ?? make("others-before", near(img.ts - 5 * MINUTE, img.ts).filter((m) => !mine(m)).slice(-1));
}

/** Tính lại ngữ cảnh cho mọi ảnh, vì tin trả lời có thể đến sau. Tên file và EXIF đã lưu thì không đổi. */
export function withContext(list: Message[]): Message[] {
  return list.map((m, i) => {
    if (m.type !== "image") return m;
    const context = findContext(list, i);
    const { context: _old, ...rest } = m;
    return context ? { ...rest, context } : rest;
  });
}
