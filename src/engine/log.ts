import { writeJsonLines, type Store } from "../storage/store.ts";

/** Ghi một dòng nhật ký. Không bao giờ đưa nội dung tin, tên người, tên nhóm hay đường dẫn đầy đủ vào đây. */
export type Log = (event: string, data?: Record<string, unknown>) => void;

/** Lỗi đọc ghi có kèm đường dẫn, mà tên thư mục và tên ảnh có tên nhóm, tên người. Chỉ giữ phần mã đứng trước "__". */
export const scrub = <T>(data: T): T => JSON.parse(JSON.stringify(data).replace(/__[^\s/"'\\]+/g, "__…")) as T;

/**
 * Nhật ký chi tiết của một lượt chạy, để tìm lỗi. Ghi lại cả file mỗi 3 giây, nên lượt chạy bị giết giữa chừng vẫn còn dấu vết.
 * Mỗi lúc chỉ có một lần ghi, và nghỉ lâu gấp mười lần ghi trước, để lượt dài hàng giờ không ghi dồn dập.
 * Nhật ký hỏng thì bỏ qua, không được làm hỏng lượt backup.
 */
export function createLog(store: Store, path: string, now: () => number, /** Nghỉ ít nhất chừng này giữa hai lần ghi */ pause = 3000) {
  const lines: Record<string, unknown>[] = [];
  const start = now();
  let timer: ReturnType<typeof setTimeout> | undefined, busy: Promise<void> | null = null, rest = pause;
  const save = async () => {
    const began = now(), n = lines.length;
    await writeJsonLines(store, path, lines).catch(() => {});
    rest = Math.max(pause, (now() - began) * 10);
    busy = null;
    if (lines.length > n) later();
  };
  const write = () => { timer = undefined; return (busy ??= save()); };
  const later = () => { if (!busy) timer ??= setTimeout(() => void write(), rest); };
  const log: Log = (event, data) => {
    lines.push({ t: now() - start, event, ...(data && scrub(data)) });
    later();
  };
  /** Đợi lần ghi dở rồi ghi lần cuối */
  const close = async () => { await busy; clearTimeout(timer); await write(); clearTimeout(timer); };
  return { log, close };
}

/** Tên máy chủ, bỏ số thứ tự; đủ để biết ảnh lấy từ cụm nào mà không lộ đường dẫn. */
export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/\d+/g, "#"); } catch { return "?"; } };
