/**
 * Lớp bọc mã hoá quanh một kho bất kỳ. Phía trên thấy tên và nội dung thường, kho thật chỉ nhận bản đã mã hoá.
 * Kho thật vẫn tự so ETag, sha256 hay giờ sửa trên đúng những byte nằm trong kho, nên phần phát hiện máy khác ghi đè không đổi.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { AppError } from "../core/errors.ts";
import type { Bytes } from "../core/types.ts";
import { KEY_FILE, readKeyFile, type KeyFile } from "../seal/key.ts";
import { Damaged, HEAD_BYTES, looksSealed, openBlob, openBlocks, openHead, openName, plainSize, sealBlob, sealedRange, sealName, type Head, type Keys } from "../seal/rclone.ts";
import { partOf, StoreError, type FileEntry, type ListedStore } from "./store.ts";
import { typeOf } from "./types.ts";

const utf8 = new TextEncoder();
/**
 * Tên mã hoá dài hơn tên gốc một phần ba, nên tên quá dài phải rút ngắn: giữ phần đầu và đuôi, ở giữa là ~ và 12 ký tự băm của tên đầy đủ.
 * Cùng một tên luôn rút ra cùng kết quả, nên đọc lại bằng tên đầy đủ vẫn đúng file.
 */
export function shorten(name: string, max: number) {
  const all = utf8.encode(name);
  if (all.length <= max) return name;
  const tail = `~${bytesToHex(sha256(all)).slice(0, 12)}${/\.[A-Za-z0-9_-]{1,11}$/.exec(name)?.[0] ?? ""}`;
  // stream: chữ bị cắt giữa chừng thì bỏ hẳn, không để lại ký tự lạ
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(all.subarray(0, max - tail.length), { stream: true }) + tail;
}

/** Một kho hoặc thường hết, hoặc mã hoá hết. Bật mã hoá ở chỗ đang có bản thường thì bản mã hoá nằm trong thư mục con này. */
export const SUB = "ma-hoa";
/** Trong một kho chưa biết là thường hay mã hoá có gì */
export interface Found {
  /** Số tài khoản Zalo có bản backup thường ở đây */
  accounts: number;
  /** File khoá, khi kho này được mã hoá */
  lock: KeyFile | null;
  /** Tên trông như đã mã hoá mà không có file khoá: có lẽ file đó đã bị xoá mất */
  strange: string[];
  /** Có thư mục con SUB */
  sub: boolean;
}
export const countAccounts = (names: string[]) => names.filter((n) => /^\d+$/.test(n)).length;
export async function lookInto(store: ListedStore): Promise<Found> {
  const names = await store.list(""), blob = names.includes(KEY_FILE) ? await store.read(KEY_FILE) : null;
  return { accounts: countAccounts(names), lock: blob && readKeyFile(await blob.text()), strange: blob ? [] : names.filter(looksSealed), sub: names.includes(SUB) };
}
/** Vừa thử một chỗ xong: dùng chỗ đó hay thư mục con SUB? there: thử thư mục con. seal: người dùng muốn mã hoá. */
export async function pickHome<T extends { found: Found }>(here: T, seal: boolean, there: () => Promise<T>): Promise<T> {
  const { accounts, lock, strange, sub } = here.found;
  // Bản thường đã xoá, chỉ còn bản mã hoá trong thư mục con: máy khác điền chỗ cũ thì vẫn phải tìm ra
  if (lock || strange.length || !(accounts ? seal : sub)) return here;
  const inner = await there();
  return accounts || inner.found.lock ? inner : here;
}

/** Đổi đường dẫn đã mã hoá về đường dẫn thường, cho kho nào cần biết đó là loại file gì. Phần không giải được thì để nguyên. */
export function plainPaths(keys: Keys) {
  const seen = new Map<string, string>();
  return (path: string) => path.split("/").map((p, i, all) => {
    const had = seen.get(p) ?? openName(keys, p) ?? p;
    if (i < all.length - 1) seen.set(p, had); // chỉ nhớ tên thư mục, tên file thì quá nhiều
    return had;
  }).join("/");
}

const same = (a: KeyFile, b: KeyFile) => JSON.stringify(a) === JSON.stringify(b);

/** Báo lỗi thay vì coi như chưa có file, để nơi gọi không ghi đè lên */
const spoiled = (path: string, e: unknown) => (e instanceof Damaged ? new StoreError("other", `File ${path} trong kho mã hoá không còn nguyên vẹn (${e.message}). Extension không đọc và không ghi đè file này.`) : e);

export class SealedStore implements ListedStore {
  has?: (path: string) => Promise<boolean>;
  peek?: (dirs: string[]) => Promise<void>;
  /** Tên thư mục đã tính, theo cả hai chiều. Tên file thì quá nhiều để nhớ, và ít khi gặp lại. */
  private sealedDirs = new Map<string, string>();
  private openDirs = new Map<string, string | null>();
  private checked: Promise<boolean> | undefined;
  private restored: Promise<void> | undefined;

  /** file: bản của file khoá mà máy này đang giữ. learn: máy khác đã đổi mật khẩu, đây là file mới */
  constructor(private raw: ListedStore, private keys: Keys, private file: KeyFile, private learn?: (file: KeyFile) => void) {
    if (raw.has) this.has = async (path) => { await this.ready(); return raw.has!(this.at(path).sealed); };
    if (raw.peek) this.peek = async (dirs) => { await this.ready(); return raw.peek!(dirs.map((d) => this.at(d).sealed)); };
  }

  async read(path: string) {
    await this.ready();
    const at = this.at(path), blob = await this.raw.read(at.sealed);
    if (!blob) return null;
    try {
      const plain = await openBlob(this.keys, at.path, blob, typeOf(path));
      return plain.size ? plain : null;
    } catch (e) { throw spoiled(path, e); }
  }

  /** Phần đầu của những file vừa đọc từng đoạn: đoạn nào cũng cần tới nó để giải mã */
  private heads = new Map<string, Head & { sealed: number }>();
  async part(path: string, from: number, to: number) {
    await this.ready();
    const at = this.at(path), want = sealedRange(from, to);
    for (;;) {
      const had = this.heads.get(at.sealed), start = had || from ? want.from : 0, got = await partOf(this.raw, at.sealed, start, want.to);
      if (!got) return null;
      let bytes = new Uint8Array(await got.data.arrayBuffer()), head = had;
      try {
        // Máy khác vừa ghi lại file này thì phần đầu đã nhớ là của bản cũ
        if (had && had.sealed !== got.size) { this.heads.delete(at.sealed); continue; }
        if (!head) {
          const first = start ? await partOf(this.raw, at.sealed, 0, HEAD_BYTES) : null, top = start ? first && new Uint8Array(await first.data.arrayBuffer()) : bytes.subarray(0, HEAD_BYTES);
          if (!top) return null;
          head = { ...openHead(this.keys, at.path, top, got.size), sealed: got.size };
          if (this.heads.size >= 200) this.heads.delete(this.heads.keys().next().value!);
          this.heads.set(at.sealed, head);
        }
        if (!head.size) return null;
        if (!start) bytes = bytes.subarray(want.from);
        const plain = openBlocks(this.keys, head, want.first, bytes), skip = from % 65536;
        return { data: new Blob([plain.subarray(skip, skip + to - from)]), size: head.size };
      } catch (e) {
        // Cũng có thể vừa được ghi lại mà cỡ vẫn thế
        if (had && e instanceof Damaged) { this.heads.delete(at.sealed); continue; }
        throw spoiled(path, e);
      }
    }
  }

  async write(path: string, data: Bytes | string | Blob) {
    await this.settle();
    const at = this.at(path);
    await this.raw.write(at.sealed, await sealBlob(this.keys, at.path, data instanceof Blob ? data : new Blob([data])));
  }

  /** Ghi file khoá nếu kho chưa có. Luôn chạy trước khi ghi thứ gì khác, để không bao giờ có dữ liệu mà không có file khoá. */
  async settle() {
    if (!(await this.ready())) await (this.restored ??= this.putKey(this.file).catch(async (e: unknown) => {
      this.restored = this.checked = undefined;
      // Nơi khác vừa ghi trước, kể cả một kết nối khác của chính lượt này: xem lại, đúng khoá thì đi tiếp
      if (!(e instanceof StoreError) || e.code !== "conflict" || !(await this.ready())) throw e;
    }));
  }
  private putKey = (file: KeyFile) => this.raw.write(KEY_FILE, `${JSON.stringify(file, null, 2)}\n`);
  /** Thay file khoá, khi đổi mật khẩu. Không đụng tới file nào khác. */
  async relock(file: KeyFile) {
    if (file.id !== this.keys.id || file.maxName !== this.file.maxName) throw new StoreError("key", "File khoá mới không phải của kho này.");
    await this.ready(); // đọc file đang có, để kho thật biết mà không ghi đè lên bản máy khác vừa đổi
    await this.putKey(file);
    const back = await this.raw.read(KEY_FILE);
    if (!back || !same(readKeyFile(await back.text()), file)) throw new StoreError("other", "Ghi được file khoá nhưng đọc lại không khớp. Hãy thử lại.");
    this.file = file;
  }

  kept = (path: string) => this.at(path).path;

  async list(dir: string) {
    await this.ready();
    return (await this.raw.list(this.at(dir).sealed)).flatMap((n) => openName(this.keys, n) ?? []);
  }

  async files(dir: string) {
    await this.ready();
    return (await this.raw.files(this.at(dir).sealed)).flatMap((f): FileEntry[] => {
      const parts = f.path.split("/"), name = openName(this.keys, parts.pop()!), dirs = parts.map((d) => this.openDir(d));
      // Cỡ gốc, để nơi gọi so được với kho thường. File hỏng thì không tính ngược được: giữ cỡ thật, lúc đọc sẽ báo.
      return name === null || dirs.includes(null) ? [] : [{ path: [...dirs, name].join("/"), size: plainSize(f.size) ?? f.size, mark: f.mark }];
    });
  }

  async stat(path: string) {
    await this.ready();
    const f = await this.raw.stat(this.at(path).sealed);
    return f && { path, size: plainSize(f.size) ?? f.size, mark: f.mark };
  }

  private openDir(sealed: string) {
    if (!this.openDirs.has(sealed)) this.openDirs.set(sealed, openName(this.keys, sealed));
    return this.openDirs.get(sealed) as string | null;
  }

  /** Đường dẫn trong kho thật, và đường dẫn thường sau khi rút ngắn: cái sau được gắn vào nội dung file */
  private at(path: string) {
    const parts = path.split("/").map((p) => shorten(p, this.file.maxName)), last = parts.length - 1;
    const sealed = parts.map((p, i) => {
      if (!p) return p;
      const had = this.sealedDirs.get(p);
      if (had !== undefined) return had;
      const made = sealName(this.keys, p);
      if (i < last) this.sealedDirs.set(p, made);
      return made;
    });
    return { path: parts.join("/"), sealed: sealed.join("/") };
  }

  /**
   * Phải xem file khoá trước khi làm bất cứ việc gì: cầm sai khoá thì mọi tên đều không giải được, kho trông như trống, và lượt backup sẽ ghi một bản thứ hai chồng lên.
   * Trả về false khi kho chưa có file khoá.
   */
  private ready() { return (this.checked ??= this.check().catch((e) => { this.checked = undefined; throw e; })); }
  private async check() {
    const blob = await this.raw.read(KEY_FILE);
    if (!blob) {
      const names = await this.raw.list("");
      if (names.some((n) => /^\d+$/.test(n))) throw new StoreError("key", "Nơi lưu này đang có bản backup không mã hoá. Hãy chọn một thư mục khác cho bản mã hoá.");
      if (names.some((n) => looksSealed(n) && openName(this.keys, n) === null)) throw new StoreError("key", `Nơi lưu này đã mất file ${KEY_FILE}, và có thể được mã hoá bằng khoá khác. Hãy mở Nơi lưu và nhập mã khôi phục của kho.`);
      return false;
    }
    let there: KeyFile;
    try { there = readKeyFile(await blob.text()); } catch (e) { throw e instanceof AppError ? new StoreError(e.code, e.message) : e; }
    if (there.id !== this.keys.id) throw new StoreError("key", "Kho này dùng khoá mã hoá khác. Hãy mở Nơi lưu và nhập mật khẩu hoặc mã khôi phục của kho.");
    if (there.maxName !== this.file.maxName) throw new StoreError("key", `File ${KEY_FILE} trong kho đã bị sửa. Hãy mở Nơi lưu và nhập lại mật khẩu của kho.`);
    if (!same(there, this.file)) { this.file = there; this.learn?.(there); }
    return true;
  }
}
