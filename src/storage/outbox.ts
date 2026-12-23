/**
 * Phần giữ tạm: khi thư mục backup chưa ghi được, lượt tự chạy ghi vào đây với cách xếp file y như kho thật,
 * rồi engine/flush.ts gộp vào kho khi ghi được trở lại. Nằm trong IndexedDB của extension, không mã hoá.
 */
import type { Bytes } from "../core/types.ts";
import type { HeldStore } from "./store.ts";
import { StoreError } from "./store.ts";

const LIMIT = 2 * 1024 ** 3;
const TABLE = "files";

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open("kho-chat-outbox", 1);
  r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

export class Outbox implements HeldStore {
  private db: Promise<IDBDatabase> | undefined;
  private used: Promise<number> | undefined;

  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await (this.db ??= open());
    try {
      return await new Promise<T>((ok, no) => {
        const t = db.transaction(TABLE, mode), r = fn(t.objectStore(TABLE));
        t.oncomplete = () => ok(r.result);
        t.onerror = t.onabort = () => no(t.error ?? r.error);
      });
    } catch (e) {
      throw (e as Error)?.name === "QuotaExceededError" ? new StoreError("full", "Ổ đĩa đã đầy nên không giữ tạm được.") : new StoreError("other", e instanceof Error ? e.message : String(e));
    }
  }

  async read(path: string) { const b = await this.tx<Blob | undefined>("readonly", (s) => s.get(path)); return b?.size ? b : null; }

  async write(path: string, data: Bytes | string | Blob) {
    const blob = data instanceof Blob ? data : new Blob([data]);
    const added = blob.size - ((await this.read(path))?.size ?? 0);
    // Đầy thì chỉ thôi nhận ảnh và video; tin nhắn nhẹ và quan trọng hơn nên luôn nhận
    if (path.includes("/media/") && (await this.size()) + added > LIMIT) throw new StoreError("blocked", "Phần giữ tạm đã đầy 2 GB. Hãy mở Nơi lưu để extension ghi được trở lại.");
    await this.tx("readwrite", (s) => s.put(blob, path));
    this.used = this.size().then((n) => n + added);
  }

  async list(dir: string) {
    const from = dir ? `${dir}/` : "";
    return [...new Set((await this.keys(from)).map((k) => k.slice(from.length).split("/")[0]!))];
  }

  keys(prefix = "") { return this.tx("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`))) as Promise<string[]>; }

  async drop(paths: string[]) {
    if (paths.length) await this.tx("readwrite", (s) => { let r!: IDBRequest; for (const p of paths) r = s.delete(p); return r; });
    this.used = undefined;
  }

  size(): Promise<number> {
    return (this.used ??= (async () => {
      const db = await (this.db ??= open());
      return new Promise<number>((ok, no) => {
        let sum = 0;
        const r = db.transaction(TABLE).objectStore(TABLE).openCursor();
        r.onsuccess = () => { const c = r.result; if (!c) return ok(sum); sum += (c.value as Blob).size; c.continue(); };
        r.onerror = () => no(r.error);
      });
    })());
  }
}
