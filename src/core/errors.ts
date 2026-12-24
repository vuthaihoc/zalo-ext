export type ErrorCode =
  | "no-folder" | "permission" | "missing" | "full" | "blocked" | "network" | "key" | "conflict" | "shrunk" | "away"
  | "no-zalo" | "consent" | "login" | "silent" | "account" | "changed" | "refused" | "other";

/** Lỗi khiến cả lượt chạy không thể đi tiếp, kèm mã để giao diện đưa đúng nút sửa. */
export class AppError extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message); this.name = "AppError"; }
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
