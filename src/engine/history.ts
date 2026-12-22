/**
 * Lấy tin cũ của một cuộc trò chuyện, dùng cho backup tất cả.
 * Zalo chỉ giữ tin cũ trên máy chủ cho nhóm và "Cloud của tôi"; chat cá nhân thì chỉ có tin sẵn trên máy này.
 */
import { AppError, type ErrorCode } from "../core/errors.ts";
import type { HistoryEnd } from "../core/types.ts";
import type { Deps, Mark } from "./types.ts";

/** Nhịp hỏi máy chủ Zalo, gần với tốc độ một người cuộn tay. Hỏi dồn dập có thể khiến tài khoản bị hạn chế. */
const PACE = { between: [1500, 3500], restEvery: 50, rest: [15_000, 30_000], retry: [10_000, 40_000] } as const;
/** Cứ chừng này lần tải thì lưu một đợt, để tắt máy giữa chừng cũng không mất */
const SAVE_EVERY = 10;
const between = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a);

/** Zalo từ chối ở nhiều cuộc liền nhau thì dừng cả lượt, không cố thêm. Dùng chung cho cả lượt chạy. */
export class Breaker {
  private refused = 0;
  ok() { this.refused = 0; }
  refuse() {
    if (++this.refused >= 3) throw new AppError("refused" satisfies ErrorCode, "Zalo không trả về tin cũ nữa, có thể do mất mạng hoặc bị giới hạn. Đã dừng để an toàn cho tài khoản. Những gì đã lấy đều được lưu, hãy chạy tiếp sau vài giờ.");
  }
}

export interface Walk { end: HistoryEnd | "stopped"; reached: Mark | null; loads: number; messages: number; /** Zalo từ chối; nơi gọi lưu xong rồi báo cho Breaker */ refused?: true }

/**
 * Đi lùi từ tin mới nhất tới khi hết tin, hoặc quá mốc `limit`. Đoạn nào Zalo đã tải từ trước thì Zalo tự bỏ qua, nên chạy lại rất nhanh.
 * `save` được gọi giữa chừng với mốc đã tới.
 */
export async function walkBack(deps: Deps, key: string, x: { limit: number | null; breaker: Breaker; onStep: (w: Walk) => void; save: (reached: Mark) => Promise<void> }): Promise<Walk> {
  const w: Walk = { end: "stopped", reached: null, loads: 0, messages: 0 };
  let fails = 0, still = 0;
  while (!deps.signal.aborted && !deps.skip?.()) {
    const r = await deps.zalo.older(key, w.reached);
    if (r.state === "none") return { ...w, end: "local" };
    if (r.state === "fail") {
      const wait = PACE.retry[fails++];
      deps.log("older-fail", { key: key.startsWith("g") ? `g_${key.slice(1)}` : key, tries: fails });
      if (wait === undefined) return { ...w, end: "stuck", refused: true };
      await deps.pause(wait);
      continue;
    }
    fails = 0;
    x.breaker.ok();
    const moved = !!r.mark && (!w.reached || r.mark.ts < w.reached.ts || (r.mark.ts === w.reached.ts && r.mark.id !== w.reached.id));
    if (moved) w.reached = r.mark;
    w.messages += r.got;
    if (r.asked) w.loads++;
    x.onStep(w);
    if (x.limit !== null && w.reached && w.reached.ts < x.limit) return { ...w, end: "limit" };
    if (r.state === "end") return { ...w, end: "end" };
    still = moved ? 0 : still + 1;
    if (still >= 3) return { ...w, end: "stuck" };
    if (!r.asked) continue; // đọc từ máy này thì không phải giãn nhịp
    if (w.loads % SAVE_EVERY === 0 && w.reached) await x.save(w.reached);
    await deps.pause(between(w.loads % PACE.restEvery === 0 ? PACE.rest : PACE.between));
  }
  return w;
}
