/**
 * Chép phần mới của kho chính sang bản sao. Không xoá gì ở cả hai nơi, dừng hay hỏng lúc nào cũng chạy tiếp được.
 * Chép xong thì file nào kho chính có, bản sao cũng có và giống hệt; bản sao chỉ có thể nhiều hơn. Nên khi một file ở kho chính thiếu thứ bản sao còn giữ thì bù vào kho chính trước, xem mend.ts.
 * Chạy đi chạy lại mãi, giữ sổ lâu dài, và không bao giờ để một kho chính vừa mất tin làm bản sao mất theo. Mọi việc chép khác giữa hai nơi cũng dùng nó, xem shift.ts.
 * Mỗi ngày chỉ xem những gì vừa đổi ở kho chính (near.ts) và tin vào sổ. Mỗi tuần xem lại toàn bộ hai nơi một lần, lúc đó mới biết bản sao có bị mất gì không (lost.ts).
 */
import { AppError, messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import { toMarkdown } from "../core/markdown.ts";
import type { DayFile } from "../core/types.ts";
import type { Ledger, Row } from "../storage/ledger.ts";
import type { FileEntry, ListedStore } from "../storage/store.ts";
import { fullNames } from "./full-names.ts";
import { findLost, type Lost } from "./lost.ts";
import { mend, type Back } from "./mend.ts";
import { accountsOf, BIG, copyAll, inventory, LANES, nameless, sum, type MoveDeps, type MoveProgress } from "./move.ts";
import { nearby } from "./near.ts";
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
  /** Số file bản sao tự nhiên không còn, vừa chép lại từ kho chính */
  healed: number;
  /** Những file chỉ bản sao có mà nay không còn */
  lost?: Lost;
  /** Chỉ xem phần vừa đổi, không xem toàn bộ hai nơi */
  near?: true;
}
/** Số đo của lần trước, để lượt chỉ xem phần vừa đổi cộng thêm vào */
export interface Near { /** Mọi thứ đổi trước lúc này đã sang bản sao rồi */ since: number; last: Pick<MirrorReport, "totalFiles" | "totalBytes" | "held" | "lost"> }
export interface MirrorDeps extends MoveDeps { /** Chỉ xem phần vừa đổi. Thấy có gì lạ thì vẫn tự chuyển sang xem toàn bộ */ near?: Near; /** Người dùng đã biết bản sao mất những file này, thôi nhắc */ forget?: true; /** Người dùng đã biết kho chính thiếu nhiều file mà vẫn muốn chép */ force?: true; /** Chọn file để mở thử */ random?: () => number; /** Cách ghi vào kho chính. Không có thì chỉ đọc kho chính, bản gộp chỉ nằm ở bản sao */ back?: Back }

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
  const report: MirrorReport = { outcome: "done", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, failed: [], held: 0, left: 0, opened: 0, mended: 0, healed: 0 };
  const tell = () => d.onProgress({ files: report.files, totalFiles: report.totalFiles, bytes: report.bytes, totalBytes: report.totalBytes, ...(report.checking && { checking: true }) });
  try {
    const rows = await d.ledger.all(), put = async (path: string, row: Row) => { rows.set(path, row); await d.ledger.put(path, row); };
    /** File mở thử không được, và lý do */
    let broken = new Map<string, string>();
    /** Mỗi lượt chỉ thử bù một file một lần */
    const tried = new Set<string>();
    /** Dòng sổ lúc bắt đầu lượt của những file lượt này đụng tới, để cộng số đo */
    const first = new Map<string, Row | undefined>();
    let near = rows.size ? d.near : undefined, guarded = false;
    /** Danh sách đầy đủ của hai nơi, khi lượt này có xem hết */
    let seen: { main: Map<string, FileEntry>; copy: Map<string, FileEntry> } | null = null;
    for (let round = 1; ; round++) {
      const some = near && (await nearby(d.from, rows, near.since, d.signal));
      if (near && !some) { d.log("copy-wide", { round }); near = undefined; }
      const dirs = some ? [] : await accountsOf(d.from), main = some ?? (await inventory(d.from, dirs));
      if (!some && !guarded) { await guard(main, rows, put, d.force); guarded = true; }
      const still = (f: FileEntry) => { const r = rows.get(f.path); return !!r?.ok && !r.far && r.mark === f.mark && r.size === f.size; };
      if (some) for (const f of [...some.values()]) if (still(f)) some.delete(f.path); else if (!first.has(f.path)) first.set(f.path, rows.get(f.path));
      const at = (f: FileEntry) => d.to.kept?.(f.path) ?? f.path;
      // Ảnh mới thì cứ gửi: tên có mã tin nên bản sao không thể đã có file khác trùng tên
      const copy = some ? await thereNow(d.to, [...some.keys()].filter((p) => !MEDIA.test(p))) : await inventory(d.to, dirs);
      seen = some ? null : { main, copy };
      /** File của kho chính, kể cả khi lượt này không thấy vì nó không đổi */
      const mine = (path: string) => { const r = rows.get(path); return main.get(path) ?? (some && r?.ok && !r.far ? { path, size: r.size, mark: r.mark } : undefined); };
      const todo: FileEntry[] = [], ask: { f: FileEntry; there: FileEntry }[] = [];
      for (const f of main.values()) {
        const there = copy.get(at(f)), row = rows.get(f.path);
        if (!there) { if (!some && round === 1 && row?.ok) report.healed++; todo.push(f); continue; }
        // Dòng sổ chưa xong là lần trước đứt đúng lúc đang ghi. Còn cỡ khác với lúc ta ghi nghĩa là nơi khác đã ghi vào
        const ours = !!row && !row.far && (!row.ok || there.size === (row.there ?? row.size));
        // Lần trước chưa bù được vào kho chính thì nay thử lại
        const owed = d.back && round === 1 && !!row?.there && canUnite(f.path);
        if (ours && still(f) && !owed) continue;
        // Kho chính có thể vừa mất tin cũ vừa thêm tin mới, nên không nhìn cỡ mà đoán được: file giữ tin thì luôn phải xem trước khi ghi đè
        if (!ours || canUnite(f.path) || (there.size > f.size && !MEDIA.test(f.path))) ask.push({ f, there }); else todo.push(f);
      }
      if (some) {
        report.totalFiles = near!.last.totalFiles; report.totalBytes = near!.last.totalBytes;
        // Dòng chưa xong là lần trước đã tính rồi mà chưa chép được
        for (const [path, was] of first) { const size = some.get(path)?.size ?? rows.get(path)?.size ?? 0; if (!was || was.far) report.totalFiles++; report.totalBytes += size - (was && !was.far ? was.size : 0); }
      } else { report.totalFiles = main.size; report.totalBytes = sum(main.values()); }
      const count = (l: FileEntry[]) => { report.files = report.totalFiles - l.length; report.bytes = report.totalBytes - sum(l); };
      count(todo);
      if (ask.length) { report.checking = true; tell(); }
      const verdicts = await lanes(LANES, ask, async (x) => { d.signal.throwIfAborted(); return compare(d, x.f, x.there); }), made = new Map<string, Blob>();
      const owe = d.back && round < ROUNDS ? ask.flatMap(({ f }, i) => { const v = verdicts[i]!; return typeof v === "object" && !tried.has(f.path) ? [{ path: f.path, json: v.there }] : []; }) : [];
      for (const x of owe) tried.add(x.path);
      const fixed = owe.length ? await mend({ back: d.back!, copy: d.to, has: (p) => !!mine(p), log: d.log, signal: d.signal }, owe) : null;
      report.mended += fixed?.days ?? 0;
      // Bản .md của một ngày được gộp có thể tới từ hai phía: theo file ngày, và do chính nó cũng khác. Xếp hai lần là hai lượt ghi đụng nhau
      const queued = new Set(todo), queue = (f: FileEntry) => { if (!queued.has(f)) { queued.add(f); todo.push(f); } };
      for (const [i, { f, there }] of ask.entries()) {
        const v = verdicts[i]!, full = typeof v === "object" && v.full;
        // Kho chính vừa được bù: vòng sau chép nguyên file mới sang
        if (fixed?.done.has(f.path) || fixed?.done.has(f.path.replace(/md$/, "json"))) continue;
        if (v === "same" || full) await put(f.path, { mark: f.mark, size: f.size, ok: true, ...((full || there.size !== f.size) && { there: there.size }) });
        if (v === "same" || v === "hold" || full) continue;
        queue(f);
        if (v === "copy") continue;
        made.set(f.path, new Blob([`${JSON.stringify(v.json, null, 2)}\n`]));
        // Bản đọc được của ngày đó cũng phải đủ tin như bản gộp
        const md = isDay(f.path) && mine(f.path.replace(/json$/, "md"));
        if (md) try { made.set(md.path, new Blob([toMarkdown(v.json as DayFile)])); queue(md); } catch { /* thiếu trường thì để bản của kho chính */ }
      }
      const holds = verdicts.filter((v) => v === "hold").length, more = (paths: Iterable<string>) => [...paths].filter((p) => made.has(p) || rows.get(p)?.there).length;
      if (some) report.held = Math.max(0, near!.last.held + holds + more(first.keys()) - [...first.values()].filter((r) => r?.there).length);
      else { const names = new Set([...main.values()].map(at)); report.held = holds + more(main.keys()) + [...copy.keys()].filter((p) => !names.has(p)).length; }
      count(todo);
      delete report.checking;
      d.log("copy-round", { round, ...(some && { near: true }), files: main.size, bytes: report.totalBytes, todo: todo.length, compared: ask.length, merged: made.size, held: report.held });
      tell();
      const why = new Map(report.failed.map((f) => [f.path, f.reason]));
      if (todo.length && (round > ROUNDS || (round > 2 && todo.every((f) => why.has(f.path))))) {
        report.failed = todo.flatMap((f) => (why.has(f.path) ? { path: f.path, reason: why.get(f.path)! } : []));
        report.left = todo.length - report.failed.length;
        break;
      }
      report.failed = [];
      if (!todo.length && !fixed?.done.size) {
        const bad = await tryOpen(d, some ? null : main, rows, report, random);
        if (!bad.size) break;
        for (const path of bad.keys()) await put(path, { ...rows.get(path)!, ok: false }); // vòng sau chép lại
        d.log("copy-bad", { files: [...bad.keys()].map(nameless) });
        const again = [...bad].filter(([path]) => broken.has(path));
        if (again.length || round > ROUNDS) { report.failed = again.map(([path, reason]) => ({ path, reason })); break; }
        broken = bad;
        continue;
      }
      // Ghi trước là sẽ chép những file nào. info.json có thể sang trước mấy file ngày của nó: lỡ đứt ở giữa thì lượt chỉ xem phần vừa đổi vẫn biết còn thiếu gì
      const plan = todo.map((f): [string, Row] => [f.path, { mark: f.mark, size: f.size, ok: false, ...(rows.get(f.path)?.there !== undefined && { there: rows.get(f.path)!.there }) }]);
      for (const [path, row] of plan) rows.set(path, row);
      await d.ledger.putAll(plan);
      await copyAll(d, todo, rows, report, tell, made);
      if (d.signal.aborted) break;
      report.checking = true; // vòng sau đọc lại cả hai nơi, đủ hết thì mới dừng
      tell();
    }
    const lost = seen ? !d.signal.aborted && (await findLost({ main: d.from, copy: d.to, ledger: d.ledger, log: d.log, signal: d.signal, random, forget: d.forget }, seen.main, seen.copy, rows)) : near?.last.lost;
    if (lost) report.lost = lost;
    if (!seen) report.near = true;
  } catch (e) {
    if (!d.signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e), ...(side && { side }) }; d.log("failed", { ...report.error, stack: e instanceof Error ? e.stack : undefined }); }
  }
  if (d.signal.aborted) report.outcome = "stopped";
  delete report.checking;
  return report;
}

/**
 * Lập sẵn sổ chép cho một cặp nơi vừa thành kho chính và bản sao, khi đã biết file nào ở hai bên giống hệt nhau. Không có thì lượt chép đầu phải đọc cả hai kho để so.
 * alike: file này của kho chính có đúng như vậy ở bản sao không.
 */
export async function inherit(main: ListedStore, alike: (f: FileEntry) => boolean, ledger: Ledger) {
  const from = fullNames(main), files = [...(await inventory(from, await accountsOf(from))).values()];
  await ledger.clear();
  await ledger.putAll(files.filter(alike).map((f): [string, Row] => [f.path, { mark: f.mark, size: f.size, ok: true }]));
}
/** Theo sổ thì hai bên giống hệt nhau ở file này */
export const twin = (r: Row | undefined, size: number) => !!r?.ok && !r.far && r.there === undefined && r.size === size;

/** Những file này đang có ở bản sao không, chỉ hỏi đúng chúng */
async function thereNow(to: ListedStore, paths: string[]) {
  const up = (l: Iterable<string>) => new Set([...l].map((p) => p.slice(0, p.lastIndexOf("/")))), convs = [...up(paths)].filter((p) => /^\d+\/conversations\//.test(p)), found = new Map<string, FileEntry>();
  // Kho hỏi gộp được nhiều thư mục một lần thì hỏi trước: từng cuộc, rồi từng năm
  if (to.peek && convs.length) {
    for (const dir of up(convs.map((p) => p.split("/").slice(0, 3).join("/")))) await to.list(dir);
    await to.peek([...new Set(convs.map((p) => p.split("/").slice(0, 3).join("/")))]);
    await to.peek(convs);
  }
  await lanes(LANES, paths, async (p) => { const f = await to.stat(p); if (f?.size) found.set(to.kept?.(p) ?? p, f); });
  return found;
}

/** Kho chính vừa mất nhiều file, hoặc mất hẳn một tài khoản: ổ đĩa chưa gắn xong, chọn nhầm thư mục, hay lỡ tay xoá. Dừng lại hỏi, vì đây có thể là lúc cần tới bản sao. */
async function guard(main: Map<string, FileEntry>, rows: Map<string, Row>, put: (path: string, row: Row) => Promise<void>, force?: true) {
  const known = [...rows].filter(([, r]) => r.ok && !r.far), lost = known.filter(([path]) => !main.has(path)), account = (path: string) => path.split("/")[0], here = new Set([...main.keys()].map(account));
  if (lost.length <= Math.max(20, known.length / 10) && known.every(([path]) => here.has(account(path)))) return;
  if (!force) throw new AppError("shrunk", `Kho chính đang thiếu ${lost.length.toLocaleString("vi-VN")} file mà bản sao có, nên đã dừng để bạn xem lại. Bản sao vẫn còn nguyên.`);
  for (const [path, row] of lost) await put(path, { ...row, ok: false });
}

/** Đủ file và đúng cỡ chưa chắc là mở được. Mở vài file ngẫu nhiên ở bản sao rồi so với kho chính. Trả về những file phải chép lại. main: null khi lượt này không liệt kê kho chính, lúc đó chọn theo sổ */
async function tryOpen(d: MirrorDeps, main: Map<string, FileEntry> | null, rows: Map<string, Row>, report: MirrorReport, random: () => number) {
  const all = main ? [...main.values()] : [...rows].map(([path, r]): FileEntry => ({ path, size: r.size, mark: r.mark })), fit = (r: Row | undefined) => !!r?.ok && !r.far && !r.there;
  const good = all.filter((f) => f.size <= BIG && fit(rows.get(f.path))), days = good.filter((f) => isDay(f.path)), rest = good.filter((f) => !isDay(f.path)), bad = new Map<string, string>();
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
