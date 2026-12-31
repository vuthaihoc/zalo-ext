import { withReactions } from "./reactions.ts";
import type { LinkCard, Media, Message } from "./types.ts";

export const messageKey = (m: Pick<Message, "id" | "cliMsgId">) => m.id || `c${m.cliMsgId}`;

/** So hai id dạng chuỗi số mà không đổi sang number (id dài hơn 2^53 sẽ sai). */
const byId = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
export const byTime = (a: Message, b: Message) => a.ts - b.ts || byId(a.id, b.id);

function mergeMedia(old: Media[] | undefined, next: Media[] | undefined) {
  if (!old || !next) return old ?? next;
  // Đã lưu thì giữ, kể cả khi Zalo đổi đường dẫn
  return next.map((n, i) => (old[i]?.status === "saved" ? old[i] : old[i]?.tries && n.status !== "saved" ? { ...n, tries: old[i].tries } : n));
}

/** Đã thử lấy ảnh của thẻ rồi thì giữ kết quả, khỏi lấy lại */
function mergeLink(old: LinkCard | undefined, next: LinkCard): LinkCard {
  if (old?.image === undefined) return next;
  const { thumb: _, ...l } = next;
  return { ...l, image: old.image ?? next.image ?? null };
}

/** Tin được trả lời bị thu hồi hay bị xoá thì Zalo thay luôn chữ trong phần trích bằng câu này */
const BLANKED = /^\[Tin nhắn đã (?:được thu hồi|bị x(?:óa|oá))\]$/;

/** Gộp tin mới đọc vào tin đã lưu. Không bao giờ bớt tin: Zalo không còn thì bản đã lưu vẫn giữ. */
export function merge(saved: Message[], incoming: Message[], seenAt: string): Message[] {
  const out = new Map(saved.map((m) => [messageKey(m), m]));
  for (const n of incoming) {
    const old = out.get(messageKey(n));
    if (!old) { out.set(messageKey(n), n.recalled ? { ...n, recalledAt: n.recalledAt ?? seenAt } : withReactions(n, n.reactions)); continue; }
    if (n.recalled || old.recalled) {
      // Tin thu hồi: Zalo xoá nội dung, ta giữ bản đã lưu và chỉ đánh dấu
      const media = mergeMedia(old.media, n.media?.some((x) => x.status === "saved") ? n.media : old.media);
      out.set(messageKey(n), { ...old, ...(media && { media }), recalled: true, recalledAt: old.recalledAt ?? n.recalledAt ?? seenAt, ...((n.deletedBy ?? old.deletedBy) !== undefined && { deletedBy: n.deletedBy || old.deletedBy || "" }) });
      continue;
    }
    // Bản mới có thể thiếu phần trả lời, nhắc tên khi cuộc này vừa tắt lưu tin nhắn; phần đã lưu thì giữ
    const m: Message = { ...(old.quote && { quote: old.quote }), ...(old.mentions && { mentions: old.mentions }), ...n };
    if (old.quote && n.quote && old.quote.id === n.quote.id && BLANKED.test(n.quote.text)) m.quote = old.quote;
    const media = mergeMedia(old.media, n.media);
    if (media) m.media = media;
    if (n.link) m.link = mergeLink(old.link, n.link);
    // Zalo không biết thì giữ lượt thích đã lưu; biết là đã bỏ hết thì bỏ theo
    out.set(messageKey(n), withReactions(m, n.reactions ?? old.reactions));
  }
  return [...out.values()].sort(byTime);
}
