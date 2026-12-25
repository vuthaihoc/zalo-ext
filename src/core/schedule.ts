/** Lịch tự động backup: mỗi ngày một lần, hoặc lặp lại sau từng khoảng. Giờ chạy theo đồng hồ của máy, không theo múi giờ của kho. */
import { addDays } from "./day.ts";

const MINUTE = 60_000;
/** Chờ một chút sau khi mở Chrome, để máy và mạng kịp sẵn sàng */
export const SOON = 2 * MINUTE;
/** Hỏng thì thử lại sau từng này, hết danh sách thì đợi đến hôm sau */
const RETRY = [10, 30, 120, 240].map((m) => m * MINUTE);
/** Mỗi ngày chỉ tự mở Zalo chừng này lần */
const OPENS = RETRY.length + 1;
const MAX_DAYS = 90;

export interface Tried {
  doneOn?: string;
  tries?: { day: string; n: number; at: number };
  /** Có lượt phải bỏ vì Zalo đang đóng, và từ đó chưa backup được lần nào: lúc của lượt đầu tiên bị bỏ */
  missed?: number;
  /** Ngày đã nhắc mở Zalo, để mỗi ngày chỉ nhắc một lần */
  nudged?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const localDay = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function clock(ts: number, time: string, plusDays = 0) {
  const d = new Date(ts), [h = 9, m = 0] = time.split(":").map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, h, m).getTime();
}

/** Lần chạy kế tiếp. `due` là đã quá giờ hôm nay mà chưa xong; khi đó hẹn cũ nào nằm giữa `from` và `at` vẫn dùng được. */
export function nextRun(now: number, time: string, s: Tried, every = 0): { at: number; due: boolean; from: number } {
  if (every) return nextRepeat(now, every * MINUTE, s);
  const today = localDay(now), planned = clock(now, time), tomorrow = clock(now, time, 1);
  if (now < planned) return { at: planned, due: false, from: planned };
  if (s.doneOn === today) return { at: tomorrow, due: false, from: tomorrow };
  const tries = s.tries?.day === today ? s.tries : null;
  if (!tries) return { at: now + SOON, due: true, from: now };
  const wait = RETRY[tries.n - 1];
  return wait ? { at: Math.max(tries.at + wait, now + SOON), due: true, from: tries.at + wait } : { at: tomorrow, due: false, from: tomorrow };
}

/** Lặp lại: tính từ lúc bắt đầu lượt trước. Hôm nay chưa lượt nào xong thì thử lại sớm hơn, theo cùng nhịp với lịch mỗi ngày. */
function nextRepeat(now: number, gap: number, s: Tried) {
  const t = s.tries && s.tries.at <= now ? s.tries : null, today = localDay(now); // đồng hồ máy bị chỉnh lùi thì bỏ mốc cũ
  const failed = t?.day === today && s.doneOn !== today ? t.n : 0, from = t ? t.at + Math.min(gap, RETRY[failed - 1] ?? gap) : now;
  return from > now ? { at: from, due: false, from } : { at: now + SOON, due: true, from };
}

/** Lượt lặp lại có được tự mở Zalo không. Hôm nay đã xong một lượt thì thôi: Zalo đóng thì chưa có gì mới, cứ vài phút lại bật một tab sẽ rất phiền. */
export const mayOpen = (now: number, s: Tried) => s.doneOn !== localDay(now) && (s.tries?.day === localDay(now) ? s.tries.n : 0) < OPENS;

/** Tới lượt mà Zalo đang đóng và không được tự mở: đợi lượt sau, nhớ là đang lỡ từ lúc nào. nudge: có nhắc người dùng không. Đã báo lỗi khác rồi thì thôi. */
export function miss(now: number, s: Tried & { problem?: string }): { part: Tried; nudge: boolean } {
  const day = localDay(now), nudge = s.nudged !== day && !s.problem;
  return { part: { tries: { day, n: s.tries?.day === day ? s.tries.n : 0, at: now }, missed: s.missed ?? now, ...(nudge && { nudged: day }) }, nudge };
}

/** Tên file báo cáo và nhật ký của lượt lặp lại: theo giờ trong ngày, hôm sau ghi đè, nên chạy cả năm cũng chỉ có tối đa 48 file. */
export const slotName = (ts: number) => { const d = new Date(ts); return `repeat-${pad(d.getHours())}${d.getMinutes() < 30 ? "00" : "30"}`; };

/** Ngày đầu tiên cần lấy: ngay sau ngày chốt gần nhất, nhưng luôn đọc lại cả tuần, vì tin có thể về máy muộn (máy vừa ngủ dậy, vừa có mạng lại). */
export function firstDay(today: string, closed: string | undefined) {
  const week = addDays(today, -7), next = closed ? addDays(closed, 1) : week, floor = addDays(today, -MAX_DAYS);
  const day = next < week ? next : week;
  return day < floor ? floor : day;
}

/** Ngày được chốt sau lượt trọn vẹn đầu tiên của một ngày. Chỉ chốt tới trước lượt liền trước, để đoạn nào cũng được đọc ít nhất hai lần ở hai ngày khác nhau. */
export const closeDay = (day: string, ranBefore: string | undefined) => addDays(ranBefore && ranBefore < day ? ranBefore : day, -1);

// ---- Bản sao ----

export interface Copied { /** Lúc bắt đầu lượt chép gần nhất */ tried?: number; /** Số lần bắt đầu mà chưa lần nào xong */ tries?: number; /** Lần gần nhất chép đủ */ done?: number; /** Người dùng bấm Dừng */ stopped?: true; /** Mọi thứ đổi trước lúc này đã sang bản sao: lúc bắt đầu lần gần nhất chép đủ */ seen?: number; /** Lần gần nhất xem lại toàn bộ hai nơi */ full?: number }
const DAY = 24 * 60 * MINUTE;
/** Mỗi tuần xem lại toàn bộ một lần. Trừ bớt nửa ngày để lượt hôm đó chạy sớm hơn tuần trước một chút thì vẫn tính */
const WEEK = 7 * DAY - DAY / 2;
/** Chỉ cần xem những gì đổi từ lúc nào. null là phải xem toàn bộ. Lùi lại một ngày, phòng khi đồng hồ của các máy lệch nhau */
export const copySince = (now: number, s: Copied) => (s.seen && s.full && s.full <= now && now - s.full < WEEK ? Math.min(s.seen, now) - DAY : null);
/** Chép hỏng thì thử lại sau từng này, rồi cứ 6 giờ một lần: ổ cứng rời có thể mấy ngày mới cắm lại */
const COPY_RETRY = [10, 30, 120, 360].map((m) => m * MINUTE);
/** Lúc tự chép sang bản sao, nếu không có lượt backup nào gọi trước. Bị ngắt giữa chừng thì chép tiếp sớm; bấm Dừng thì đợi tới hôm sau. */
export function nextCopy(now: number, s: Copied): number {
  const soon = now + SOON, tried = Math.min(s.tried ?? 0, now), done = Math.min(s.done ?? 0, now); // đồng hồ máy có thể vừa bị chỉnh lùi
  if (s.stopped) return Math.max(tried + DAY, soon);
  if (s.tries) return Math.max(tried + COPY_RETRY[Math.min(s.tries, COPY_RETRY.length) - 1]!, soon);
  return done && done >= tried ? Math.max(done + DAY, soon) : soon;
}
/** Vừa backup xong thì có chép luôn không: mỗi ngày một lần, và hôm nay người dùng đã bấm Dừng thì thôi */
export const copyAfterRun = (now: number, s: Copied) => !(s.done && localDay(s.done) === localDay(now)) && !(s.stopped && s.tried && localDay(s.tried) === localDay(now));
