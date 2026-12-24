/** Những phần dùng chung khi chép file từ nơi này sang nơi kia: liệt kê, chép nhiều file một lúc, ghi sổ để dừng lúc nào cũng chạy tiếp được. Xem mirror.ts, leave.ts và clean.ts. */
import { AppError, messageOf } from "../core/errors.ts";
import type { Ledger, Row } from "../storage/ledger.ts";
import type { FileEntry, ListedStore, Store } from "../storage/store.ts";
import { FATAL } from "./archive.ts";
import type { Log } from "./log.ts";

export interface MoveProgress { files: number; totalFiles: number; bytes: number; totalBytes: number; /** Đã chép hết, đang đối chiếu */ checking?: true }
export interface MoveReport extends MoveProgress {
  outcome: "done" | "stopped" | "failed";
  error?: { code: string; message: string };
  /** File không chép được; còn file nào ở đây thì chưa phải là xong */
  failed: { path: string; reason: string }[];
}
export interface MoveDeps { from: ListedStore; to: ListedStore; ledger: Ledger; log: Log; signal: AbortSignal; onProgress: (p: MoveProgress) => void; }

/** File nhỏ chép song song, file lớn từng cái một để không tốn bộ nhớ */
export const LANES = 6, BIG = 8 * 1024 * 1024;
/** Rác của hệ điều hành, và file tạm của Chrome */
export const JUNK = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$|\.crswap$/i;

/** Tên nhóm và người gửi nằm trong đường dẫn, mà nhật ký thì không được có tên ai */
export const nameless = (path: string) => path.split("/").map((x) => { const p = x.split("__"); return p.length > 2 ? `${p[0]}__…__${p.at(-1)}` : p[0]; }).join("/");

/** Mã các tài khoản Zalo có backup trong kho. Phải nhìn vào trong, vì người dùng có thể có sẵn thư mục tên toàn số, ví dụ 2024. */
export async function accountsOf(s: Store) {
  const found: string[] = [];
  for (const n of (await s.list("")).filter((n) => /^\d+$/.test(n))) if ((await s.list(n)).some((x) => x === "backup.json" || x === "conversations")) found.push(n);
  return found;
}

/** File rỗng là do lần ghi bị đứt, không tính. */
export async function inventory(s: ListedStore, dirs: string[]) {
  const all: FileEntry[] = [];
  for (const dir of dirs) all.push(...(await s.files(dir)));
  return new Map(all.filter((f) => f.size > 0 && !JUNK.test(f.path)).map((f) => [f.path, f]));
}

export const sum = (l: Iterable<FileEntry>) => { let n = 0; for (const f of l) n += f.size; return n; };

/** made: file phải ghi nội dung này thay cho bản ở nơi cũ */
export async function copyAll(d: MoveDeps, todo: FileEntry[], rows: Map<string, Row>, report: MoveProgress & Pick<MoveReport, "failed">, tell: () => void, made?: Map<string, Blob>) {
  const small = todo.filter((f) => f.size <= BIG), big = todo.filter((f) => f.size > BIG);
  let fatal: unknown;
  const lane = async (queue: FileEntry[]) => {
    for (let f; !fatal && !d.signal.aborted && (f = queue.shift());) {
      try { await copy(d, f, rows, made?.get(f.path)); report.files++; report.bytes += f.size; tell(); } catch (e) {
        if (d.signal.aborted) return;
        if (e instanceof AppError && FATAL.has(e.code)) { fatal ??= e; return; }
        report.failed.push({ path: f.path, reason: messageOf(e) });
        d.log("move-error", { file: nameless(f.path), size: f.size, code: e instanceof AppError ? e.code : "other", error: messageOf(e) });
      }
    }
  };
  await Promise.all([...Array.from({ length: LANES }, () => lane(small)), lane(big)]);
  if (fatal) throw fatal;
}

async function copy({ from, to, ledger, signal }: MoveDeps, f: FileEntry, rows: Map<string, Row>, own?: Blob) {
  const put = async (row: Row) => { rows.set(f.path, row); await ledger.put(f.path, row); };
  const data = own ?? (await from.read(f.path));
  if (!data) return; // vừa bị xoá ở nơi cũ; vòng sau không còn thấy nữa
  signal.throwIfAborted();
  // Ghi sổ trước, để bị tắt đúng lúc đang ghi thì lần sau vẫn biết đó là file của mình
  const row = own ? { mark: f.mark, size: f.size, there: own.size } : { mark: f.mark, size: data.size };
  await put({ ...row, ok: false });
  await to.write(f.path, data);
  await put({ ...row, ok: !!own || data.size === f.size });
}
