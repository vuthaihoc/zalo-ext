/**
 * Dọn máy: xoá khỏi thư mục trên máy những ảnh, video, tin thoại và tệp đã cũ mà bản sao đang giữ nguyên vẹn. Tin nhắn không bao giờ bị dọn.
 * Dọn xong thì bản sao giữ bản duy nhất, nên mỗi file phải được so từng byte với bản sao (hoặc so mã băm kho tự tính) ngay trước khi xoá. Không khớp thì để lại và đánh dấu để chép lại.
 * Thứ tự: ghi vào kho chính là phần cũ nằm ở đâu, ghi sổ, rồi mới xoá. Đứt ở bước nào thì file cũng còn ở ít nhất một nơi mà ta biết.
 */
import { md5 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { AppError, messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import { sentOn } from "../core/usage.ts";
import type { Ledger } from "../storage/ledger.ts";
import { CLEANED, loadBeyond, type Cleaned } from "../storage/reach.ts";
import { removable } from "../storage/remove.ts";
import { sha256 as quick } from "../storage/sigv4.ts";
import { readJson, writeJson, type FileEntry, type ListedStore, type Store } from "../storage/store.ts";
import type { Log } from "./log.ts";
import { accountsOf, BIG, inventory, LANES, nameless, sum, type MoveProgress } from "./move.ts";

export interface CleanReport {
  outcome: "done" | "stopped" | "failed";
  /** Dọn những gì gửi trước ngày này */
  before: string;
  /** Đã dọn được */
  files: number; bytes: number;
  /** Cũ mà vẫn để lại, vì bản sao chưa có đúng như vậy */
  kept: number;
  error?: { code: string; message: string };
}
export interface CleanDeps {
  /** Thư mục trên máy, và nơi giữ bản sao */
  main: ListedStore; copy: ListedStore; where: Cleaned["where"]; before: string; ledger: Ledger; log: Log; signal: AbortSignal; onProgress: (p: MoveProgress) => void;
  /** Xoá một file ở kho chính, nếu nó vẫn đúng như lúc xem. Xem storage/remove.ts */
  remove: (f: FileEntry) => Promise<boolean>;
  now?: () => number;
}

const KINDS = ["images", "videos", "voices", "files"], PART = 4 * 1024 * 1024;
/** Cứ dọn chừng này file lại ghi số đếm một lần */
const SAVE = 500;

/** Đọc từng khúc, để video vài GB không nằm trọn trong bộ nhớ */
async function* parts(b: Blob) { for (let i = 0; i < b.size; i += PART) yield new Uint8Array(await b.slice(i, i + PART).arrayBuffer()); }
async function digest(b: Blob, hash: typeof sha256 | typeof md5) { const h = hash.create(); for await (const p of parts(b)) h.update(p); return bytesToHex(h.digest()); }
/** Bản sao có đúng từng byte như file này không. Kho nào tự tính mã băm thì so mã, khỏi tải về */
export async function holds(copy: Store, path: string, there: FileEntry, mine: Blob): Promise<boolean> {
  // Chrome băm nhanh hơn nhiều nhưng phải có cả file trong bộ nhớ, nên chỉ dùng cho file nhỏ
  if (there.sha256) return (mine.size <= BIG ? await quick(await mine.arrayBuffer()) : await digest(mine, sha256)) === there.sha256;
  if (there.md5 && (await digest(mine, md5)) === there.md5) return true; // khác thì chưa chắc là hỏng: có kiểu mã hoá của S3 làm ETag không còn là MD5
  const back = await copy.read(path);
  if (back?.size !== mine.size) return false;
  const a = parts(mine);
  for await (const x of parts(back)) { const y = (await a.next()).value as Uint8Array; if (!x.every((n, i) => n === y[i])) return false; }
  return true;
}

/** Dấu của kho chính. Không bao giờ được chép sang bản sao, nên thấy nó ở đó nghĩa là hai nơi thật ra là một chỗ */
const SIGN = "_index/kho-chinh.json";
interface Sign { schema: "khochat/main@1"; note: string; id: string }
/** fresh: vừa đổi cặp nơi lưu, dấu cũ có thể đã nằm ở cả hai bên từ trước */
export async function signMain(main: Store, fresh: boolean) {
  if (!fresh && (await readJson<Sign>(main, SIGN).catch(() => null))) return;
  await writeJson(main, SIGN, { schema: "khochat/main@1", note: "ZaloKeep Pro dùng file này để biết chắc kho chính và bản sao là hai nơi khác nhau.", id: crypto.randomUUID() } satisfies Sign);
}
async function onePlace(main: Store, copy: Store) {
  const a = await readJson<Sign>(main, SIGN), b = await readJson<Sign>(copy, SIGN).catch((e: unknown) => { if (e instanceof AppError && e.code === "other") return null; throw e; });
  return !a || a.id === b?.id;
}

/** Chỉ chạy ngay sau một lượt chép xem toàn bộ hai nơi và đã xong, xem runCopy */
export async function clean(d: CleanDeps): Promise<CleanReport> {
  const report: CleanReport = { outcome: "done", before: d.before, files: 0, bytes: 0, kept: 0 };
  try {
    const beyond = await loadBeyond(d.main);
    if (beyond.where && beyond.where.id !== d.where.id) throw new AppError("conflict", `Phần cũ đang nằm ở ${beyond.where.label}, không phải ở bản sao này.`);
    if (await onePlace(d.main, d.copy)) throw new AppError("conflict", "Kho chính và bản sao đang là cùng một chỗ, dọn là mất cả hai nên đã dừng.");
    const rows = await d.ledger.all(), dirs = (await accountsOf(d.main)).flatMap((id) => KINDS.map((k) => `${id}/media/${k}`)), at = (path: string) => d.copy.kept?.(path) ?? path;
    const [here, there] = [await inventory(d.main, dirs), await inventory(d.copy, dirs)];
    const old = [...here.values()].filter((f) => removable(f.path) && (sentOn(f.path) ?? "9") < d.before), sure = (f: FileEntry) => { const r = rows.get(f.path); return !!r?.ok && !r.far && r.mark === f.mark && r.size === f.size && there.get(at(f.path))?.size === f.size; };
    const todo = old.filter(sure), total = { files: todo.length, bytes: sum(todo) }, seen = { files: 0, bytes: 0 };
    report.kept = old.length - todo.length;
    d.log("clean", { before: d.before, files: total.files, bytes: total.bytes, kept: report.kept });
    if (!todo.length) return report;

    const index: Cleaned = {
      schema: "khochat/cleaned@1", note: `Ảnh, video và tệp cũ đã được dọn khỏi kho này, chỉ còn ở ${d.where.label}. Đừng xoá nơi đó, và đừng xoá file này.`,
      where: d.where, before: [beyond.cleaned?.before ?? "", d.before].sort().at(-1)!, at: "", accounts: { ...beyond.cleaned?.accounts },
    };
    const note = () => writeJson(d.main, CLEANED, { ...index, at: new Date((d.now ?? Date.now)()).toISOString() });
    for (const f of todo) index.accounts[f.path.split("/")[0]!] ??= { files: 0, bytes: 0 };
    await note();
    const tell = () => d.onProgress({ files: seen.files, totalFiles: total.files, bytes: seen.bytes, totalBytes: total.bytes });
    tell();
    const one = async (f: FileEntry) => {
      d.signal.throwIfAborted();
      const row = rows.get(f.path)!, twin = there.get(at(f.path))!, mine = await d.main.read(f.path);
      let good = false;
      // Bản ở bản sao hỏng thì chỉ bỏ qua file này; mất mạng hay mất quyền thì dừng cả lượt
      if (mine?.size === f.size) try { good = await holds(d.copy, f.path, twin, mine); } catch (e) { if (!(e instanceof AppError) || e.code !== "other") throw e; }
      d.signal.throwIfAborted();
      if (good) {
        await d.ledger.put(f.path, { mark: twin.mark, size: f.size, ok: true, far: true });
        good = await d.remove(f);
        if (!good) await d.ledger.put(f.path, row);
      } else {
        await d.ledger.put(f.path, { ...row, ok: false }); // lần chép tới sẽ chép lại
        d.log("clean-differs", { file: nameless(f.path), size: f.size });
      }
      seen.files++; seen.bytes += f.size;
      if (good) {
        const n = index.accounts[f.path.split("/")[0]!]!;
        n.files++; n.bytes += f.size; report.bytes += f.size;
        if (++report.files % SAVE === 0) await note();
      } else report.kept++;
      tell();
    };
    // File lớn từng cái một để không tốn bộ nhớ
    try { await lanes(LANES, todo.filter((f) => f.size <= BIG), one); await lanes(1, todo.filter((f) => f.size > BIG), one); } finally { await note(); }
  } catch (e) {
    if (!d.signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; d.log("failed", { ...report.error, stack: e instanceof Error ? e.stack : undefined }); }
  }
  if (d.signal.aborted) report.outcome = "stopped";
  d.log("clean-end", { ...report });
  return report;
}
