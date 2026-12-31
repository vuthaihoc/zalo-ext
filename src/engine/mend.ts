/**
 * Bản sao còn giữ thứ mà file cùng tên ở kho chính đã mất: ghi bản gộp vào kho chính, để vòng chép ngay sau đó làm hai bên giống hệt nhau.
 * Chỉ thêm vào file kho chính đang có. File kho chính không có thì vẫn chỉ nằm ở bản sao.
 */
import { dayOf, isoLocal } from "../core/day.ts";
import { messageOf } from "../core/errors.ts";
import { lanes } from "../core/lanes.ts";
import { stickerKey, stickerLabel } from "../core/stickers.ts";
import type { ConversationInfo, DayFile, Stickers } from "../core/types.ts";
import { exists, readJson, writeJson, type Store } from "../storage/store.ts";
import { TIMEZONE, updateIndex, updateInfo, writeDay } from "./archive.ts";
import { mediaIn } from "./full-names.ts";
import type { Log } from "./log.ts";
import { stickersPath } from "./stickers.ts";
import { isDay, unite } from "./union.ts";

export interface Back {
  /** Kho chính. Bấm Dừng cũng không cắt ngang, để ngày vừa ghi và danh sách ngày luôn khớp nhau */
  store: Store;
  /** Chạy khi không có lượt backup nào đang ghi, và giữ các lượt đó đợi tới khi xong. null: đang bận, để lần sau */
  alone<T>(fn: () => Promise<T>): Promise<T | null>;
}
/** File có ở cả hai nơi mà bản sao còn giữ nhiều hơn. json: nội dung ở bản sao */
export interface Extra { path: string; json: unknown }

const mediaOf = (f: DayFile) => f.messages.flatMap((m) => [...(m.media ?? []).flatMap((x) => (x.status === "saved" && x.path ? [x.path] : [])), ...(m.link?.image ? [m.link.image] : [])]);
const group = <T>(list: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of list) m.set(key(x), [...(m.get(key(x)) ?? []), x]); return m; };

/** Trả về những file đã được bù ở kho chính, và số ngày trong đó. Chỗ nào không ghi được thì bỏ qua, bản gộp vẫn nằm ở bản sao. */
export async function mend(d: { back: Back; copy: Store; has: (path: string) => boolean; log: Log; signal: AbortSignal; now?: () => number }, extras: Extra[]) {
  const { store, alone } = d.back, now = d.now ?? Date.now, done = new Set<string>();
  let days = 0;
  const attempt = async (fn: () => Promise<void>) => { try { await fn(); } catch (e) { d.signal.throwIfAborted(); d.log("mend-error", { error: messageOf(e) }); } };
  for (const [root, mine] of group(extras, (x) => x.path.slice(0, x.path.indexOf("/") + 1))) {
    const infos: ConversationInfo[] = [], known = await readJson<Stickers>(store, stickersPath(root)).catch(() => null);
    // Danh sách cuộc trò chuyện, ảnh đại diện, nhãn dán nằm ngay ở thư mục tài khoản
    const top = mine.filter((x) => x.path.split("/").length === 2), convs = group(mine.filter((x) => !top.includes(x)), (x) => x.path.split("/").slice(0, 3).join("/"));
    const bring = async (p: string) => {
      d.signal.throwIfAborted();
      if (await exists(store, root + p)) return;
      const data = await d.copy.read(root + p);
      if (data) await store.write(root + p, data);
    };
    for (const [dir, list] of convs) await attempt(async () => {
      const inside = list.filter((x) => isDay(x.path)).sort((a, b) => (a.path < b.path ? -1 : 1)), said = list.find((x) => !isDay(x.path)), path = `${dir}/info.json`;
      // Ảnh của những tin sắp thêm vào phải có trước. Tên ảnh có mã tin nên không đụng file nào backup đang ghi
      for (const x of inside) {
        const have = await readJson<DayFile>(store, x.path), both = have && (unite(x.path, have, x.json) as DayFile | null), old = new Set(have && mediaOf(have));
        await lanes(3, both ? mediaOf(both).filter((p) => !old.has(p)) : [], bring);
      }
      d.signal.throwIfAborted();
      const ok = await alone(async () => {
        const old = await readJson<ConversationInfo>(store, path), next: { path: string; have: DayFile; file: DayFile }[] = [];
        if (!old) return false;
        for (const x of inside) {
          const have = await readJson<DayFile>(store, x.path), both = have && (unite(x.path, have, x.json) as DayFile | null); // đọc lại, vì backup có thể vừa ghi
          if (both) next.push({ path: x.path, have: have!, file: { ...both, updatedAt: isoLocal(now(), both.timezone ?? TIMEZONE) } });
        }
        // Xoá dấu giờ của các ngày này trước. Lỡ đứt giữa chừng thì Thư viện vẫn biết mà đọc lại
        if (next.length) await writeJson(store, path, { ...old, days: { ...old.days, ...Object.fromEntries(next.flatMap(({ file: f }) => (old.days[f.date] ? [[f.date, { ...old.days[f.date]!, at: "" }]] : []))) } });
        for (const x of next) await writeDay(store, x.path.slice(0, -5), x.have, x.file, d.has(x.path.replace(/json$/, "md")), (s) => stickerLabel(known, stickerKey(s)));
        let info = next.length ? updateInfo(old, { conv: old, name: old.name, dir: old.dir, today: dayOf(now(), TIMEZONE), files: next.map((x) => x.file), covered: [] }) : old;
        if (said) info = (unite(path, info, said.json) as ConversationInfo | null) ?? info;
        if (info !== old) await writeJson(store, path, info);
        infos.push(info);
        days += next.length;
        return true;
      });
      if (ok) for (const x of list) done.add(x.path);
    });
    if (infos.length || top.length) await attempt(async () => {
      for (const x of top) {
        const have = await readJson(store, x.path), old = new Set(mediaIn(have)), both = have && unite(x.path, have, x.json);
        await lanes(3, [...new Set(mediaIn(both))].filter((p) => !old.has(p)), bring);
      }
      const ok = await alone(async () => {
        const at = isoLocal(now(), TIMEZONE);
        if (infos.length) await updateIndex(store, root, infos, at);
        for (const x of top) { const have = await readJson(store, x.path), both = have && unite(x.path, have, x.json); if (both) await writeJson(store, x.path, { ...both, updatedAt: at }); }
        return true;
      });
      if (ok) for (const x of top) done.add(x.path);
    });
  }
  d.log("mend", { asked: extras.length, done: done.size, days });
  return { done, days };
}
