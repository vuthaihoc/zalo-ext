import type { ErrorCode } from "../core/errors.ts";
import type { Account, Bytes, HistoryEnd, Media, ZaloConversation, ZaloFolders, ZaloMessage, ZaloReacted } from "../core/types.ts";
import type { StickerId } from "../core/stickers.ts";
import type { Log } from "./log.ts";
import { EVERYTHING, type Overrides, type Rule } from "../core/rules.ts";
import type { Store } from "../storage/store.ts";

export interface Settings {
  /** Áp dụng cho mọi cuộc trò chuyện chưa chỉnh riêng, kể cả cuộc mới */
  base: Rule;
  maxMB: { video: number; file: number };
  markdown: boolean;
  exif: boolean;
  /** Ghi cả đoạn chat ngữ cảnh vào ảnh */
  exifContext: boolean;
  /** Nhật ký chi tiết trong `_logs/`, để tìm lỗi */
  log: boolean;
  daily: Daily;
  /** Cuộn tới chỗ Zalo hết tin thì hiện tiếp tin từ bản backup */
  inZalo: boolean;
}
export interface Daily {
  on: boolean;
  /** Đã chủ động tắt hoặc nói không cần, nên không nhắc nữa */
  skip: boolean;
  /** Giờ của máy, "09:00". Chỉ dùng khi every là 0 */
  time: string;
  /** Số phút giữa hai lượt. 0: mỗi ngày một lần */
  every: number;
  /** Giới hạn riêng cho lượt tự chạy, vì video chiếm gần hết dung lượng */
  videoMB: number;
  /** Báo cả khi lưu được gì mới; lỗi thì luôn báo */
  notifyDone: boolean;
  /** Tự lưu tin mới trong lúc Zalo đang mở. Chưa chọn thì theo `on`: ai đã muốn tự động thì được cả phần này, còn người khác không bỗng dưng bị đọc suốt */
  live?: boolean;
}
export const isQuiet = (s: Settings) => s.daily.live ?? s.daily.on;
export const DEFAULTS: Settings = { base: EVERYTHING, maxMB: { video: 100, file: 50 }, markdown: true, exif: true, exifContext: true, log: true, daily: { on: false, skip: false, time: "09:00", every: 0, videoMB: 20, notifyDone: false }, inZalo: true };

/** Ghép với mặc định; hiểu cả cách lưu của bản 0.1, khi video và file còn là { on, maxMB }. */
export function readSettings(stored: unknown): Settings {
  const s = (stored ?? {}) as Partial<Settings> & { voice?: boolean; video?: { on: boolean; maxMB: number }; file?: { on: boolean; maxMB: number } };
  const { voice, video, file, ...rest } = s;
  const base = { ...EVERYTHING, ...(voice !== undefined && { voice }), ...(video && { video: video.on }), ...(file && { file: file.on }), ...s.base };
  return { ...DEFAULTS, ...rest, base, daily: { ...DEFAULTS.daily, ...s.daily }, maxMB: { ...DEFAULTS.maxMB, ...(video && { video: video.maxMB }), ...(file && { file: file.maxMB }), ...s.maxMB } };
}

/** Vị trí của một tin trong cuộc trò chuyện */
export interface Mark { id: string; ts: number }
/**
 * more: còn tin cũ hơn. end: hết. none: Zalo không giữ tin cũ của cuộc này trên máy chủ. fail: không tải được, thử lại sau.
 * asked: có hỏi máy chủ Zalo hay chỉ đọc trên máy. got: số tin vừa nhận.
 */
export interface Older { state: "more" | "end" | "none" | "fail"; mark: Mark | null; got: number; asked: boolean }

export interface ZaloSource {
  account(): Promise<Account>;
  conversations(): Promise<ZaloConversation[]>;
  /** Tin có ts trong [from, to) */
  messages(key: string, from: number, to: number): Promise<ZaloMessage[]>;
  /** Tin cũ nhất đang có trên máy này */
  oldest(key: string): Promise<Mark | null>;
  /** Nhờ Zalo tải thêm một trang tin cũ hơn mốc này về máy; null là từ tin mới nhất */
  older(key: string, before: Mark | null): Promise<Older>;
  /** Lượt thích gần nhất của từng cuộc, ms */
  reacted?(): Promise<Record<string, number>>;
  /** Những tin có lượt thích thay đổi sau `after` */
  reactions?(key: string, after: number): Promise<{ list: ZaloReacted[]; upTo: number; more: boolean }>;
  /** Mục Khác, ghim, nhãn Phân loại */
  folders?(): Promise<ZaloFolders>;
  /** Đường dẫn ảnh đại diện mà Zalo đang nhớ, theo mã. Ai không có thì không có trong kết quả */
  avatars?(people: string[], groups: string[]): Promise<{ people: Record<string, string>; groups: Record<string, string> }>;
  /** Chữ, tên bộ và địa chỉ hình của nhãn dán, khoá là <mã bộ>_<mã nhãn>. Nhãn nào Zalo không trả lời thì không có trong kết quả */
  stickers?(list: StickerId[]): Promise<Record<string, { text: string; pack?: string; urls?: string[] }>>;
  /** Tin trong [from, to) đã nằm yên trong kho, phía Zalo không cần giữ hộ nữa */
  saved?(key: string, from: number, to: number): Promise<unknown>;
}

export type MediaFailure = "expired" | "too-big" | "failed";
export class MediaError extends Error { constructor(readonly kind: MediaFailure, message: string) { super(message); } }
/** stop: thôi tải khi lượt chạy phải dừng. from: địa chỉ thật sự trả về file, sau khi máy chủ chuyển hướng */
export type FetchMedia = (url: string, maxBytes: number, stop?: AbortSignal) => Promise<{ bytes: Bytes; mime: string; from?: string }>;

export interface Progress { done: number; total: number; current: string; messages: number; images: number; files: number; /** Đang lùi tới ngày này, và số tin vừa nhận */ back?: { day: string; messages: number } }

/** today: bấm nút. daily: tự chạy theo lịch. one: riêng một cuộc trò chuyện. all: lùi về tin cũ nhất có thể. live: vài cuộc vừa có tin mới, khi Thư viện đang mở */
export type RunKind = "today" | "daily" | "one" | "all" | "live";
/** Một gói nhỏ của lượt live. Không ghi báo cáo vào `_runs/`. */
export interface Part {
  /** Khoá của Zalo (g123, 456) → đọc từ ngày nào tới nay */
  since: Record<string, string>;
  /** Ghi cả mục Khác, ghim, nhãn */
  order?: boolean;
  /** Những người, nhóm và nhãn dán đã xét hình trong lần mở Thư viện này. Dùng chung giữa các gói */
  met: Set<string>;
  /** Xong một cuộc. dir: thư mục của nó nếu có gì vừa được ghi. again: Zalo chưa ghi xong tin mới nhất xuống máy, hoặc cuộc này bị lỗi. blocked: bật Chặn chia sẻ nên không lưu */
  note: (key: string, r: { dir?: string; again?: boolean; blocked?: boolean }) => void;
}
/** Kết quả một lần tải hỏng, để các gói live sau khỏi tải lại ngay */
export type Tired = Map<string, Pick<Media, "status" | "reason" | "tries">>;
/** Phạm vi của backup tất cả. since: không lùi quá ngày này; null là xa nhất có thể */
export interface Reach { since: string | null; scope: "all" | "group" | "user" }
/** Cuộc trò chuyện cần backup riêng: khoá như g_123, và số ngày tính cả hôm nay */
export interface Only { key: string; days: number }

export interface RunReport {
  schema: "khochat/run@1";
  kind: RunKind;
  /** Khoảng ngày đã đọc, tính cả hai đầu */
  since: string;
  day: string;
  startedAt: string;
  finishedAt: string;
  account: Account;
  outcome: "done" | "stopped" | "failed";
  /** Lý do dừng khi outcome là "failed" */
  error?: { code: ErrorCode; message: string };
  totals: { conversations: number; messages: number; newMessages: number; images: number; files: number };
  /** off: cuộc trò chuyện bạn đã tắt */
  skipped: { off: number; blocked: number; e2ee: number; selfDestruct: number; media: number };
  /** Zalo báo có tin mới hơn trong ngày nhưng kho trên máy của Zalo chưa có */
  incomplete: { id: string; name: string; lastAt: string }[];
  mediaFailed: { conversation: string; time: string; what: string; reason: string }[];
  errors: { conversation: string; message: string }[];
  /** Lý do thư mục chưa ghi được, khi lượt này nằm ở phần giữ tạm */
  held?: string;
  /** Có khi chỉ backup riêng một cuộc trò chuyện */
  only?: Only;
  /** Backup tất cả: từng cuộc đã lùi tới đâu */
  reached?: { key: string; name: string; from: string | null; end: HistoryEnd; loaded: number }[];
}

export interface Deps {
  zalo: ZaloSource;
  store: Store;
  /** Vẫn ghi được sau khi bấm Dừng, để kịp ghi mục lục và báo cáo */
  closing?: Store;
  fetchMedia: FetchMedia;
  /** Mã những người có tin trong kho, theo mục lục Thư viện. Rỗng khi chưa mở Thư viện lần nào */
  known?: () => Promise<string[]>;
  /** Mọi nhãn dán trong các tin đã lưu. null khi chưa có mục lục Thư viện để tra */
  stickers?: () => Promise<string[] | null>;
  settings: Settings;
  /** Luật riêng của từng cuộc trong tài khoản này, khoá là g_123, u_456 */
  rules: Overrides;
  now: () => number;
  onProgress: (p: Progress) => void;
  signal: AbortSignal;
  /** Chờ, nhưng thôi chờ ngay khi bấm Dừng hoặc Bỏ qua */
  pause: (ms: number) => Promise<void>;
  /** Người dùng vừa bấm "Bỏ qua cuộc này" */
  skip?: () => boolean;
  /** Ảnh, tệp vừa tải hỏng thì để lúc khác. Chỉ lượt live cần, vì nó ghi lại cùng một ngày rất nhiều lần */
  tired?: Tired;
  log: Log;
}
