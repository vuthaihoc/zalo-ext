/** Icon trên thanh công cụ nói gì: chấm đỏ, dấu xanh, con mắt, đang chạy, có lỗi, chưa vào được Zalo, hay còn bao lâu tới lượt sau. */
const MINUTE = 60_000;
/** Dấu xanh hiện từng này sau khi backup xong, rồi nhường chỗ cho đếm ngược */
const FRESH = 5 * MINUTE;

/**
 * Còn bao lâu tới lượt sau, viết vừa ô chữ trên icon (chừng 4 ký tự): 3h, 20p. until: lúc chữ này hết đúng.
 * Trong giờ cuối cứ 5 phút đổi một lần, 10 phút cuối mới đếm từng phút, để khỏi đánh thức service worker mỗi phút suốt ngày.
 */
export function countdown(now: number, next: number): { text: string; until: number } | null {
  if (!(next > now)) return null;
  const min = Math.ceil((next - now) / MINUTE), at = (text: string, floor: number) => ({ text, until: next - floor * MINUTE });
  if (min <= 10) return at(`${min}p`, min - 1);
  if (min <= 55) { const n = Math.ceil(min / 5) * 5; return at(`${n}p`, n - 5); }
  const h = Math.round(min / 60);
  return at(`${h}h`, h > 1 ? h * 60 - 31 : 55);
}

export interface FaceFacts {
  now: number;
  /** Đang có lượt chạy */
  job: boolean;
  /** Tự động backup còn thiếu gì đó, hoặc lượt tự chạy gần nhất hỏng */
  dot: boolean;
  /** Lượt vừa rồi hỏng, hoặc đang giữ tạm vì chưa ghi được */
  trouble: boolean;
  /** Tự động backup đang bật và đủ điều kiện chạy */
  auto: boolean;
  /** Đang theo dõi Zalo và lưu tin mới */
  watching: boolean;
  /** Có lượt không vào được Zalo, từ đó chưa backup được */
  missed: boolean;
  next?: number;
  /** Lượt gần nhất xong trọn vẹn lúc nào */
  okAt?: number;
}
export interface Face { icon: "" | "-dot" | "-ok" | "-eye"; badge: string; /** Dấu ! là đang đợi Zalo mở, không phải lỗi */ waiting?: true; /** Phải vẽ lại lúc này */ until: number | null }
export function faceOf({ now, job, dot, trouble, auto, watching, missed, next, okAt }: FaceFacts): Face {
  if (dot || job || trouble) return { icon: dot ? "-dot" : "", badge: job ? "…" : dot ? "" : "!", until: null };
  // Đang theo dõi thì tin mới được lưu liên tục, nên dấu xanh hay đếm ngược không nói thêm được gì
  if (watching) return { icon: "-eye", badge: "", until: null };
  if (!auto) return { icon: "", badge: "", until: null };
  if (missed) return { icon: "", badge: "!", waiting: true, until: null };
  if (okAt && okAt <= now && now < okAt + FRESH) return { icon: "-ok", badge: "", until: okAt + FRESH };
  const left = next ? countdown(now, next) : null;
  return { icon: "", badge: left?.text ?? "", until: left?.until ?? null };
}
