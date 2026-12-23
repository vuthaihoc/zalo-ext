/** Tự động backup còn thiếu gì mới chạy được. Chỉ xét, không đọc ghi gì, để service worker (chấm đỏ) và giao diện (danh sách) luôn nói giống nhau. */
export type StepKey = "place" | "write" | "zalo" | "choose" | "on" | "last";
/** why: tình huống cụ thể của mục chưa xong, để giao diện hướng dẫn đúng việc */
export interface Step { key: StepKey; ok: boolean; why?: "later" | "connect" | "lost" | "check" | "open-only" }

export interface Facts {
  place: { kind: "local" | "s3" | "drive"; allowed: boolean } | null;
  /** Chrome cho ghi khi không mở trang nào. "maybe": vừa cho phép, phải đóng hết trang mới biết được */
  always: boolean | "maybe" | null;
  /** Đã đọc được tài khoản Zalo, và lần thử gần nhất không bị đăng xuất */
  zalo: boolean;
  /** Mọi cuộc trò chuyện đều đang tắt */
  nothing: boolean;
  on: boolean;
  /** Người dùng đã nói không cần tự động backup */
  skip: boolean;
  /** Lý do lượt tự chạy gần nhất chưa xong */
  problem?: string;
}

function write({ place, always }: Facts): Step["why"] {
  if (!place) return "later";
  if (place.kind !== "local") return place.allowed ? undefined : "connect";
  if (!place.allowed) return "lost";
  return always === true ? undefined : always === "maybe" ? "check" : "open-only";
}

export function readiness(f: Facts) {
  const why = write(f);
  const steps: Step[] = [
    { key: "place", ok: !!f.place },
    { key: "write", ok: !why, ...(why && { why }) },
    { key: "zalo", ok: f.zalo },
    ...(f.nothing ? [{ key: "choose", ok: false } as const] : []),
    { key: "on", ok: f.on },
  ];
  /** Cài đặt đã đủ. Lượt gần nhất hỏng thì cài đặt vẫn đủ, chỉ là chưa ổn. */
  const set = steps.every((s) => s.ok);
  if (set && f.problem) steps.push({ key: "last", ok: false });
  const ok = steps.every((s) => s.ok), quiet = !f.on && f.skip;
  /** dot: cần người dùng để ý. Đã nói không cần tự động thì chỉ nhắc khi còn chưa chọn nơi lưu. */
  return { steps, set, ok, quiet, dot: quiet ? !f.place : !ok };
}
