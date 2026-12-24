/**
 * Chép phần mới của kho chính sang bản sao. Không xoá gì ở cả hai nơi, dừng hay hỏng lúc nào cũng chạy tiếp được.
 * Chép xong thì file nào kho chính có, bản sao cũng có và giống hệt; bản sao chỉ có thể nhiều hơn. Nên khi một file ở kho chính thiếu thứ bản sao còn giữ thì bù vào kho chính trước, xem mend.ts.
 * Khác với chuyển kho (move.ts): chạy đi chạy lại mãi, giữ sổ lâu dài, và không bao giờ để một kho chính vừa mất tin làm bản sao mất theo.
 */
import { AppError, messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import { toMarkdown } from "../core/markdown.ts";
import type { DayFile } from "../core/types.ts";
import type { Ledger, Row } from "../storage/ledger.ts";
import type { FileEntry, ListedStore } from "../storage/store.ts";
import { fullNames } from "./full-names.ts";
import { mend, type Back } from "./mend.ts";
import { accountsOf, BIG, copyAll, inventory, LANES, nameless, sum, type MoveDeps, type MoveProgress } from "./move.ts";
import { canUnite, isDay, unite } from "./union.ts";

export type Side = "main" | "copy";
export interface MirrorReport extends MoveProgress {
  outcome: "done" | "stopped" | "failed";
  /** side: nơi nào hỏng */
  error?: { code: string; message: string; side?: Side };
  failed: { path: string; reason: string }[];
  /** Số file mà bản sao còn giữ được nhiều hơn kho chính, gồm cả file kho chính đã mất hẳn */
  held: number;
  /** Số file vừa đổi trong lúc chép, để lượt sau */
  left: number;
  /** Đã mở thử chừng này file ở bản sao và thấy đúng như kho chính */
  opened: number;
  /** Số ngày ở kho chính vừa được bù lại tin từ bản sao */
  mended: number;
}
export interface MirrorDeps extends Omit<MoveDeps, "skip" | "whole"> { /** Người dùng đã biết kho chính thiếu nhiều file mà vẫn muốn chép */ force?: true; /** Chọn file để mở thử */ random?: () => number; /** Cách ghi vào kho chính. Không có thì chỉ đọc kho chính, bản gộp chỉ nằm ở bản sao */ back?: Back }

/** Kho chính còn đang được ghi thì không đợi cho khớp hẳn: phần vừa đổi để lượt sau */
const ROUNDS = 3;
/** Mỗi lượt mở thử chừng này file */
const OPEN = 3;
const MEDIA = /^\d+\/media\//;

/** Nhớ nơi nào ném lỗi ra, để báo cho người dùng biết phải sửa bên nào */
function blame(s: ListedStore, side: Side, on: (side: Side) => void): ListedStore {
  return new Proxy(s, { get(t, k) {
    const v = Reflect.get(t, k) as unknown;
    if (typeof v !== "function") return v;
    return (...args: unknown[]) => { const r = v.apply(t, args) as unknown; return r instanceof Promise ? r.catch((e: unknown) => { on(side); throw e; }) : r; };
  } });
}

export const same = async (a: Blob, b: Blob) => {
  if (a.size !== b.size) return false;
  const [x, y] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map((v) => new Uint8Array(v)) as [Uint8Array, Uint8Array];
  return x.every((n, i) => n === y[i]);
};
const parsed = async (b: Blob) => { try { return { json: JSON.parse(await b.text()) as unknown }; } catch { return null; } };

/** same: hai bên như nhau. copy: ghi bản của kho chính. hold: để yên bản sao. Còn lại là bản sao giữ nhiều hơn: json là bản gộp, there là bản ở bản sao, full khi bản sao đã đủ như bản gộp. */
type Verdict = "same" | "copy" | "hold" | { json: unknown; there: unknown; full: boolean };
/** Bản sao đã có file này: xem ghi đè thì có làm mất gì ở đó không. */
async function compare(d: MirrorDeps, f: FileEntry, there: FileEntry): Promise<Verdict> {
  // Ảnh và tệp chỉ ghi một lần, tên đã có mã tin: cùng tên cùng cỡ là cùng một file, khỏi tải về so
  if (MEDIA.test(f.path)) return there.size === f.size ? "same" : "copy";
  const main = await d.from.read(f.path);
  if (!main) return "hold"; // vừa bị xoá ở kho chính
  let copy: Blob | null;
  try { copy = await d.to.read(f.path); } catch (e) {
    if (!(e instanceof AppError) || e.code !== "other") throw e;
    copy = null; // file ở bản sao hỏng, thay bằng bản tốt
  }
  if (!copy) return "copy";
  if (await same(main, copy)) return "same";
  if (!f.path.endsWith(".json")) return "copy";
  const [a, b] = [await parsed(main), await parsed(copy)];
  if (!a) return b ? "hold" : "copy"; // file ở kho chính hỏng thì giữ bản tốt
  if (!b) return "copy";
  let json: unknown;
  // File bị sửa tay thành sai dạng: hỏng ở kho chính thì giữ bản sao, hỏng ở bản sao thì thay
  try { json = unite(f.path, a.json, b.json); } catch { try { unite(f.path, a.json, a.json); return "copy"; } catch { return "hold"; } }
  return json ? { json, there: b.json, full: JSON.stringify({ ...json, updatedAt: "" }) === JSON.stringify({ ...(b.json as object), updatedAt: "" }) } : "copy";
}

export async function mirror(given: MirrorDeps): Promise<MirrorReport> {
  let side: Side | undefined;
  const on = (s: Side) => { side = s; }, d = { ...given, from: blame(fullNames(given.from), "main", on), to: blame(given.to, "copy", on) }, random = given.random ?? Math.random;
  const report: MirrorReport = { outcome: "done", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, failed: [], held: 0, left: 0, opened: 0, mended: 0 };
  const tell = () => d.onProgress({ files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, totalBytes: report.totalBytes, ...(report.checking && { checking: true }) });
  try {
    const rows = await d.ledger.all(), put = async (path: string, row: Row) => { rows.set(path, row); await d.ledger.put(path, row); };
    /** File mở thử không được, và lý do */
    let broken = new Map<string, string>();
    /** Mỗi lượt chỉ thử bù một file một lần */
    const tried = new Set<string>();
    for (let round = 1; ; round++) {
      const dirs = await accountsOf(d.from), main = await inventory(d.from, dirs);
      if (round === 1) await guard(main, rows, put, d.force);
      const copy = await inventory(d.to, dirs), todo: FileEntry[] = [], ask: { f: FileEntry; there: FileEntry }[] = [];
      for (const f of main.values()) {
        const there = copy.get(d.to.kept?.(f.path) ?? f.path), row = rows.get(f.path);
        if (!there) { todo.push(f); continue; }
        // Dòng sổ chưa xong là lần trước đứt đúng lúc đang ghi. Còn cỡ khác với lúc ta ghi nghĩa là nơi khác đã ghi vào
        const ours = !!row && (!row.ok || there.size === (row.there ?? row.size));
        // Lần trước chưa bù được vào kho chính thì nay thử lại
        const owed = d.back && round === 1 && !!row?.there && canUnite(f.path);
        if (ours && row.ok && row.mark === f.mark && row.size === f.size && !owed) continue;
        // Kho chính có thể vừa mất tin cũ vừa thêm tin mới, nên không nhìn cỡ mà đoán được: file giữ tin thì luôn phải xem trước khi ghi đè
        if (!ours || canUnite(f.path) || (there.size > f.size && !MEDIA.test(f.path))) ask.push({ f, there }); else todo.push(f);
      }
      report.totalFiles = main.size; report.totalBytes = sum(main.values());
      const count = (l: FileEntry[]) => { report.files = main.size - l.length; report.bytes = report.totalBytes - sum(l); };
      count(todo);
      if (ask.length) { report.checking = true; tell(); }
      const verdicts = await lanes(LANES, ask, async (x) => { d.signal.throwIfAborted(); return compare(d, x.f, x.there); }), made = new Map<string, Blob>();
      const owe = d.back && round < ROUNDS ? ask.flatMap(({ f }, i) => { const v = verdicts[i]!; return typeof v === "object" && !tried.has(f.path) ? [{ path: f.path, json: v.there }] : []; }) : [];
      for (const x of owe) tried.add(x.path);
      const fixed = owe.length ? await mend({ back: d.back!, copy: d.to, has: (p) => main.has(p), log: d.log, signal: d.signal }, owe) : null;
      report.mended += fixed?.days ?? 0;
      for (const [i, { f, there }] of ask.entries()) {
        const v = verdicts[i]!, full = typeof v === "object" && v.full;
        // Kho chính vừa được bù: vòng sau chép nguyên file mới sang
        if (fixed?.done.has(f.path) || fixed?.done.has(f.path.replace(/md$/, "json"))) continue;
        if (v === "same" || full) await put(f.path, { mark: f.mark, size: f.size, ok: true, ...((full || there.size !== f.size) && { there: there.size }) });
        if (v === "same" || v === "hold" || full) continue;
        todo.push(f);
        if (v === "copy") continue;
        made.set(f.path, new Blob([`${JSON.stringify(v.json, null, 2)}\n`]));
        // Bản đọc được của ngày đó cũng phải đủ tin như bản gộp
        const md = isDay(f.path) && main.get(f.path.replace(/json$/, "md"));
        if (md) try { made.set(md.path, new Blob([toMarkdown(v.json as DayFile)])); if (!todo.includes(md)) todo.push(md); } catch { /* thiếu trường thì để bản của kho chính */ }
      }
      const names = new Set([...main.keys()].map((p) => d.to.kept?.(p) ?? p)), more = [...main.keys()].filter((p) => made.has(p) || rows.get(p)?.there).length;
      report.held = verdicts.filter((v) => v === "hold").length + more + [...copy.keys()].filter((p) => !names.has(p)).length;
      count(todo);
      delete report.checking;
      d.log("copy-round", { round, files: main.size, bytes: report.totalBytes, todo: todo.length, compared: ask.length, merged: made.size, held: report.held });
      tell();
      const why = new Map(report.failed.map((f) => [f.path, f.reason]));
      if (todo.length && (round > ROUNDS || (round > 2 && todo.every((f) => why.has(f.path))))) {
        report.failed = todo.flatMap((f) => (why.has(f.path) ? { path: f.path, reason: why.get(f.path)! } : []));
        report.left = todo.length - report.failed.length;
        break;
      }
      report.failed = [];
      if (!todo.length && !fixed?.done.size) {
        const bad = await tryOpen(d, main, rows, report, random);
        if (!bad.size) break;
        for (const path of bad.keys()) await put(path, { ...rows.get(path)!, ok: false }); // vòng sau chép lại
        d.log("copy-bad", { files: [...bad.keys()].map(nameless) });
        const again = [...bad].filter(([path]) => broken.has(path));
        if (again.length || round > ROUNDS) { report.failed = again.map(([path, reason]) => ({ path, reason })); break; }
        broken = bad;
        continue;
      }
      await copyAll(d, todo, rows, report, tell, made);
      if (d.signal.aborted) break;
      report.checking = true; // vòng sau đọc lại cả hai nơi, đủ hết thì mới dừng
      tell();
    }
  } catch (e) {
    if (!d.signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e), ...(side && { side }) }; d.log("failed", { ...report.error, stack: e instanceof Error ? e.stack : undefined }); }
  }
  if (d.signal.aborted) report.outcome = "stopped";
  delete report.checking;
  return report;
}

/**
 * Vừa chuyển kho xong và nơi cũ ở lại làm bản sao. Sổ chuyển kho đã biết file nào ở hai bên giống nhau, nên khỏi đọc lại cả kho cũ để so.
 * main: kho chính mới. moved: sổ chuyển kho.
 */
export async function inherit(main: ListedStore, moved: Map<string, Row>, ledger: Ledger) {
  const from = fullNames(main), files = [...(await inventory(from, await accountsOf(from))).values()];
  await ledger.clear();
  await lanes(50, files, async (f) => { const r = moved.get(f.path); if (r?.ok && r.size === f.size) await ledger.put(f.path, { mark: f.mark, size: f.size, ok: true }); });
}

/** Kho chính vừa mất nhiều file, hoặc mất hẳn một tài khoản: ổ đĩa chưa gắn xong, chọn nhầm thư mục, hay lỡ tay xoá. Dừng lại hỏi, vì đây có thể là lúc cần tới bản sao. */
async function guard(main: Map<string, FileEntry>, rows: Map<string, Row>, put: (path: string, row: Row) => Promise<void>, force?: true) {
  const known = [...rows].filter(([, r]) => r.ok), lost = known.filter(([path]) => !main.has(path)), account = (path: string) => path.split("/")[0], here = new Set([...main.keys()].map(account));
  if (lost.length <= Math.max(20, known.length / 10) && known.every(([path]) => here.has(account(path)))) return;
  if (!force) throw new AppError("shrunk", `Kho chính đang thiếu ${lost.length.toLocaleString("vi-VN")} file mà bản sao có, nên đã dừng để bạn xem lại. Bản sao vẫn còn nguyên.`);
  for (const [path, row] of lost) await put(path, { ...row, ok: false });
}

/** Đủ file và đúng cỡ chưa chắc là mở được. Mở vài file ngẫu nhiên ở bản sao rồi so với kho chính. Trả về những file phải chép lại. */
async function tryOpen(d: MirrorDeps, main: Map<string, FileEntry>, rows: Map<string, Row>, report: MirrorReport, random: () => number) {
  const good = [...main.values()].filter((f) => f.size <= BIG && rows.get(f.path)?.ok && !rows.get(f.path)!.there), days = good.filter((f) => isDay(f.path)), rest = good.filter((f) => !isDay(f.path)), bad = new Map<string, string>();
  const pick = (l: FileEntry[]) => (l.length ? l.splice(Math.floor(random() * l.length), 1) : []);
  report.opened = 0;
  for (const f of [...pick(days), ...Array.from({ length: OPEN - 1 }, () => pick(rest)).flat()]) {
    d.signal.throwIfAborted();
    const a = await d.from.read(f.path);
    if (!a) continue;
    try {
      const b = await d.to.read(f.path);
      if (b && (await same(a, b))) report.opened++; else bad.set(f.path, "Bản sao của file này không giống kho chính.");
    } catch (e) {
      if (!(e instanceof AppError) || e.code !== "other") throw e;
      bad.set(f.path, messageOf(e));
    }
  }
  return bad;
}
