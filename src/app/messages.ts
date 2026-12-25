import type { ErrorCode } from "../core/errors.ts";
import type { Overrides } from "../core/rules.ts";
import type { Account, ZaloConversation } from "../core/types.ts";
import type { Copied, Tried } from "../core/schedule.ts";
import type { CleanReport } from "../engine/clean.ts";
import type { MirrorReport, Near } from "../engine/mirror.ts";
import type { MoveProgress } from "../engine/move.ts";
import type { ShiftReport, Stage } from "../engine/shift.ts";
import type { Only, Progress, Reach, RunKind, RunReport, Settings } from "../engine/types.ts";
import type { GatherProgress, GatherReport } from "../library/gather.ts";
import type { Plan } from "../storage/place.ts";
import type { Command, Reply, Target } from "../zalo/protocol.ts";
import type { Batch, BatchResult } from "./live.ts";

/** Tin gửi tới service worker */
export type ToBackground =
  | { to: "bg"; type: "start"; kind: RunKind; only?: Only; reach?: Reach }
  /** Làm việc đã ghi bằng savePlan: chép giữa hai nơi, hoặc đổi vai trò. anyway: đã biết có file không chép được mà vẫn đổi */
  | { to: "bg"; type: "move"; anyway?: true }
  | { to: "bg"; type: "moved"; report: ShiftReport }
  /** Trang Cài đặt vừa tự đổi vai trò, vì không phải chép gì trước. main: có đổi kho chính */
  | { to: "bg"; type: "roles"; main: boolean }
  /** Người dùng bảo chép sang bản sao ngay. clean: chép xong thì dọn khỏi máy những gì gửi trước ngày này. force: kho chính đang thiếu nhiều file mà vẫn chép. forget: đã biết bản sao mất những file cũ nào */
  | { to: "bg"; type: "copy"; force?: true; forget?: true; clean?: string }
  /** stop: người dùng bấm Dừng. halt: sắp đổi kho chính hoặc bản sao, trả lời khi đã dừng hẳn */
  | { to: "bg"; type: "copy-stop" | "copy-halt" }
  | { to: "bg"; type: "copying"; copying: Copying }
  | { to: "bg"; type: "copied"; report: MirrorReport; cleaned?: CleanReport }
  /** Thư viện thấy tin cũ còn chưa có chữ để tìm. hand: người dùng vừa bấm */
  | { to: "bg"; type: "words"; hand?: true }
  | { to: "bg"; type: "words-stop" }
  | { to: "bg"; type: "wording"; wording: Wording }
  | { to: "bg"; type: "worded"; report: GatherReport }
  | { to: "bg"; type: "stop" }
  /** Bỏ qua cuộc trò chuyện đang tải tin cũ */
  | { to: "bg"; type: "skip" }
  | { to: "bg"; type: "sync" }
  /** Zalo chưa mở thì được tự mở không. hidden: ở khung ẩn trong trang ngầm. tab: ở tab nền. soon: Zalo đang tải, đợi nó một lát */
  | { to: "bg"; type: "connect"; hidden?: boolean; tab?: boolean; soon?: true }
  /** Người dùng sắp mở Zalo trong side panel */
  | { to: "bg"; type: "yield" }
  /** Một trang của extension sắp đóng: lúc không còn trang nào là lúc biết được quyền ghi có lâu dài không */
  | { to: "bg"; type: "closing" }
  /** Đóng hết trang của extension rồi mở lại trang cài đặt, để Chrome đưa ra lựa chọn "mỗi lần truy cập" */
  | { to: "bg"; type: "reopen" }
  | { to: "bg"; type: "zalo"; target: Target; cmd: Command; args: unknown }
  | { to: "bg"; type: "open"; accountId: string; key: string }
  /** Trang chạy ngầm nhờ lấy quyền Google của Chrome. old: quyền vừa bị từ chối. Trả lời TokenAnswer */
  | { to: "bg"; type: "google"; old?: string }
  | { to: "bg"; type: "progress"; job: Job }
  | { to: "bg"; type: "finished"; run: LastRun; held: Held | null };

/** Gửi tới các trang giao diện */
/** close: đóng trang. show: trang Cài đặt đang mở thì chuyển sang mục này và trả lời true. saved: Live mode vừa ghi thêm vào cuộc nằm ở thư mục này; dir rỗng là vừa xong một gói, ảnh đại diện và cách xếp có thể đã đổi */
export type ToPages = { to: "pages"; type: "close" } | { to: "pages"; type: "saved"; account: string; dir: string } | { to: "pages"; type: "words"; account: string; /** Tháng vừa có chữ để tìm */ month: string } | { to: "pages"; type: "show"; view: "place" | "backup" | "usage" };

export type ToOffscreen = { to: "offscreen"; type: "start"; kind: RunKind; only?: Only; reach?: Reach; settings: Settings; rules: Rules; closed: Record<string, string>; /** Tự chạy lại trong ngày đã có một lượt xong */ repeat: boolean; /** Lượt tự chạy: Zalo ẩn không được thì có mở ở tab nền không */ tab?: boolean; version: string } | { to: "offscreen"; type: "move"; anyway?: true; log: boolean; version: string } | { to: "offscreen"; type: "copy"; force?: true; forget?: true; clean?: string; /** Chỉ xem phần vừa đổi */ near?: Near; log: boolean; version: string } | { to: "offscreen"; type: "words"; /** Mở lại từng gói ra xem */ check?: true; log: boolean; version: string } | { to: "offscreen"; type: "stop" | "skip" | "copy-stop" | "copy-halt" | "words-stop" } | ToHidden | ToLive;
/** Zalo ẩn. open, close: mở, đóng. zalo-out: đang ở trang đăng nhập, do bridge.ts báo. zalo-state: trả lời HiddenState. zalo-ask: trả lời Reply */
export type ToHidden = { to: "offscreen"; type: "zalo-open" | "zalo-close" | "zalo-out" | "zalo-state" } | { to: "offscreen"; type: "zalo-ask"; cmd: Command; args: unknown };
/** live: ghi một gói nhỏ, xong thì trả lời LiveReply. rest: hết theo dõi, dừng gói đang dở và ghi nốt nhật ký. running: có lượt backup hoặc chuyển kho đang chạy không. mirroring: có đang chép sang bản sao không. gathering: có đang lấy chữ của tin cũ không */
export type ToLive = { to: "offscreen"; type: "live"; target: Target; account: Account; batch: Batch; settings: Settings; rules: Overrides; version: string } | { to: "offscreen"; type: "rest" | "running" | "mirroring" | "gathering" };
export type LiveReply = BatchResult;
export type ToPanel = { to: "panel"; cmd: Command; args: unknown };
export type Connected = Reply<{ target: Target; account: Account }>;
/** Nơi cuộc trò chuyện vừa được mở */
export type Opened = Reply<Target>;

/** Bản lúc build. Khác nhau giữa service worker và trang nghĩa là vừa build lại mà chưa tải lại extension. */
declare const __VERSION__: string;
export const VERSION = __VERSION__;

/** Luật riêng của từng cuộc, theo tài khoản. Nằm ở storage.local.rules */
export type Rules = Record<string, Overrides>;
/** Danh sách đọc được lần gần nhất, để mở mục Chọn nhóm khi Zalo đang đóng. Nằm ở storage.local.roster */
export interface Roster { account: Account; at: number; list: Pick<ZaloConversation, "id" | "type" | "name" | "blocked" | "last">[] }

/** Phần đang giữ tạm vì chưa ghi được vào thư mục. Nằm ở storage.local.held */
export interface Held { bytes: number }
/** Tình trạng tự động backup. Nằm ở storage.local.daily */
export interface DailyState extends Tried {
  /** Ngày cuối đã chốt, theo tài khoản */
  closed?: Record<string, string>;
  /** Ngày của lượt chạy trọn vẹn gần nhất, theo tài khoản */
  ran?: Record<string, string>;
  next?: number;
  /** Lý do lượt gần nhất chưa xong */
  problem?: string;
  /** Ngày đã báo lỗi, để không báo đi báo lại */
  told?: string;
}

/** Lần backup tất cả gần nhất, để biết còn dở không. Nằm ở storage.local.all */
export interface AllState { reach: Reach; startedAt: number; done: number; total: number; complete: boolean }

/** Lượt đang chạy, nằm trong storage.session. kind "move" là đang làm việc giữa các nơi lưu, tiến độ nằm ở move */
export interface Job { kind: RunKind | "move"; only?: Only; startedAt: number; stopping?: true; progress: Progress | null; move?: MoveProgress; /** "leave" thì tiến độ đếm theo cuộc trò chuyện */ stage?: Stage }
/** Việc giữa các nơi lưu gần nhất, để kể lại cho người dùng. report là null khi đang chạy hoặc bị tắt giữa chừng; còn dở hay không thì xem Plan trong storage/place.ts. Nằm ở storage.local.move, người dùng xem xong thì xoá */
export interface MoveState { do: Plan["do"]; from: string; to: string; startedAt: number; report: ShiftReport | null; /** Tin cũ không chép sang, nằm lại ở nơi cũ */ leave?: true; /** Nơi nhận để thường */ open?: true }
/** Đang chép sang bản sao. Chạy song song với backup nên không nằm trong Job. Nằm ở storage.session.copying */
export interface Copying { startedAt: number; stopping?: true; /** Chép xong thì dọn máy. true khi đang chép, "now" khi đang dọn, tiến độ lúc đó là của việc dọn */ cleaning?: true | "now"; progress: MoveProgress | null }
/** Lần dọn máy gần nhất. Nằm ở storage.local.cleaned */
export type CleanedState = CleanReport & { at: number };
/** Đang lấy chữ của tin cũ về để tìm. Nằm ở storage.session.wording */
export interface Wording { startedAt: number; stopping?: true; progress: GatherProgress | null }
/** Lần lấy chữ gần nhất chưa xong. Xong rồi thì không có. Nằm ở storage.local.words */
export interface WordsState { at: number; stopped?: true; error?: { code: string; message: string } }
/** Tình trạng bản sao. Nơi giữ bản sao nằm trong IndexedDB. Nằm ở storage.local.copy */
export interface CopyState extends Copied {
  /** Lúc thêm bản sao */
  at: number;
  /** Số đo của lần gần nhất chép đủ */
  last?: Pick<MirrorReport, "totalFiles" | "totalBytes" | "opened" | "held" | "left" | "failed"> & Partial<Pick<MirrorReport, "mended" | "healed" | "lost">>;
  /** Lần gần nhất không chép được. wait: còn chừng này file đợi chép */
  error?: NonNullable<MirrorReport["error"]> & { wait: number };
  /** Lúc báo ra ngoài gần nhất, để không báo đi báo lại */
  told?: number;
}
/** Lượt gần nhất, nằm trong storage.local */
export type LastRun = RunReport | { kind: RunKind; only?: Only; outcome: "failed"; startedAt: string; finishedAt: string; error: { code: ErrorCode; message: string } };

/** async để lỗi luôn rơi vào .catch: extension vừa tải lại thì sendMessage ném lỗi ngay chứ không trả về Promise hỏng */
export const send = async <T = unknown>(m: ToBackground): Promise<T> => chrome.runtime.sendMessage<ToBackground, T>(m);
