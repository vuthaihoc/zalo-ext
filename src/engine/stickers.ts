/** Hình và chữ của nhãn dán. Mỗi nhãn lưu một lần, dùng chung cho mọi cuộc trò chuyện. Hỏng thì thôi, không được làm hỏng việc lưu tin nhắn. */
import { AppError, messageOf } from "../core/errors.ts";
import { sniff } from "../core/image/embed.ts";
import { fullestFrame } from "../core/image/frames.ts";
import { slots } from "../core/lanes.ts";
import { isKnown, stickerKey, stickerLabel, stickerOf, type StickerId } from "../core/stickers.ts";
import type { Bytes, Message, Sticker, Stickers } from "../core/types.ts";
import { exists, readJson, writeJson, type Store } from "../storage/store.ts";
import { again, FATAL } from "./archive.ts";
import { hashOf, IMAGES } from "./faces.ts";
import type { Deps } from "./types.ts";

export const stickersPath = (root: string) => `${root}stickers.json`;
const LIMIT = 2 * 1024 * 1024, PARALLEL = 4;
/** Mỗi lần hỏi Zalo chừng này nhãn, để kịp hạn trả lời */
const ASK = 20;
/** Hỏng liền chừng này hình vì mạng thì thôi, để lượt sau */
const GIVE_UP = 6;

/** Bộ Củ hành có sẵn trong Zalo nên hình nằm ở chỗ khác. Cả hai nơi đều không cần đăng nhập. */
const addressOf = (s: StickerId) => (s.catId === 0 ? `https://stc-chat.zdn.vn/images/stickers/default/thumb/${s.id}.png` : `https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=${s.id}&size=240`);
const whole = (s: Sticker | undefined) => !!s?.path && isKnown(s);

/** spare: chỉ là một khung của nhãn động. Vài bộ có nền đen trong khung, nên chỉ dùng khi không còn hình nào khác */
async function pictureIn(bytes: Bytes): Promise<{ bytes: Bytes; ext: string; spare?: true } | null> {
  const ext = sniff(bytes)?.ext;
  if (ext) return IMAGES.has(ext) ? { bytes, ext } : null;
  const frame = await fullestFrame(bytes).catch(() => null);
  return frame && sniff(frame)?.ext === "png" ? { bytes: frame, ext: "png", spare: true } : null;
}

/** Mỗi lượt backup dùng một bộ này. met: những nhãn các gói live trước đã xét rồi, để khỏi xét lại */
export function stickerSaver(deps: Deps, root: string, today: string, at: () => string, met?: Set<string>) {
  const store = deps.store, asked = new Set<string>(), found = new Map<string, Sticker>(), queue = new Map<string, StickerId & { urls?: string[] }>();
  let have: Stickers | null | undefined, tired = 0, silent = 0;

  /** Nhiều cuộc cùng gọi thì từng lần một: cuộc tới sau phải đợi biết chữ của nhãn dán rồi mới ghi Markdown */
  const turn = slots(1);
  const safe = (fn: () => Promise<void>) => turn(async () => {
    try { await fn(); } catch (e) {
      if (e instanceof AppError && FATAL.has(e.code)) throw e;
      deps.log("extra-error", { what: "stickers", error: messageOf(e) });
    }
  });
  const load = async () => { if (have === undefined) have = await readJson<Stickers>(store, stickersPath(root)); };
  const now = (key: string) => found.get(key) ?? have?.stickers[key];

  async function ask(list: Iterable<StickerId>) {
    const fresh = new Map<string, StickerId>();
    for (const s of list) {
      const key = stickerKey(s);
      if (!stickerOf(key) || asked.has(key)) continue;
      asked.add(key);
      const old = have?.stickers[key];
      if (!whole(old) && old?.tried !== today && !met?.has(`s/${key}`)) fresh.set(key, { id: s.id, catId: s.catId });
    }
    const wanted = [...fresh].filter(([key]) => !isKnown(have?.stickers[key])).map(([, s]) => s);
    for (let i = 0; i < wanted.length && silent < 2 && !deps.signal.aborted; i += ASK) {
      const part = wanted.slice(i, i + ASK);
      const got = await deps.zalo.stickers!(part).catch((e): Record<string, never> => {
        // Zalo đổi mã phần nhãn dán thì vẫn còn hình
        if (e instanceof AppError && e.code !== "changed" && FATAL.has(e.code)) throw e;
        deps.log("extra-error", { what: "stickers", error: messageOf(e) });
        return {};
      });
      const told = Object.entries(got).filter(([key]) => fresh.has(key));
      // Hỏi mà không thấy gì hai lần liền thì thôi, khỏi bắt cả lượt chờ
      silent = told.length ? 0 : silent + 1;
      for (const [key, { urls, ...x }] of told) { found.set(key, { ...have?.stickers[key], ...x }); Object.assign(fresh.get(key)!, { urls }); }
    }
    for (const [key, s] of fresh) { queue.set(key, s); met?.add(`s/${key}`); }
  }

  return {
    /** Hỏi chữ của những nhãn chưa biết. Gọi trước khi ghi file ngày, để Markdown ghi được chữ đó. */
    learn: async (messages: Pick<Message, "sticker">[]) => {
      const list = messages.flatMap((m) => m.sticker ?? []);
      if (list.length) await safe(async () => { await load(); if (deps.zalo.stickers) await ask(list); });
    },
    label: (s: StickerId) => stickerLabel({ stickers: Object.fromEntries([[stickerKey(s), now(stickerKey(s)) ?? {}]]) } as Stickers, stickerKey(s)),

    /** Tải hình của những nhãn vừa gặp. all: xét cả nhãn trong những tin đã lưu từ trước khi biết lưu hình */
    save: (all = false) => safe(async () => {
      if (!deps.zalo.stickers) return;
      let old: string[] | null = null;
      if (all && !deps.signal.aborted) {
        await load();
        if (!have?.swept) old = (await deps.stickers?.().catch((e) => { deps.log("extra-error", { what: "stickers", error: messageOf(e) }); return null; })) ?? null;
        // Cả những nhãn các lượt trước còn thiếu chữ hoặc hình
        await ask([...(old ?? []), ...Object.keys(have?.stickers ?? {})].flatMap((k) => stickerOf(k) ?? []));
      }
      const jobs = [...queue], began = tired;
      queue.clear();
      if (!jobs.length && !found.size && !old) return;
      let next = 0, saved = 0, failed = 0;
      const worker = async () => {
        while (next < jobs.length && tired < GIVE_UP && !deps.signal.aborted) {
          const [key, s] = jobs[next++]!, before = now(key);
          if (before?.path) { if (!whole(before)) found.set(key, { ...before, tried: today }); continue; }
          let got: Awaited<ReturnType<typeof pictureIn>> = null, lost = false;
          for (const url of new Set([addressOf(s), ...(s.urls ?? [])])) {
            if (got && !got.spare) break;
            try { const p = await pictureIn((await deps.fetchMedia(url, LIMIT)).bytes); if (!got || (p && !p.spare)) got = p; tired = 0; } catch (e) {
              if (deps.signal.aborted) return;
              if ((e as { kind?: string }).kind === "failed") lost = true;
            }
          }
          if (got) {
            // Tên theo nội dung như ảnh đại diện, không bao giờ ghi đè
            const path = `media/stickers/${key}__${await hashOf(got.bytes)}.${got.ext}`;
            if (!(await exists(store, root + path))) await store.write(root + path, got.bytes);
            const done = { ...before, path };
            found.set(key, whole(done) ? done : { ...done, tried: today });
            saved++;
          } else {
            failed++;
            // Mất mạng thì lượt sau thử lại ngay; Zalo không còn hình thì mai mới thử
            if (lost) tired++;
            found.set(key, { ...before, ...(!lost && { tried: today }) });
          }
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      // Chưa kịp xét thì cũng ghi tên lại, để lượt sau còn biết mà tải
      for (const [key] of jobs.slice(next)) found.set(key, { ...now(key) });
      if (saved || failed) deps.log("stickers", { asked: jobs.length, saved, failed, named: jobs.filter(([k]) => now(k)?.text).length, stopped: (tired >= GIVE_UP && began < GIVE_UP) || undefined });
      have = await write(deps.closing ?? store, root, found, !!old && !deps.signal.aborted, at());
      found.clear();
    }),
  };
}

const write = (store: Store, root: string, found: Map<string, Sticker>, swept: boolean, updatedAt: string) => again(async () => {
  const old = await readJson<Stickers>(store, stickersPath(root));
  if (!swept && !found.size) return old;
  const stickers = { ...old?.stickers };
  for (const [key, { tried, ...x }] of found) { const y = { ...stickers[key], ...x }; delete y.tried; stickers[key] = whole(y) || !tried ? y : { ...y, tried }; }
  const next: Stickers = { schema: "khochat/stickers@1", updatedAt, stickers, ...((swept || old?.swept) && { swept: true }) };
  if (JSON.stringify({ ...next, updatedAt: "" }) === JSON.stringify({ ...old, updatedAt: "" })) return old;
  await writeJson(store, stickersPath(root), next);
  return next;
});
