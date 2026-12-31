export type Bytes = Uint8Array<ArrayBuffer>;
export type ConvType = "user" | "group" | "me" | "oa";

/** Cuộc trò chuyện như bộ đọc Zalo trả về. `key` là mã Zalo dùng (nhóm có tiền tố "g"), `id` là mã đã bỏ tiền tố. */
export interface ZaloConversation {
  key: string;
  id: string;
  type: ConvType;
  /** null khi Zalo không có tên trong danh bạ và danh sách nhóm */
  name: string | null;
  /** Đã bật "Chặn chia sẻ" */
  blocked: boolean;
  last: { id: string; ts: number } | null;
}

/** Tin nhắn thô. `type` là tên hằng số của Zalo (MSG_TEXT…), không phải số, vì số chỉ có nghĩa trong trang Zalo. */
export interface ZaloMessage {
  id: string;
  cliMsgId: string;
  /** "0" là chính mình */
  from: string;
  fromName: string;
  ts: number;
  type: string;
  ttl: number;
  e2ee: boolean;
  message: unknown;
  quote?: unknown;
  mentions?: unknown;
  /** Bỏ trống: không biết. Danh sách rỗng: từng có, nay đã bỏ hết */
  reactions?: ZaloReaction[];
  /** Chỉ có ở tin bị xoá với mọi người. uid "0" là chính mình, trống là Zalo không ghi ai */
  deletedBy?: { uid: string; name: string };
}

/** Một người thả một biểu tượng. uid "0" là chính mình. icon là mã của Zalo, ví dụ "/-heart" */
export interface ZaloReaction { uid: string; name: string; icon: string; count: number }
/** Lượt thích của một tin, kèm mã phía người gửi để biết tin thuộc ngày nào */
export interface ZaloReacted { id: string; cliMsgId: string; reactions: ZaloReaction[] }
/** Cách người dùng xếp các cuộc trò chuyện trong Zalo, theo khoá của Zalo. null: không đọc được */
export interface ZaloFolders { /** Mục "Khác" */ other: string[] | null; pinned: string[] | null; labels: { id: string; name: string; color: string; keys: string[] }[] | null }

export interface Account { id: string; name: string }

export type MessageType =
  | "text" | "image" | "gif" | "video" | "voice" | "file" | "sticker" | "link"
  | "contact" | "location" | "poll" | "call" | "system" | "unknown";

export type MediaKind = "image" | "video" | "voice" | "file";

export interface Media {
  kind: MediaKind;
  status: "saved" | "pending" | "expired" | "skipped" | "failed";
  reason?: string;
  path?: string;
  /** Tên gốc của file */
  name?: string;
  mime?: string;
  width?: number;
  height?: number;
  duration?: number;
  size?: number;
  /** Tính trên file gốc, trước khi chèn EXIF */
  sha256?: string;
  quality?: string;
  /** Số lần đã tải hỏng */
  tries?: number;
  /** Chỉ giữ khi chưa lưu được, để lần sau thử lại */
  urls?: { quality: string; url: string }[];
}

/** Thẻ xem trước của một link, do Zalo dựng. image: ảnh trong thẻ, đường dẫn trong kho; null là đã thử mà không có. thumb: địa chỉ ảnh đó ở máy chủ của Zalo, chỉ có trong lúc backup, không bao giờ ghi vào kho */
export interface LinkCard { url: string; title?: string; description?: string; image?: string | null; thumb?: string }

/** Ai đã thả biểu tượng này, và mấy lần. icon là mã của Zalo, ví dụ "/-heart" */
export interface Reaction { icon: string; by: Record<string, number> }

export interface Context { source: "reply" | "same-sender-before" | "same-sender-after" | "others-before"; messageIds: string[]; text: string }

export interface Message {
  id: string;
  cliMsgId: string;
  ts: number;
  time: string;
  from: string;
  type: MessageType;
  text: string;
  mentions?: { uid: string; pos: number; len: number }[];
  quote?: { id: string; from: string; fromName?: string; text: string };
  link?: LinkCard;
  sticker?: { id: number; catId: number };
  media?: Media[];
  reactions?: Reaction[];
  context?: Context;
  recalled?: true;
  /** Lần đầu extension thấy tin đã bị thu hồi */
  recalledAt?: string;
  /** Có mặt khi tin bị xoá chứ không phải người gửi thu hồi: mã người xoá, trống là Zalo không ghi ai. recalled vẫn là true */
  deletedBy?: string;
  /** Nội dung nguyên gốc của loại tin chưa hiểu hết */
  raw?: unknown;
}

export interface DayFile {
  schema: "khochat/day@1";
  accountId: string;
  conversation: { id: string; type: ConvType; name: string };
  date: string;
  timezone: string;
  closed: boolean;
  updatedAt: string;
  stats: { messages: number; images: number; files: number };
  participants: Record<string, { name: string; self?: true }>;
  messages: Message[];
}

/** Những loại nội dung và mức dung lượng áp dụng cho một lần lấy tin cũ */
export interface Kept { messages: boolean; image: boolean; video: boolean; voice: boolean; file: boolean; maxMB: { video: number; file: number } }

/** Vì sao thôi lấy tin cũ. end: đã tới tin đầu tiên. limit: tới mốc được yêu cầu. local: Zalo chỉ có tin trên máy này. stuck: Zalo không trả thêm */
export type HistoryEnd = "end" | "limit" | "local" | "stuck";

export interface ConversationInfo {
  schema: "khochat/conversation@1";
  id: string;
  type: ConvType;
  name: string;
  nameHistory: { name: string; until: string }[];
  dir: string;
  /** Khoảng ngày đã quét liên tục: phân biệt "không ai nhắn" với "chưa backup" */
  coverage: { from: string; to: string }[];
  oldest: { id: string; time: string } | null;
  newest: { id: string; time: string } | null;
  /** at: lúc nội dung file ngày đổi lần cuối, để Thư viện biết ngày nào phải đọc lại. Kho cũ chưa có. */
  days: Record<string, { messages: number; images: number; files: number; at?: string; /** Số ảnh, tệp tải hỏng còn nên thử lại */ pending?: number }>;
  /** Kết quả lần backup tất cả gần nhất: đã lùi tới ngày nào, và chạy hôm nào */
  history?: { from: string; end: HistoryEnd; /** Đã nối liền tới ngày này */ at: string; /** Lúc đó lưu những gì. Sau này bật thêm loại nội dung thì phải đi lại từ đầu */ kept?: Kept };
  totals: { messages: number; images: number; files: number; days: number };
  /** Đã ghi mọi lượt thích tới lúc này (ms, theo giờ của Zalo) */
  reactedAt?: number;
  /** Mọi tin ở đây đã được dồn sang thư mục này của cùng cuộc trò chuyện, xem engine/join.ts */
  joined?: string;
}

/** Ảnh đại diện đã lưu. path: file ảnh trong kho. src: đường dẫn ở máy chủ Zalo, để biết khi nào đổi ảnh. tried: ngày thử tải ảnh ở src mà không được */
export interface Avatar { path?: string; src: string; tried?: string }
export interface Avatars {
  schema: "khochat/avatars@1";
  updatedAt: string;
  /** Theo mã người, gồm cả trang OA */
  people: Record<string, Avatar>;
  /** Theo mã nhóm, không có tiền tố */
  groups: Record<string, Avatar>;
  /** Đã xét những người có tin trong kho từ trước */
  swept?: true;
}

/** text: chữ Zalo ghi cho nhãn, "" là không ghi gì. pack: tên bộ nhãn, "" là Zalo không có tên. path: tính từ thư mục tài khoản. tried: ngày gần nhất hỏi mà còn thiếu chữ hoặc hình */
export interface Sticker { path?: string; text?: string; pack?: string; tried?: string }
export interface Stickers {
  schema: "khochat/stickers@1";
  updatedAt: string;
  /** Khoá là <mã bộ>_<mã nhãn> */
  stickers: Record<string, Sticker>;
  /** Đã xét cả những tin lưu trước khi extension biết lưu hình nhãn */
  swept?: true;
}

/** Cách xếp các cuộc trò chuyện như trong Zalo. Khoá là g_123, u_456 */
export interface Folders {
  schema: "khochat/folders@1";
  updatedAt: string;
  other: string[] | null;
  pinned: string[] | null;
  labels: { id: string; name: string; color: string; conversations: string[] }[] | null;
}
