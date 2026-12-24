/**
 * Kho chính có gì vừa đổi, mà không phải liệt kê cả kho. Dùng cho lượt chép bản sao hằng ngày: sau 10 năm thì xem hết hai nơi mất nhiều phút, trong khi mỗi ngày chỉ có vài chục file mới.
 * Mỗi lần ghi một ngày thì giờ đổi nằm luôn trong info.json của cuộc đó, và ảnh thì có tên trong file ngày. Nên chỉ cần đọc info.json nào khác lần trước rồi lần theo.
 * Có thể sót thứ ai đó tự chép tay vào kho; lượt xem toàn bộ mỗi tuần sẽ thấy.
 */
import { lanes } from "../core/lanes.ts";
import type { ConversationInfo } from "../core/types.ts";
import type { Row } from "../storage/ledger.ts";
import { readJson, type FileEntry, type ListedStore } from "../storage/store.ts";
import { mediaIn } from "./full-names.ts";
import { accountsOf, JUNK } from "./move.ts";

const LANES = 12;
const INFO = /^(\d+\/conversations\/[^/]+)\/info\.json$/;
/** Hai danh sách ảnh dùng chung: ảnh đại diện và hình nhãn dán có tên trong này */
const LISTS = ["avatars.json", "stickers.json"];

/** null: có gì đó lạ, phải xem toàn bộ. since: mọi thứ đổi trước lúc này đã sang bản sao rồi. */
export async function nearby(s: ListedStore, rows: Map<string, Row>, since: number, signal: AbortSignal): Promise<Map<string, FileEntry> | null> {
  const found = new Map<string, FileEntry>(), asked = new Set<string>(), before = new Set<string>(), ids = new Set(await accountsOf(s));
  for (const [path, r] of rows) if (r.ok && !r.far) { const m = INFO.exec(path); if (m) before.add(m[1]!); else if (path.endsWith("/backup.json") && !ids.has(path.split("/")[0]!)) return null; }
  if (!before.size) return null;
  const add = async (path: string) => {
    if (asked.has(path)) return;
    asked.add(path);
    signal.throwIfAborted();
    const f = await s.stat(path);
    if (f?.size) found.set(path, f);
  };
  const changed = (path: string) => { const f = found.get(path), r = rows.get(path); return !!f && !(r?.ok && !r.far && r.mark === f.mark && r.size === f.size); };
  /** Ảnh có tên trong file này mà chưa từng sang bản sao. File hỏng thì lúc chép sẽ báo */
  const media = async (root: string, path: string) => { for (const p of new Set(mediaIn(await readJson(s, path).catch(() => null)))) if (!rows.get(root + p)?.ok) await add(root + p); };

  for (const id of ids) {
    const root = `${id}/`, dirs = (await s.list(`${root}conversations`)).filter((d) => !JUNK.test(d)).map((d) => `${root}conversations/${d}`), here = new Set(dirs);
    // Bỗng thiếu nhiều cuộc: để lượt xem toàn bộ dừng lại hỏi
    const known = [...before].filter((d) => d.startsWith(root)), lost = known.filter((d) => !here.has(d));
    if (lost.length > Math.max(2, known.length / 10)) return null;
    await lanes(LANES, (await s.list(id)).filter((n) => n.includes(".") && !JUNK.test(n)), (n) => add(root + n));
    for (const f of await s.files(`${root}_runs`)) if (f.size && !JUNK.test(f.path)) found.set(f.path, f);
    for (const n of LISTS) if (changed(root + n)) await media(root, root + n);
    await s.peek?.(dirs);
    await lanes(LANES, dirs, async (dir) => {
      const path = `${dir}/info.json`;
      await add(path);
      if (!changed(path)) return;
      const info = await readJson<ConversationInfo>(s, path).catch(() => null);
      for (const [day, d] of Object.entries(info?.days ?? {})) {
        const at = Date.parse(d.at ?? "");
        if (at < since) continue;
        const file = `${dir}/${day.slice(0, 4)}/${day}`;
        await add(`${file}.json`);
        await add(`${file}.md`);
        if (changed(`${file}.json`)) await media(root, `${file}.json`);
      }
    });
  }
  // Lần trước chưa chép được, hoặc mở thử thấy hỏng
  await lanes(LANES, [...rows].filter(([, r]) => !r.ok && !r.far).map(([path]) => path), add);
  return found;
}
