import type { DayFile, Message } from "./types.ts";

/** Tin này mất trên Zalo vì sao: người gửi thu hồi, hay bị ai xoá. Trong nhóm chỉ quản trị viên mới xoá được tin của người khác. */
export function whyGone(m: Message, day: Pick<DayFile, "participants" | "conversation">): string {
  if (m.deletedBy === undefined) return "đã thu hồi";
  if (!m.deletedBy) return "đã bị xoá";
  const who = day.participants[m.deletedBy];
  if (who?.self) return "bạn đã xoá";
  if (m.deletedBy === m.from) return "người gửi đã xoá";
  if (day.conversation.type !== "group") return `${who?.name || "người khác"} đã xoá`;
  return who?.name ? `quản trị viên ${who.name} đã xoá` : "một quản trị viên đã xoá";
}
