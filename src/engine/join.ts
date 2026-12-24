/**
 * Dồn mỗi cuộc trò chuyện về một thư mục. Hai bản backup lập riêng rồi gộp vào nhau thì cùng một nhóm có thể nằm ở hai thư mục khác tên, vì nhóm đã đổi tên ở giữa. Thư viện và lượt backup chỉ dùng một thư mục, nên không dồn thì nửa kia như biến mất.
 * Không xoá thư mục cũ, chỉ ghi vào info.json của nó là đã dồn đi đâu. Đứt giữa chừng thì chạy lại từ đầu, kết quả vẫn vậy.
 */
import { isoLocal } from "../core/day.ts";
import type { ConversationInfo, DayFile } from "../core/types.ts";
import { exists, readJson, writeJson, type Store } from "../storage/store.ts";
import { allDirs, bestDir, statsOf, TIMEZONE, updateIndex, writeDay, type ConversationIndex } from "./archive.ts";
import type { Log } from "./log.ts";
import { unite } from "./union.ts";

export const yearPath = (dir: string, day: string) => `${dir}/${day.slice(0, 4)}/${day}`;
/** Gộp nhiều bản của cùng một ngày. Bản đứng trước được ưu tiên */
export const uniteDays = (files: (DayFile | null)[]) => files.reduce((a, b) => (!a || !b ? a ?? b : (unite("0/conversations/_/0000/_.json", a, b) as DayFile | null) ?? a), null);
/** Số đếm của cả cuộc sau khi có ngày vừa đổi */
export function recount(info: ConversationInfo): ConversationInfo {
  const days = Object.fromEntries(Object.entries(info.days).sort(([a], [b]) => (a < b ? -1 : 1))), sum = (k: "messages" | "images" | "files") => Object.values(days).reduce((n, d) => n + d[k], 0);
  return { ...info, days, totals: { messages: sum("messages"), images: sum("images"), files: sum("files"), days: Object.keys(days).length } };
}

/** prefer: thư mục muốn giữ của từng cuộc, theo mã. Trả về số cuộc vừa dồn */
export async function tidy(store: Store, accounts: string[], d: { prefer?: (account: string) => Promise<Map<string, string>>; log: Log; signal: AbortSignal; now?: () => number }) {
  let joined = 0;
  for (const id of accounts) {
    const root = `${id}/`, twice = [...(await allDirs(store, root))].filter(([, dirs]) => dirs.length > 1);
    if (!twice.length) continue;
    const prefer = await d.prefer?.(id), done: ConversationInfo[] = [], left = new Set<string>();
    for (const [key, dirs] of twice) {
      const infos = new Map<string, ConversationInfo>();
      for (const dir of dirs) { const i = await readJson<ConversationInfo>(store, `${root}conversations/${dir}/info.json`).catch(() => null); if (i) infos.set(dir, i); }
      const live = [...infos].filter(([, i]) => !i.joined).map(([dir]) => dir);
      if (live.length < 2) continue;
      const want = prefer?.get(key), into = want && infos.has(want) ? want : await bestDir(store, root, live), base = `${root}conversations/${into}`, at = isoLocal((d.now ?? Date.now)(), TIMEZONE);
      let info: ConversationInfo = { ...infos.get(into)!, joined: undefined };
      for (const from of live) {
        if (from === into) continue;
        const there = infos.get(from)!, old = `${root}conversations/${from}`;
        info = (unite(`${base}/info.json`, info, there) as ConversationInfo | null) ?? info;
        for (const day of Object.keys(there.days)) {
          d.signal.throwIfAborted();
          const mine = await readJson<DayFile>(store, `${yearPath(base, day)}.json`), other = await readJson<DayFile>(store, `${yearPath(old, day)}.json`);
          if (!other) continue;
          const file = { ...uniteDays([mine, other])!, updatedAt: at };
          await writeDay(store, yearPath(base, day), mine, file, await exists(store, `${yearPath(old, day)}.md`));
          info.days[day] = { ...info.days[day], ...statsOf(file.messages), at: file.updatedAt };
        }
      }
      info = recount(info);
      await writeJson(store, `${base}/info.json`, info); // xong hết rồi mới ghi hai dấu này
      for (const from of live) if (from !== into) { left.add(from); await writeJson(store, `${root}conversations/${from}/info.json`, { ...infos.get(from)!, joined: into } satisfies ConversationInfo); }
      done.push(info);
      joined++;
    }
    if (!done.length) continue;
    const path = `${root}conversations.json`, index = await readJson<ConversationIndex>(store, path);
    if (index) await writeJson(store, path, { ...index, conversations: index.conversations.filter((c) => !left.has(c.dir)) });
    await updateIndex(store, root, done, isoLocal((d.now ?? Date.now)(), TIMEZONE));
  }
  if (joined) d.log("joined", { conversations: joined });
  return joined;
}
