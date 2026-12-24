/**
 * Bản sao có bị mất gì mà chỉ nó giữ không. Kho chính còn thì lượt chép tự bù lại rồi; còn phần cũ và ảnh đã dọn khỏi máy thì chỉ có một bản, mất ở đó là mất hẳn, nên phải báo sớm.
 * Google Drive giữ thùng rác 30 ngày, nên xem mỗi tuần một lần là còn kịp lấy lại.
 */
import { AppError, messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import type { ConversationInfo, DayFile } from "../core/types.ts";
import { sentOn } from "../core/usage.ts";
import type { Ledger, Row } from "../storage/ledger.ts";
import { readJson, type FileEntry, type ListedStore } from "../storage/store.ts";
import type { Log } from "./log.ts";
import { nameless } from "./move.ts";

export interface Lost {
  files: number; bytes: number;
  /** Trong số đó, bao nhiêu file là tin nhắn của một ngày */
  days: number;
  /** Ngày gửi cũ nhất và mới nhất, khi tên file có ghi */
  from?: string; to?: string;
}
export interface LostDeps { main: ListedStore; copy: ListedStore; ledger: Ledger; log: Log; signal: AbortSignal; random: () => number; /** Người dùng đã biết: ghi vào sổ để thôi nhắc */ forget?: true }

const INFO = /^\d+\/conversations\/[^/]+\/info\.json$/, DAY = /^\d+\/conversations\/[^/]+\/\d{4}\/(\d{4}-\d\d-\d\d)\.json$/;

/** main, copy: danh sách đầy đủ vừa liệt kê. Ghi thêm vào sổ những file chỉ bản sao có, để tuần sau biết là còn hay mất. */
export async function findLost(d: LostDeps, main: Map<string, FileEntry>, copy: Map<string, FileEntry>, rows: Map<string, Row>): Promise<Lost | undefined> {
  const at = (path: string) => d.copy.kept?.(path) ?? path, names = new Set([...main.keys()].map(at));
  // Kho mã hoá rút ngắn tên quá dài, còn sổ có thể ghi tên đầy đủ
  const full = d.copy.kept && new Map([...rows.keys()].filter((p) => !main.has(p)).map((p) => [at(p), p]));
  const next = new Map<string, Row>(), gone = new Map<string, number>();
  for (const f of copy.values()) {
    if (names.has(f.path)) continue;
    const path = full?.get(f.path) ?? f.path;
    // Kho chính tự nhiên mất thì giữ dòng cũ, để guard vẫn đếm được là đã mất bao nhiêu
    if (!rows.get(path)?.ok) next.set(path, { mark: f.mark, size: f.size, ok: true, far: true });
  }
  // Kho chính có thì lượt chép đã lo, ở đây chỉ xem những gì kho chính không có
  for (const [path, r] of rows) if (r.ok && !main.has(path) && !names.has(at(path)) && !copy.has(at(path))) gone.set(path, r.size);
  // Sổ nằm trong trình duyệt nên có thể mất. info.json thì ở ngay kho chính và ghi đủ ngày nào từng có tin
  const old: { path: string; messages: number }[] = [];
  await lanes(12, [...main.keys()].filter((p) => INFO.test(p)), async (path) => {
    d.signal.throwIfAborted();
    const info = await readJson<ConversationInfo>(d.main, path).catch(() => null), dir = path.slice(0, -"info.json".length);
    for (const [day, x] of Object.entries(info?.days ?? {})) {
      const file = `${dir}${day.slice(0, 4)}/${day}.json`;
      if (main.has(file) || !x.messages) continue;
      if (copy.has(at(file))) old.push({ path: file, messages: x.messages }); else if (!gone.has(file) && !(rows.get(file)?.far && !rows.get(file)!.ok)) gone.set(file, 0);
    }
  });
  // Mở thử một ngày: có file mà không đọc được thì cũng là mất
  const one = old[Math.floor(d.random() * old.length)];
  if (one) {
    let why = "";
    try { const f = await readJson<DayFile>(d.copy, one.path); if (!f?.messages?.length) why = "trống"; } catch (e) { if (!(e instanceof AppError) || e.code !== "other") throw e; why = messageOf(e); }
    if (why) { gone.set(one.path, copy.get(at(one.path))!.size); d.log("copy-unreadable", { file: nameless(one.path) }); }
  }
  if (d.forget) { for (const [path, size] of gone) next.set(path, { mark: "", size, ok: false, far: true }); d.log("copy-forget", { files: gone.size }); }
  for (const [path, r] of next) rows.set(path, r);
  if (next.size) await d.ledger.putAll(next);
  if (!gone.size || d.forget) return undefined;
  const when = [...gone.keys()].flatMap((p) => DAY.exec(p)?.[1] ?? sentOn(p) ?? []).sort(), out: Lost = { files: gone.size, bytes: [...gone.values()].reduce((n, x) => n + x, 0), days: [...gone.keys()].filter((p) => DAY.test(p)).length, ...(when.length && { from: when[0], to: when.at(-1) }) };
  d.log("copy-lost", { ...out, sample: [...gone.keys()].slice(0, 5).map(nameless) });
  return out;
}
