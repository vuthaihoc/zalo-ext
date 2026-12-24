/**
 * Người dùng đã đồng ý cho đọc Zalo chưa. Chưa thì không phần nào của extension được đọc gì từ Zalo:
 * cửa chặn nằm ở zalo/bridge.ts, nơi mọi câu hỏi tới trang Zalo đều phải đi qua. Các chỗ khác chỉ hỏi trước để khỏi làm việc thừa.
 */
import type { Reply } from "../zalo/protocol.ts";

/** Đọc thêm loại dữ liệu mới, hay gửi tới nơi mới, thì tăng số này để hỏi lại. */
export const CONSENT = 3; // 2: thêm ảnh đại diện. 3: lưu được lên Google Drive
/** Nằm ở storage.local.agreed */
export interface Agreed { v: number; at: string }

export const isAgreed = (x: unknown) => Number((x as Agreed | null | undefined)?.v) >= CONSENT;
export const agreed = async () => isAgreed((await chrome.storage.local.get("agreed")).agreed);
export const agree = () => chrome.storage.local.set({ agreed: { v: CONSENT, at: new Date().toISOString() } satisfies Agreed });
export const NOT_AGREED: Extract<Reply, { ok: false }> = { ok: false, code: "consent", error: "Bạn chưa đồng ý cho ZaloKeep Pro đọc Zalo. Hãy bấm biểu tượng của extension để xem và chọn." };
