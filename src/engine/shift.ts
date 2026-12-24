/**
 * Làm một việc giữa các nơi đã nối: chép một lần, đặt kho chính, đổi vai với bản sao, thay bản sao. Không xoá gì ở nơi nào.
 * Chép xong và đủ hết thì mới đổi vai trò, trong một lần ghi. Dừng hay hỏng lúc nào thì vai trò vẫn như cũ, chạy lại thì làm tiếp từ chỗ dở nhờ sổ chép của từng cặp.
 * Chạy khi không có lượt backup nào, nên được ghi thẳng vào kho chính.
 */
import { AppError, messageOf } from "../core/errors.ts";
import type { Ledger, Row } from "../storage/ledger.ts";
import type { Plan } from "../storage/place.ts";
import { fulfil, loadBeyond, pointTo, Reach } from "../storage/reach.ts";
import type { ListedStore } from "../storage/store.ts";
import { conversationDirs } from "./archive.ts";
import { tidy } from "./join.ts";
import { leave } from "./leave.ts";
import type { Log } from "./log.ts";
import { inherit, mirror, twin } from "./mirror.ts";
import { accountsOf, type MoveProgress, type MoveReport } from "./move.ts";

/** Một nơi đã nối. place: mã theo địa chỉ, là thứ ghi trong mục lục của kho */
export interface Nook { id: string; place: string; label: string; open(signal?: AbortSignal): ListedStore }
/** sync: chép nốt phần mới sang bản sao. send: chép sang nơi được chọn. leave: chỉ ghi lại nơi cũ có những gì */
export type Stage = "sync" | "send" | "leave";
export interface ShiftDeps {
  plan: Plan;
  main: Nook | null; copy: Nook | null;
  /** Nơi được chọn, và nơi chép ra nếu việc này có nêu */
  to: Nook; from?: Nook;
  /** Nơi đã nối có mã này */
  find: (place: string) => Nook | null;
  /** Kho chính cũ ở lại làm bản sao được không, xem app/roles.ts */
  stay: boolean;
  book: (from: Nook, to: Nook) => Promise<Ledger>;
  assign: (roles: { main?: string; copy?: string | null }) => Promise<void>;
  /** Người dùng đã biết còn vài file không chép được mà vẫn muốn đổi */
  anyway?: true;
  log: Log; signal: AbortSignal; onProgress: (stage: Stage, p: MoveProgress) => void; now?: () => number;
}
export interface ShiftReport extends MoveReport {
  stage?: Stage;
  /** Số file vừa đổi trong lúc chép, nên chưa chắc đã đủ */
  left: number;
  /** Vai trò nào vừa đổi */
  changed?: "main" | "copy";
  /** Nơi làm bản sao sau khi đổi kho chính */
  second?: string;
  /** Vừa lấy về đủ phần cũ trước đây phải đọc nhờ nơi khác */
  whole?: true;
}

export async function shift(d: ShiftDeps): Promise<ShiftReport> {
  const report: ShiftReport = { outcome: "done", files: 0, totalFiles: 0, bytes: 0, totalBytes: 0, failed: [], left: 0 }, { main, copy, to, log, signal } = d;
  /** Chép đủ hết thì true. back: bù ngược vào nơi chép ra những tin mà nơi nhận còn giữ, chỉ dùng giữa kho chính và bản sao */
  const pass = async (stage: Stage, from: Nook, into: Nook, o: { back?: true; source?: ListedStore } = {}) => {
    log("shift", { stage });
    const r = await mirror({
      from: o.source ?? from.open(signal), to: into.open(signal), ledger: await d.book(from, into), log, signal, force: true, ...(o.back && { back: { store: from.open(), alone: (fn) => fn() } }), onProgress: (p) => d.onProgress(stage, p),
    });
    const { outcome, files, totalFiles, bytes, totalBytes, failed, left, error } = r;
    Object.assign(report, { stage, outcome, files, totalFiles, bytes, totalBytes, failed, left, error: error && { code: error.code, message: `${error.side ? `${(error.side === "main" ? from : into).label}: ` : ""}${error.message}` } });
    return outcome === "done" && (!!d.anyway || (!failed.length && !left));
  };
  const full = () => !report.failed.length && !report.left;
  const dirsOf = (s: Nook) => (account: string) => conversationDirs(s.open(signal), `${account}/`);
  const neat = async (s: Nook, prefer: (account: string) => Promise<Map<string, string>>) => { const store = s.open(signal); await tidy(store, await accountsOf(store), { prefer, log, signal, now: d.now }); };
  /** Kho chính và bản sao mới đã biết file nào giống nhau. Hỏng ở đây cũng không sao, lượt chép đầu tự so lại */
  const carry = async (a: Nook, b: Nook, books: Ledger[], alike: (rows: Map<string, Row>[], path: string, size: number) => boolean) => {
    try { const rows = await Promise.all(books.map((x) => x.all())); await inherit(a.open(signal), (f) => alike(rows, f.path, f.size), await d.book(a, b)); } catch (e) { signal.throwIfAborted(); log("inherit-error", { error: messageOf(e) }); }
  };
  /** Cả hai sổ cùng ghi lại một bản của file này ở nơi chép ra */
  const both = ([x, y]: Map<string, Row>[], path: string, size: number) => twin(x!.get(path), size) && twin(y!.get(path), size) && x!.get(path)!.mark === y!.get(path)!.mark;
  const change = async (kind: "main" | "copy", roles: { main?: string; copy?: string | null }) => { signal.throwIfAborted(); await d.assign(roles); report.changed = kind; };
  const need = <T>(x: T | null | undefined): T => { if (!x) throw new AppError("no-folder", "Nơi lưu vừa đổi. Hãy chọn lại."); return x; };

  try {
    if (d.plan.do !== "send" && to.id === (d.plan.do === "copy" ? copy : main)?.id) return report; // đã đổi xong từ trước
    const { plan } = d, theirs = (await loadBeyond(to.open(signal))).where;
    if (plan.do === "send") {
      const from = need(d.from), beyond = await loadBeyond(from.open(signal)), holder = beyond.where && d.find(beyond.where.id);
      // Nơi chép ra chỉ giữ phần mới thì lấy luôn phần cũ từ nơi đang giữ nó
      const source = beyond.where && new Reach(from.open(signal), holder && { id: holder.place, label: holder.label, open: () => holder.open(signal) });
      const names = new Map<string, Map<string, string>>(); // tên thư mục nơi nhận đang dùng thì giữ nguyên
      for (const id of await accountsOf(to.open(signal))) names.set(id, await dirsOf(to)(id));
      if (!(await pass("send", from, to, source ? { source } : {}))) return report;
      await neat(to, async (id) => new Map([...(await dirsOf(from)(id)), ...(names.get(id) ?? [])]));
      if (full() && (await fulfil(to.open(), [from.place, holder?.place ?? ""]))) report.whole = true;
    } else if (plan.do === "swap") {
      const old = need(main);
      if (need(copy).id !== to.id) throw new AppError("no-folder", "Bản sao vừa đổi. Hãy chọn lại.");
      if (!(await pass("sync", old, to, { back: true }))) return report;
      const thin = (await loadBeyond(old.open(signal))).where;
      await neat(to, dirsOf(old));
      if (full() && !thin) await fulfil(to.open(), [old.place]);
      // Kho chính cũ chỉ giữ phần mới thì không tự thành bản sao: bản sao phải nhận đủ, tức là chép hết phần cũ về đó
      if (!thin) { const book = await d.book(old, to); await carry(to, old, [book], ([r], path, size) => twin(r!.get(path), size)); report.second = old.label; }
      await change("main", { main: to.id, copy: thin ? null : old.id });
    } else if (plan.do === "copy") {
      const from = need(d.from), old = need(main);
      if (!(await pass("send", from, to))) return report;
      await pointTo(old.open(), { id: to.place, label: to.label });
      if (copy?.id === from.id) await carry(old, to, [await d.book(old, from), await d.book(from, to)], ([x, y], path, size) => twin(x!.get(path), size) && twin(y!.get(path), size));
      await change("copy", { copy: to.id });
    } else {
      const old = need(main), thin = (await loadBeyond(old.open(signal))).where, second = copy ?? (d.stay ? old : null);
      if (thin && copy?.place !== thin.id) throw new AppError("away", `Phần cũ nằm ở ${thin.label}, mà nơi đó không phải bản sao đang nối.`);
      if (theirs && ![old.place, copy?.place].includes(theirs.id)) throw new AppError("away", `Phần cũ của ${to.label} nằm ở ${theirs.label}. Hãy chép từ đó sang đây trước.`);
      if (plan.old === "leave") {
        if (!second) throw new AppError("other", "Nơi cũ không làm bản sao được, nên không để tin cũ ở lại đó được. Hãy chọn chép hết sang.");
        if (copy && !(await pass("sync", old, copy, { back: true }))) return report;
        const source = thin && copy ? new Reach(old.open(signal), { id: copy.place, label: copy.label, open: () => copy.open(signal) }) : old.open(signal);
        const { alike, ...r } = await leave({ from: source, to: to.open(signal), where: { id: second.place, label: second.label }, log, signal, now: d.now, onProgress: (p) => d.onProgress("leave", p) });
        Object.assign(report, { left: 0, error: undefined }, r, { stage: "leave" });
        if (r.outcome !== "done") return report;
        const synced = copy && (await (await d.book(old, copy)).all());
        await carry(to, second, [], (_, path, size) => alike.get(path) === size && (!synced || twin(synced.get(path), size)));
      } else {
        // Bản sao có mọi thứ của kho chính, cộng với phần kho chính hay nơi mới từng để lại đó
        const via = copy && (thin || theirs?.id === copy.place) ? copy : null, from = via ?? old;
        if (via && !(await pass("sync", old, via, { back: true }))) return report;
        if (!(await pass("send", from, to))) return report;
        await neat(to, dirsOf(old));
        if (full() && (await fulfil(to.open(), [old.place, copy?.place ?? ""]))) report.whole = true;
        const sent = await d.book(from, to);
        if (second && second.id === from.id) await carry(to, second, [sent], ([r], path, size) => twin(r!.get(path), size));
        else if (second) await carry(to, second, [sent, await d.book(old, second)], both);
      }
      report.second = second?.label;
      await change("main", { main: to.id, copy: second?.id ?? null });
    }
  } catch (e) {
    if (!signal.aborted) { report.outcome = "failed"; report.error = { code: e instanceof AppError ? e.code : "other", message: messageOf(e) }; log("failed", { ...report.error, stack: e instanceof Error ? e.stack : undefined }); }
  }
  if (signal.aborted && !report.changed) report.outcome = "stopped";
  return report;
}
