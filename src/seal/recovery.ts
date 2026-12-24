/** File chữ người dùng cất lại lúc bật mã hoá. Hai lệnh rclone trong này được test chạy thật, xem rclone.test.mjs. */
import { showCode } from "./key.ts";

export interface Where { /** Đường dẫn cho người đọc */ path: string; /** Viết trong lệnh rclone, ví dụ s3:my-bucket/zalo */ remote: string; /** Phải khai báo gì trong rclone trước; rỗng khi không cần */ setup: string }

/** Bọc trong nháy đơn khi có ký tự mà cửa sổ lệnh hiểu theo nghĩa khác, ví dụ dấu cách trong tên thư mục */
const quoted = (s: string) => (/^[\w./:=-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
export const commands = (code: string, remote: string) => [`rclone config create zalo crypt ${quoted(`remote=${remote}`)} filename_encoding=base64 password=${code} --obscure`, "rclone copy zalo: ./ZaloKeep"];

export const recoveryText = (code: string, { path, remote, setup }: Where, day: string) => `ZaloKeep Pro: mã khôi phục của bản backup mã hoá

Mã khôi phục:  ${showCode(code)}
Nơi lưu:       ${path}
Ngày ghi:      ${day}

Ai có mã này đọc được toàn bộ bản backup. Hãy cất ở nơi khác với bản backup.
Mất cả mật khẩu lẫn mã này thì không ai mở lại được, kể cả tác giả ZaloKeep Pro.

MỞ LẠI BẰNG ZALOKEEP PRO
Cài extension, vào Cài đặt, mục Nơi lưu, chọn đúng nơi lưu ở trên rồi nhập mã này.

MỞ LẠI KHI KHÔNG CÓ EXTENSION
Cài rclone (https://rclone.org)${setup && `, khai báo ${setup}`}, rồi chạy hai lệnh:

${commands(code, remote).join("\n")}

Gõ sai mã thì rclone không báo lỗi mà chỉ thấy kho trống. Chỉ nên đọc bằng rclone, đừng ghi vào kho.
`;
