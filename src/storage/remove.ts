/**
 * Nơi duy nhất trong extension xoá file của bản backup, và chỉ dùng cho việc Dọn máy (engine/clean.ts) sau khi người dùng xác nhận.
 * Để riêng ở đây chứ không thêm vào Store: mọi phần khác không có cách nào xoá được gì, dù có lỗi. Chỉ xoá được ảnh, video, tin thoại và tệp trong thư mục trên máy.
 */
import type { FileEntry } from "./store.ts";

const MEDIA = /^\d+\/media\/(images|videos|voices|files)\/[^/]+$/;
export const removable = (path: string) => MEDIA.test(path);

/** false: file vừa đổi, không còn, hoặc đang bị chương trình khác giữ, nên để yên */
export async function removeMedia(root: FileSystemDirectoryHandle, f: FileEntry): Promise<boolean> {
  if (!removable(f.path)) throw new Error("Không được xoá file này.");
  const parts = f.path.split("/"), name = parts.pop()!;
  try {
    let dir = root;
    for (const p of parts) dir = await dir.getDirectoryHandle(p);
    const now = await (await dir.getFileHandle(name)).getFile();
    if (now.size !== f.size || String(now.lastModified) !== f.mark) return false;
    await dir.removeEntry(name);
    return true;
  } catch (e) {
    if (["NotFoundError", "NoModificationAllowedError", "InvalidModificationError"].includes((e as Error)?.name)) return false;
    throw e;
  }
}
