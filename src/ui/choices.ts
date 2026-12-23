import type { Job } from "../app/messages.ts";
import { convKey } from "../core/naming.ts";
import type { ConversationInfo, ZaloConversation } from "../core/types.ts";

/** Những việc làm được với cuộc này ngay lúc này. */
export function choices(conv: Pick<ZaloConversation, "id" | "type" | "blocked">, info: ConversationInfo | null, job: Job | null) {
  const own = !!job && job.only?.key === convKey(conv.type, conv.id), reached = info?.history?.end === "end";
  return {
    own,
    backup: !conv.blocked && !job,
    read: !!info && info.totals.messages > 0,
    /** Lấy tin cũ: máy chủ Zalo chỉ giữ của nhóm và Cloud của tôi */
    all: conv.blocked || reached ? null : conv.type === "group" || conv.type === "me" ? "Lấy toàn bộ tin cũ" : "Lưu mọi tin có trên máy này",
    note: conv.blocked ? "Cuộc này bật Chặn chia sẻ nên không backup được." : job?.kind === "move" ? "Đang chuyển bản backup sang nơi lưu mới. Đợi xong rồi bấm lại." : job && !own ? "Đang có một lượt backup khác. Đợi xong rồi bấm lại." : null,
  };
}
