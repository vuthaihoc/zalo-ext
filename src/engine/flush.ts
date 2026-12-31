import { withContext } from "../core/context.ts";
import { dayOf, isoLocal } from "../core/day.ts";
import { AppError, messageOf } from "../core/errors.ts";
import { merge, messageKey } from "../core/merge.ts";
import { stickerKey, stickerLabel } from "../core/stickers.ts";
import type { ConversationInfo, DayFile, Folders, Stickers } from "../core/types.ts";
import { exists, readJson, writeJson, type HeldStore, type Store } from "../storage/store.ts";
import { again, conversationDirs, FATAL, foldersPath, saveFolders, statsOf, updateIndex, updateInfo, writeDay, TIMEZONE, type ArchiveInfo } from "./archive.ts";
import type { Log } from "./log.ts";
import { stickersPath } from "./stickers.ts";

interface FlushDeps { held: HeldStore; store: Store; markdown: boolean; now: () => number; signal: AbortSignal; log: Log }

/**
 * Gộp phần giữ tạm vào kho. Chỉ xoá khỏi phần giữ tạm sau khi đã ghi xong từng cuộc trò chuyện, nên bị ngắt giữa chừng thì chạy lại là được.
 * Mất kho giữa chừng thì ném lỗi; hỏng riêng một cuộc thì giữ lại cuộc đó và đi tiếp. Trả về số cuộc đã ghi.
 */
export async function flush(d: FlushDeps): Promise<{ done: number; kept: number }> {
  const keys = await d.held.keys();
  const out = { done: 0, kept: 0 };
  const accounts = [...new Set(keys.map((k) => k.split("/")[0]!))].filter((a) => a !== "_logs");
  for (const account of accounts) {
    const root = `${account}/`, mine = keys.filter((k) => k.startsWith(root));
    if (mine.includes(`${root}backup.json`) && !(await exists(d.store, `${root}backup.json`))) await d.store.write(`${root}backup.json`, (await d.held.read(`${root}backup.json`))!);
    const tz = (await readJson<ArchiveInfo>(d.store, `${root}backup.json`))?.timezone ?? TIMEZONE;
    const folders = mine.includes(foldersPath(root)) ? await readJson<Folders>(d.held, foldersPath(root)) : null;
    if (folders) await saveFolders(d.store, root, folders);
    const dirs = await conversationDirs(d.store, root), names = await readJson<Stickers>(d.store, stickersPath(root)).catch(() => null);
    const infos: ConversationInfo[] = [];
    let kept = 0;
    try {
      for (const dir of new Set(mine.filter((k) => k.startsWith(`${root}conversations/`)).map((k) => k.split("/")[2]!))) {
        if (d.signal.aborted) return out;
        try {
          const { info, used } = await again(() => flushConversation(d, root, dir, dirs.get(dir.split("__")[0]!), mine, names));
          if (info) infos.push(info);
          await d.held.drop([...mine.filter((k) => k.startsWith(`${root}conversations/${dir}/`)), ...used]);
          out.done++;
        } catch (e) {
          if (e instanceof AppError && FATAL.has(e.code)) throw e;
          kept++;
          d.log("flush-error", { conv: dir.split("__")[0], error: messageOf(e) });
        }
      }
    } finally {
      if (infos.length) await updateIndex(d.store, root, infos, isoLocal(d.now(), tz)).catch((e) => d.log("flush-error", { error: messageOf(e) }));
    }
    out.kept += kept;
    for (const k of mine.filter((k) => k.startsWith(`${root}_runs/`))) await d.store.write(k, (await d.held.read(k))!);
    // Ghi hết rồi thì dọn cả ảnh mồ côi của lượt bị ngắt; còn cuộc hỏng thì ảnh của nó phải ở lại
    await d.held.drop(kept ? mine.filter((k) => k.startsWith(`${root}_runs/`)) : mine);
  }
  const logs = keys.filter((k) => k.startsWith("_logs/"));
  for (const k of logs) await d.store.write(k, (await d.held.read(k))!);
  await d.held.drop(logs);
  return out;
}

async function flushConversation(d: FlushDeps, root: string, dir: string, existing: string | undefined, mine: string[], names: Stickers | null) {
  const from = `${root}conversations/${dir}/`, to = `${root}conversations/${existing ?? dir}/`;
  const heldInfo = await readJson<ConversationInfo>(d.held, `${from}info.json`);
  const old = existing ? await readJson<ConversationInfo>(d.store, `${to}info.json`) : null;
  const files: DayFile[] = [], used: string[] = [];
  for (const path of mine.filter((k) => k.startsWith(from) && /\/\d{4}-\d\d-\d\d\.json$/.test(k)).sort()) {
    const next = await readJson<DayFile>(d.held, path);
    if (!next) continue;
    const target = to + path.slice(from.length, -".json".length);
    const saved = await readJson<DayFile>(d.store, `${target}.json`);
    const known = new Map(saved?.messages.map((m) => [messageKey(m), m]));
    for (const m of next.messages) for (const [i, x] of (m.media ?? []).entries()) {
      if (x.status !== "saved" || !x.path) continue;
      used.push(root + x.path);
      if (known.get(messageKey(m))?.media?.[i]?.status === "saved") continue;
      const blob = await d.held.read(root + x.path);
      if (blob) await d.store.write(root + x.path, blob);
      else if (!(await exists(d.store, root + x.path))) { x.status = "failed"; x.reason = "Mất file trong phần giữ tạm"; delete x.path; }
    }
    for (const { link } of next.messages) if (link?.image) {
      const at = root + link.image, blob = await d.held.read(at);
      used.push(at);
      // Tên theo nội dung nên cuộc khác có thể đã đưa đúng ảnh này vào kho rồi
      if (await exists(d.store, at)) continue;
      if (blob) await d.store.write(at, blob); else delete link.image;
    }
    const messages = withContext(merge(saved?.messages ?? [], next.messages, next.updatedAt));
    const file: DayFile = {
      ...next, closed: next.closed || !!saved?.closed, updatedAt: isoLocal(d.now(), next.timezone),
      stats: statsOf(messages), participants: { ...saved?.participants, ...next.participants }, messages,
    };
    await writeDay(d.store, target, saved, file, d.markdown, (s) => stickerLabel(names, stickerKey(s)));
    files.push(file);
  }
  if (!files.length) return { info: null, used };
  const { conversation: conv, timezone } = files[0]!;
  const info = updateInfo(old, { conv, name: heldInfo?.name ?? conv.name, dir: existing ?? dir, today: dayOf(d.now(), timezone), files, covered: heldInfo?.coverage ?? [] });
  if (JSON.stringify(info) !== JSON.stringify(old)) await writeJson(d.store, `${to}info.json`, info);
  return { info, used };
}
