import { AppError } from "../core/errors.ts";
import type { Bytes } from "../core/types.ts";

export class StoreError extends AppError {}

/** Kho lưu trữ. Cố ý không có hàm xoá: lỗi phần mềm không thể làm mất bản backup. */
export interface Store {
  /** null khi chưa có file, hoặc file rỗng do lần ghi trước bị đứt */
  read(path: string): Promise<Blob | null>;
  write(path: string, data: Bytes | string | Blob): Promise<void>;
  /** Có file hay chưa, khi hỏi riêng rẻ hơn đọc cả file */
  has?(path: string): Promise<boolean>;
  /** Tên các mục con; mảng rỗng khi chưa có thư mục */
  list(dir: string): Promise<string[]>;
  /** Sắp đọc file trong những thư mục này. Kho nào hỏi gộp được nhiều thư mục trong một lần gọi thì làm sẵn ở đây */
  peek?(dirs: string[]): Promise<void>;
  /** Trong những ngày này của một cuộc, ngày nào đang nằm ở nơi giữ phần cũ chứ không có ở kho chính. Kho nào không có thì mọi ngày đều ở ngay đây */
  oldDays?(dir: string, days: string[]): Promise<Set<string>>;
  /** Đường dẫn mà files() sẽ báo cho một file đã ghi, khi kho phải rút ngắn những tên quá dài */
  kept?(path: string): string;
}

/** Một file trong kho. mark đổi khi nội dung đổi: giờ sửa ở thư mục trên máy, ETag ở S3 */
export interface FileEntry { path: string; size: number; mark: string; /** Mã của đúng những byte trong kho, khi kho tự tính sẵn cho */ sha256?: string; /** Như trên. Khác thì chưa chắc nội dung khác, vì ETag của S3 không phải lúc nào cũng là MD5 */ md5?: string }
/** Kho liệt kê được mọi file bên trong một thư mục, kể cả các thư mục con. Cần khi chuyển kho và chép bản sao. */
export interface ListedStore extends Store {
  files(dir: string): Promise<FileEntry[]>;
  /** Hỏi riêng một file, trả về như files(). null khi không có */
  stat(path: string): Promise<FileEntry | null>;
}

/** Phần giữ tạm. Chỉ ở đây mới có hàm xoá, và chỉ xoá những gì đã ghi xong vào kho. */
export interface HeldStore extends Store {
  keys(): Promise<string[]>;
  drop(paths: string[]): Promise<void>;
}

export const exists = async (store: Store, path: string) => (store.has ? store.has(path) : !!(await store.read(path)));

export async function readJson<T>(store: Store, path: string): Promise<T | null> {
  const blob = await store.read(path);
  if (!blob) return null;
  try { return JSON.parse(await blob.text()) as T; } catch {
    // Không ghi đè file không đọc được: có thể người dùng đã sửa tay
    throw new StoreError("other", `File ${path} không phải JSON hợp lệ. Hãy đổi tên file này rồi chạy lại.`);
  }
}
export const writeJson = (store: Store, path: string, value: unknown) => store.write(path, `${JSON.stringify(value, null, 2)}\n`);
export const writeJsonLines = (store: Store, path: string, lines: unknown[]) => store.write(path, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
