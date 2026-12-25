/**
 * Chuỗi xác thực: địa chỉ và cách vào một nơi lưu, gói thành một dòng chữ để nối lại ở máy khác mà không phải điền từng ô.
 * Đây chỉ là cách viết gọn, không phải mã hoá: ai có chuỗi thì có khoá. Vì vậy nó chỉ đi qua bảng nhớ tạm khi người dùng tự bấm chép,
 * không nằm trong chrome.storage hay nhật ký. Mật khẩu và khoá mã hoá không nằm trong chuỗi.
 */
import type { Client } from "./google.ts";
import type { S3Config } from "./s3.ts";

export type Own = Client & { /** "" thì phải đăng nhập bằng cửa sổ Google */ refreshToken: string };
export type Ticket = { /** Nơi đó có mã hoá không */ seal: boolean } & (
  | { kind: "s3"; config: S3Config }
  | { kind: "drive"; path: string; email: string; /** Không có thì đăng nhập bằng tài khoản Google trong Chrome */ own?: Own }
);

const VERSION = 1;
export function writeTicket(t: Ticket): string {
  const bytes = new TextEncoder().encode(JSON.stringify(t));
  return `zalokeep${VERSION}_${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

const S3_KEYS = ["endpoint", "region", "bucket", "prefix", "accessKeyId", "secretAccessKey"] as const, OWN_KEYS = ["clientId", "clientSecret", "refreshToken"] as const;
/** Chỉ lấy đúng những ô đã biết, thiếu ô nào là hỏng: chuỗi có thể do người khác viết ra */
function pick<K extends string>(x: unknown, keys: readonly K[]): Record<K, string> {
  const from = x as Record<K, unknown>, out = {} as Record<K, string>;
  for (const k of keys) { const v = from[k]; if (typeof v !== "string") throw new Error(k); out[k] = v; }
  return out;
}
/** Ứng dụng chat hay ngắt dòng, thêm khoảng trắng hoặc dấu nháy quanh chuỗi, nên bỏ hết trước khi đọc */
export function readTicket(text: string): Ticket {
  const m = /^zalokeep(\d+)_(.*)$/.exec(text.replace(/[\s\u200b-\u200d\ufeff"'`“”‘’]+/g, ""));
  if (!m) throw new Error("Đây không phải chuỗi xác thực của ZaloKeep Pro. Chuỗi đúng bắt đầu bằng zalokeep1_");
  if (Number(m[1]) !== VERSION) throw new Error("Chuỗi này được tạo từ bản ZaloKeep Pro mới hơn. Hãy cập nhật extension rồi dán lại.");
  try {
    const x = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(m[2]!.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))) as Record<string, unknown>, seal = x.seal === true;
    if (x.kind === "s3") return { kind: "s3", seal, config: pick(x.config, S3_KEYS) };
    if (x.kind === "drive") return { kind: "drive", seal, ...pick(x, ["path", "email"]), ...(x.own !== undefined && { own: pick(x.own, OWN_KEYS) }) };
  } catch { /* báo chung ở dưới */ }
  throw new Error("Chuỗi bị thiếu hoặc sai vài ký tự. Hãy chép lại cả chuỗi.");
}
