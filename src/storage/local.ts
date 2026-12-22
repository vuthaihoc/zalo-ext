import type { Bytes } from "../core/types.ts";
import { StoreError, type Store } from "./store.ts";

function translate(e: unknown): StoreError {
  if (e instanceof StoreError) return e;
  const name = e instanceof DOMException || e instanceof Error ? e.name : "";
  switch (name) {
    case "NotAllowedError": case "SecurityError": return new StoreError("permission", "Chrome không còn cho ghi vào thư mục backup.");
    case "NotFoundError": return new StoreError("missing", "Không tìm thấy thư mục backup. Có thể nó đã bị xoá, đổi tên, hoặc ổ đĩa chưa cắm.");
    case "QuotaExceededError": return new StoreError("full", "Ổ đĩa đã đầy.");
    case "AbortError": return new StoreError("blocked", "Chrome chặn file này vì cho là không an toàn.");
    default: return new StoreError("other", e instanceof Error ? e.message : String(e));
  }
}

/** Thư mục trên máy, qua File System Access API. */
export class LocalStore implements Store {
  private dirs = new Map<string, Promise<FileSystemDirectoryHandle>>();
  constructor(private root: FileSystemDirectoryHandle) {}

  private dir(path: string, create: boolean): Promise<FileSystemDirectoryHandle> {
    if (!path) return Promise.resolve(this.root);
    const cached = this.dirs.get(path);
    if (cached) return cached;
    const cut = path.lastIndexOf("/");
    const p = this.dir(path.slice(0, Math.max(cut, 0)), create).then((d) => d.getDirectoryHandle(path.slice(cut + 1), { create }));
    this.dirs.set(path, p);
    p.catch(() => this.dirs.delete(path));
    return p;
  }

  private async at<T>(path: string, create: boolean, fn: (dir: FileSystemDirectoryHandle, name: string) => Promise<T>): Promise<T> {
    const cut = path.lastIndexOf("/");
    const run = async () => fn(await this.dir(path.slice(0, Math.max(cut, 0)), create), path.slice(cut + 1));
    try { return await run(); } catch (e) {
      // Thư mục con bị xoá giữa chừng: bỏ bộ nhớ đệm rồi thử lại một lần
      if (create && (e as Error)?.name === "NotFoundError") { this.dirs.clear(); return run(); }
      throw e;
    }
  }

  async read(path: string) {
    try {
      const file = await this.at(path, false, async (d, name) => (await d.getFileHandle(name)).getFile());
      return file.size ? file : null;
    } catch (e) {
      if ((e as Error)?.name === "NotFoundError") { await this.assertRoot(); return null; }
      throw translate(e);
    }
  }

  async write(path: string, data: Bytes | string | Blob) {
    try {
      await this.at(path, true, async (d, name) => {
        // Chrome ghi vào file tạm rồi mới thay file thật khi close()
        const w = await (await d.getFileHandle(name, { create: true })).createWritable();
        try { await w.write(data); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; }
      });
    } catch (e) { throw translate(e); }
  }

  async list(path: string) {
    try {
      const names: string[] = [];
      for await (const name of (await this.dir(path, false)).keys()) names.push(name);
      return names;
    } catch (e) {
      if ((e as Error)?.name === "NotFoundError") { await this.assertRoot(); return []; }
      throw translate(e);
    }
  }

  /** Phân biệt "chưa có file" với "cả thư mục gốc đã mất". */
  private async assertRoot() {
    try { for await (const _ of this.root.keys()) break; } catch (e) { throw translate(e); }
  }
}
