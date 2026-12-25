import type { ErrorCode } from "../core/errors.ts";
import type { Account, ZaloConversation, ZaloFolders, ZaloMessage, ZaloReacted } from "../core/types.ts";
import type { Mark, Older } from "../engine/types.ts";

/** Các lệnh bộ đọc nhận. Tất cả đều chỉ đọc, trừ `older` và `open`. */
export interface Commands {
  /** Cuộc đang mở trên màn hình, và tin cũ nhất của nó mà Zalo có trên máy này. null khi không mở cuộc nào. */
  current: { args: Record<string, never>; value: { accountId: string; key: string; oldest: Mark | null } | null };
  /** Tình trạng trang Zalo, chỉ dùng cho nhật ký */
  health: { args: Record<string, never>; value: Record<string, unknown> };
  account: { args: Record<string, never>; value: Account };
  /** only: chỉ những cuộc này (khoá của Zalo), để khỏi đọc cả danh bạ */
  conversations: { args: { accountId: string; only?: string[] }; value: ZaloConversation[] };
  /** Tin cuối của những cuộc có tin từ `since` trở đi, để biết cuộc nào vừa đổi. Đọc nhẹ, hỏi vài giây một lần được */
  last: { args: { accountId: string; since: number }; value: Last[] };
  /** Những tin đã bị thu hồi, trong số tin gửi từ `since` trở đi */
  recalled: { args: { accountId: string; since: number }; value: { key: string; id: string; ts: number }[] };
  messages: { args: { accountId: string; key: string; from: number; to: number }; value: ZaloMessage[] };
  oldest: { args: { accountId: string; key: string }; value: Mark | null };
  /** Nhờ Zalo tải thêm một trang tin cũ về máy, bằng chính hàm Zalo dùng cho mục Ảnh/Video. Không mở cuộc trò chuyện nên không gửi "Đã xem". */
  older: { args: { accountId: string; key: string; before: Mark | null }; value: Older };
  /** Lượt thích gần nhất của từng cuộc, ms. Đọc mới, không dùng bản nhớ tạm */
  reacted: { args: { accountId: string }; value: Record<string, number> };
  /** Những tin có lượt thích thay đổi sau `after`, cũ trước. Nhiều quá thì trả từng phần */
  reactions: { args: { accountId: string; key: string; after: number }; value: { list: ZaloReacted[]; /** Đã tới lúc này */ upTo: number; more: boolean } };
  folders: { args: { accountId: string }; value: ZaloFolders };
  /** Đường dẫn ảnh đại diện, lấy từ những gì Zalo đã nhớ trên máy. Không hỏi máy chủ Zalo. */
  avatars: { args: { accountId: string; people: string[]; groups: string[] }; value: { people: Record<string, string>; groups: Record<string, string> } };
  /** Chữ, tên bộ và địa chỉ hình của nhãn dán. pack "": Zalo không có tên bộ đó; thiếu pack: lúc này chưa đọc được tên bộ nào. Nhãn nào máy này chưa có thì nhờ Zalo hỏi, y như khi nó hiện nhãn đó trên màn hình */
  stickers: { args: { accountId: string; list: { id: number; catId: number }[] }; value: Record<string, { text: string; pack?: string; urls?: string[] }> };
  /** Tin trong [from, to) đã lưu xong, bộ đọc thôi giữ hộ */
  saved: { args: { accountId: string; key: string; from: number; to: number }; value: true };
  /** Mở cuộc trò chuyện trên màn hình Zalo, y như tự bấm vào nó: Zalo sẽ báo đã xem. Chỉ gọi khi người dùng bấm nút. */
  open: { args: { accountId: string; key: string }; value: true };
}
/** state đổi mà mã tin giữ nguyên: vừa gửi xong, hoặc vừa bị thu hồi */
export interface Last { key: string; id: string; ts: number; state: "" | "sending" | "recalled" }
export type Command = keyof Commands;
/** Hạn trả lời của từng lệnh. Zalo tự thử lại vài lần khi tải tin cũ, mỗi lần tới 25 giây. */
export const limitOf = (cmd: string) => (cmd === "older" ? 90_000 : 20_000);
export type Reply<T = unknown> = { ok: true; value: T } | { ok: false; code: ErrorCode | "retry"; error: string };

/** Nơi Zalo đang mở: số của tab, khung nhúng trong side panel, hoặc khung ẩn trong trang ngầm. */
export type Target = number | "panel" | "hidden";
export const PANEL_PORT = "zalo-panel";
/** Tên của khung Zalo ẩn trong trang ngầm, và của đường dây nó nối ra, xem app/hidden.ts */
export const HIDDEN = "zalokeep-hidden";
/** Câu duy nhất phần chạy trong trang Zalo được tự nói với service worker: Zalo vừa mở */
export interface FromZalo { to: "bg"; type: "here" }
/** Nói chuyện giữa trang Zalo và khung xem tin cũ nằm trong nó. Mỗi khung một mã riêng, trang Zalo không biết mã này. */
export const OLD_PORT = "zalo-old";
export type ToFrame =
  /** Kho có tin nào cũ hơn `before` không? */
  | { t: "look"; n: number; accountId: string; key: string; before: Mark | null; /** Xem cả bản backup, không chỉ phần Zalo không còn */ whole?: true }
  /** Bảng nhỏ dưới nút ở đầu cuộc trò chuyện. conv null thì problem nói lý do */
  | { t: "card"; accountId: string; conv: ZaloConversation | null; problem?: string; dark: boolean }
  | { t: "shown"; focus: boolean; dark: boolean }
  | { t: "hidden" };
export type FromFrame =
  | { t: "ready" }
  /** locked: có, nhưng Chrome chưa cho đọc thư mục. count 0 là không có gì cũ hơn. */
  | { t: "found"; n: number; count: number; from: string; locked: boolean }
  /** Bảng nhỏ cao bao nhiêu */
  | { t: "size"; height: number }
  /** Mở cả bản backup của cuộc này trong vùng tin nhắn */
  | { t: "read" }
  /** Người dùng muốn quay về Zalo */
  | { t: "back" }
  /** Extension cần mọi trang của mình đóng lại */
  | { t: "remove" };
export const ZALO_URL = "https://chat.zalo.me/";
