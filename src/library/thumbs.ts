/** Ảnh thu nhỏ cho lưới, cất trong trình duyệt. Mất cũng không sao, tạo lại từ ảnh gốc. Không cất vào kho, để kho khỏi thêm hàng vạn file nhỏ và bản sao vẫn giống hệt kho chính. */
import { AppError } from "../core/errors.ts";
import type { Reader } from "../core/reader.ts";
import type { Store } from "../storage/store.ts";
import { readKept } from "./keep.ts";
import type { Preview } from "./kinds.ts";
import { openSource } from "./source.ts";

/** all: tổng dung lượng được cất. plain: ảnh gốc nhỏ cỡ này thì dùng luôn. lines: mỗi lúc đọc mấy ảnh gốc */
export const THUMB = { all: 200 << 20, plain: 24 << 10, lines: 4 };
const DAY = 864e5;

export interface Shelf { get(path: string): Promise<ArrayBuffer | undefined>; put(path: string, data: ArrayBuffer): Promise<void>; size(): Promise<number>; clear(): Promise<void> }
interface Row { d: ArrayBuffer; n: number; /** Lần cuối được xem, chỉ ghi lại khi đã quá một ngày */ at: number }

let opening: Promise<Shelf> | undefined;
export const openThumbs = (): Promise<Shelf> => (opening ??= open().catch((e) => { opening = undefined; throw e; }));

async function open(): Promise<Shelf> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("kho-chat-thumbs", 1);
    // Mục lục "age" có cả dung lượng, nên cộng tổng và chọn ảnh để bỏ mà không phải đọc ảnh nào
    r.onupgradeneeded = () => r.result.createObjectStore("thumbs").createIndex("age", ["at", "n"]);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  db.onversionchange = () => { db.close(); opening = undefined; };
  const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
    const t = db.transaction("thumbs", mode, { durability: "relaxed" }), r = fn(t.objectStore("thumbs"));
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => no(t.error);
  });
  /** Cộng tổng, và nếu quá trần thì bỏ từ ảnh lâu không xem nhất cho tới khi còn chín phần mười. Tất cả trong một giao dịch, nên hai trang cùng dọn cũng không bỏ quá tay. */
  const count = (tidy: boolean) => new Promise<number>((ok, no) => {
    const t = db.transaction("thumbs", tidy ? "readwrite" : "readonly", { durability: "relaxed" }), s = t.objectStore("thumbs");
    let sum = 0;
    const each = (see: (c: IDBCursor, bytes: number) => boolean, end?: () => void) => { const r = s.index("age").openKeyCursor(); r.onsuccess = () => { const c = r.result; if (c && see(c, (c.key as [number, number])[1])) c.continue(); else end?.(); }; };
    each((_, n) => { sum += n; return true; }, () => { if (tidy && sum > THUMB.all) each((c, n) => { if (sum <= THUMB.all * 0.9) return false; s.delete(c.primaryKey); sum -= n; return true; }); });
    t.oncomplete = () => ok(sum);
    t.onerror = t.onabort = () => no(t.error);
  });
  let total: number | undefined, line: Promise<void> = Promise.resolve();
  const add = async (path: string, d: ArrayBuffer) => {
    total ??= await count(false);
    await run("readwrite", (s) => s.put({ d, n: d.byteLength, at: Date.now() } satisfies Row, path));
    total += d.byteLength;
    if (total > THUMB.all) total = await count(true);
  };
  return {
    get: async (path) => {
      const r = await run<Row | undefined>("readonly", (s) => s.get(path)), at = Date.now();
      if (r && at - r.at > DAY) void run("readwrite", (s) => s.put({ ...r, at }, path)).catch(() => {});
      return r?.d;
    },
    // Ghi lần lượt, để tổng luôn đúng
    put: (path, d) => { const mine = line.then(() => add(path, d)); line = mine.catch(() => {}); return mine; },
    size: () => count(false), clear: async () => { await run("readwrite", (s) => s.clear()); total = undefined; },
  };
}

/** Trả về ảnh cho một ô nhỏ: bản đã cất, hoặc thu nhỏ từ ảnh gốc rồi cất. Ô cuộn qua rồi thì thôi không làm nữa. */
export class Thumbs {
  private busy = 0;
  private line: { go: () => void; far: () => number }[] = [];
  /** Những file không làm được ảnh bìa: khỏi thử lại cho tới khi mở lại trang */
  private bare = new Set<string>();
  /** make: thu nhỏ một ảnh, null khi trình duyệt không giải mã được, lúc đó dùng ảnh gốc. cover: ảnh bìa của video hay tài liệu, null khi không làm được */
  constructor(private make: (b: Blob) => Promise<ArrayBuffer | null>, private shelf: () => Promise<Shelf> = openThumbs, private cover: (kind: Exclude<Preview, "image">, r: Reader) => Promise<ArrayBuffer | null> = async () => null) {}

  /** far: ô còn cách khung nhìn bao xa, gần nhất thì được làm trước. Trả về small: ảnh nhỏ, giữ lại để dùng tiếp được. "bare": có file nhưng không làm được ảnh. null: kho không có file này */
  async get(store: Store, path: string, signal: AbortSignal, far = () => 0, kind: Preview = "image"): Promise<{ blob: Blob; small: boolean } | "bare" | null> {
    if (this.bare.has(path)) return "bare";
    const kept = await this.shelf().then((s) => s.get(path)).catch(() => undefined);
    if (kept) return webp(kept);
    await this.turn(signal, far);
    try {
      if (kind !== "image") {
        const r = await openSource(store, path, signal);
        if (!r) return null;
        // Kho không đọc được thì phải báo; còn file hỏng hay có cấu trúc lạ thì chỉ là không có ảnh
        const made = await this.cover(kind, r).catch((e: unknown) => { signal.throwIfAborted(); if (e instanceof AppError) throw e; return null; });
        if (!made) { this.bare.add(path); return "bare"; }
        void this.shelf().then((s) => s.put(path, made)).catch(() => {});
        return webp(made);
      }
      const b = await readKept(store, path);
      if (!b) return null;
      if (b.size <= THUMB.plain) return { blob: b, small: true };
      const made = await this.make(b);
      if (!made) return { blob: b, small: false };
      void this.shelf().then((s) => s.put(path, made)).catch(() => {}); // hết chỗ thì lần sau làm lại
      return webp(made);
    } finally { this.busy--; this.next(); }
  }
  private turn(signal: AbortSignal, far: () => number) {
    signal.throwIfAborted();
    return new Promise<void>((ok, no) => {
      const me = { far, go: () => { signal.removeEventListener("abort", quit); ok(); } }, quit = () => { this.line = this.line.filter((x) => x !== me); no(signal.reason as Error); };
      this.line.push(me);
      signal.addEventListener("abort", quit, { once: true });
      this.next();
    });
  }
  private next() {
    while (this.busy < THUMB.lines && this.line.length) {
      const [me] = this.line.map((x) => [x, x.far()] as const).reduce((a, b) => (b[1] < a[1] ? b : a));
      this.line = this.line.filter((x) => x !== me);
      this.busy++;
      me.go();
    }
  }
}
const webp = (d: ArrayBuffer) => ({ blob: new Blob([d], { type: "image/webp" }), small: true });
