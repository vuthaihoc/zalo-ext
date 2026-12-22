/** Lịch backup hàng ngày. Giờ chạy theo đồng hồ của máy, không theo múi giờ của kho. */
import { addDays } from "./day.ts";

const MINUTE = 60_000;
/** Chờ một chút sau khi mở Chrome, để máy và mạng kịp sẵn sàng */
export const SOON = 2 * MINUTE;
/** Hỏng thì thử lại sau từng này, hết danh sách thì đợi đến hôm sau */
const RETRY = [10, 30, 120, 240].map((m) => m * MINUTE);
const MAX_DAYS = 90;

export interface Tried { doneOn?: string; tries?: { day: string; n: number; at: number } }

const pad = (n: number) => String(n).padStart(2, "0");
export const localDay = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function clock(ts: number, time: string, plusDays = 0) {
  const d = new Date(ts), [h = 9, m = 0] = time.split(":").map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, h, m).getTime();
}

/** Lần chạy kế tiếp. `due` là đã quá giờ hôm nay mà chưa xong; khi đó hẹn cũ nào nằm giữa `from` và `at` vẫn dùng được. */
export function nextRun(now: number, time: string, s: Tried): { at: number; due: boolean; from: number } {
  const today = localDay(now), planned = clock(now, time), tomorrow = clock(now, time, 1);
  if (now < planned) return { at: planned, due: false, from: planned };
  if (s.doneOn === today) return { at: tomorrow, due: false, from: tomorrow };
  const tries = s.tries?.day === today ? s.tries : null;
  if (!tries) return { at: now + SOON, due: true, from: now };
  const wait = RETRY[tries.n - 1];
  return wait ? { at: Math.max(tries.at + wait, now + SOON), due: true, from: tries.at + wait } : { at: tomorrow, due: false, from: tomorrow };
}

/** Ngày đầu tiên cần lấy: ngay sau ngày chốt gần nhất, nhưng luôn đọc lại cả tuần, vì tin có thể về máy muộn (máy vừa ngủ dậy, vừa có mạng lại). */
export function firstDay(today: string, closed: string | undefined) {
  const week = addDays(today, -7), next = closed ? addDays(closed, 1) : week, floor = addDays(today, -MAX_DAYS);
  const day = next < week ? next : week;
  return day < floor ? floor : day;
}

/** Ngày được chốt sau một lượt chạy trọn vẹn. Chỉ chốt tới trước lượt liền trước, để đoạn nào cũng được đọc ít nhất hai lần ở hai ngày khác nhau. */
export const closeDay = (day: string, ranBefore: string | undefined) => addDays(ranBefore && ranBefore < day ? ranBefore : day, -1);
