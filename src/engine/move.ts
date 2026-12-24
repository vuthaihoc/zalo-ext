/**
 * Chép cả kho sang nơi lưu mới. Chỉ đọc nơi cũ, không xoá gì ở cả hai nơi. Dừng hay hỏng lúc nào cũng chạy tiếp được.
 * Không bao giờ ghi đè một file ở nơi mới mà mình không chép vào: gặp thì dừng cả lượt.
 */
import { AppError, messageOf } from "../core/errors.ts";
import type { Ledger, Row } from "../storage/ledger.ts";
import type { FileEntry, ListedStore, Store } from "../storage/store.ts";
import { FATAL } from "./archive.ts";
import { fullNames } from "./full-names.ts";
import type { Log } from "./log.ts";

export interface MoveProgress { files: number; totalFiles: number; bytes: number; totalBytes: number; /** Đã chép hết, đang đối chiếu */ checking?: true }
export interface MoveReport extends MoveProgress {
  outcome: "done" | "stopped" | "failed";
  error?: { code: string; message: string };
  /** File không chép được; còn file nào ở đây thì chưa phải là xong */
  failed: { path: string; reason: string }[];
}
export interface MoveDeps { from: ListedStore; to: ListedStore; ledger: Ledger; log: Log; signal: AbortSignal; onProgress: (p: MoveProgress) => void; /** File ở nơi cũ không cần mang theo */ skip?: string; /** from đã gồm cả phần nằm ở bản sao, nên nơi mới không cần file chỉ chỗ phần cũ nữa */ whole?: boolean }

/** File nhỏ chép song song, file lớn từng cái một để không tốn bộ nhớ */
export const LANES = 6, BIG = 8 * 1024 * 1024;
/** Lượt đối chiếu thấy nơi cũ vừa có gì mới thì chép thêm, tối đa chừng này vòng */
const ROUNDS = 4;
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

export async function move(given: MoveDeps): Promise<MoveReport> {
  const d = { ...given, from: fullNames(given.from) };
  const report: MoveReport = { outcome: "done", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, failed: [] };
  const tell = () => d.onProgress({ files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, totalBytes: report.totalBytes, ...(report.checking && { checking: true }) });
  try {
    const rows = await d.ledger.all();
    for (let round = 1; ; round++) {
      const dirs = [...(await accountsOf(d.from)), "_logs", ...(d.whole ? [] : ["_index"])], old = await inventory(d.from, dirs), now = await inventory(d.to, dirs);
      if (d.skip) old.delete(d.skip);
      const todo = [...old.values()].filter((f) => stateOf(f, now.get(d.to.kept?.(f.path) ?? f.path), rows.get(f.path)) === "copy");
      report.totalFiles = old.size; report.totalBytes = sum(old.values());
      report.files = old.size - todo.length; report.bytes = report.totalBytes - sum(todo);
      d.log("move-round", { round, files: old.size, bytes: report.totalBytes, todo: todo.length });
      tell();
      if (!todo.length) break;
      const why = new Map(report.failed.map((f) => [f.path, f.reason]));
      if (round > ROUNDS || (round > 2 && todo.every((f) => why.has(f.path)))) {
        report.failed = todo.map((f) => ({ path: f.path, reason: why.get(f.path) ?? "Vừa thay đổi trong lúc chép" }));
        break;
      }
      report.failed = [];
      delete report.checking;
      await copyAll(d, todo, rows, report, tell);
      if (d.signal.aborted) break;
      report.checking = true; // vòng sau đọc lại cả hai nơi, đủ hết thì mới dừng
      tell();
    }
  } catch (e) {
    if (!d.signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; d.log("failed", { ...report.error, stack: e instanceof Error ? e.stack : undefined }); }
  }
  if (d.signal.aborted) report.outcome = "stopped";
  delete report.checking;
  return report;
}

export const sum = (l: Iterable<FileEntry>) => { let n = 0; for (const f of l) n += f.size; return n; };

/** keep: ở nơi mới đã có đúng file này. */
function stateOf(f: FileEntry, there: FileEntry | undefined, row: Row | undefined): "keep" | "copy" {
  if (!there) return "copy";
  if (!row) {
    if (f.path.startsWith("_logs/")) return "keep"; // nhật ký của nơi mới, tên trùng thì thôi
    if (f.path.startsWith("_index/")) return "copy";
    throw clash();
  }
  // Chép xong rồi mà cỡ lại khác nghĩa là máy khác đã ghi vào
  if (row.ok && there.size !== row.size) throw clash();
  return row.ok && row.mark === f.mark && row.size === f.size ? "keep" : "copy";
}
export const clash = () => new AppError("conflict", "Nơi mới có file không phải do lượt chép này tạo ra, nên đã dừng để khỏi ghi đè. Có thể máy khác đang backup vào đó.");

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
