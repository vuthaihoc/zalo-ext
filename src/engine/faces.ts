/** Ảnh đại diện của người và nhóm, để Thư viện hiện như trong Zalo. Hỏng thì thôi, không được làm hỏng việc lưu tin nhắn. */
import { AppError, messageOf } from "../core/errors.ts";
import { sniff } from "../core/image/embed.ts";
import { slots } from "../core/lanes.ts";
import type { Avatar, Avatars, Bytes } from "../core/types.ts";
import { exists, readJson, writeJson, type Store } from "../storage/store.ts";
import { again, FATAL } from "./archive.ts";
import type { Deps } from "./types.ts";

export const avatarsPath = (root: string) => `${root}avatars.json`;
const LIMIT = 2 * 1024 * 1024, PARALLEL = 4;
export const IMAGES = new Set(["jpg", "png", "webp", "gif", "avif"]);
/** Hỏng liền chừng này ảnh vì mạng thì thôi, để lượt sau */
const GIVE_UP = 6;

type Kind = "people" | "groups";
type Ask = Record<Kind, Iterable<string>>;

/** Zalo đổi phần chữ ký sau dấu ? liên tục dù ảnh vẫn thế, nên chỉ so đường dẫn. null: Zalo đang dùng ảnh mặc định */
function sourceOf(address: string): { url: string; src: string } | null {
  try {
    const url = new URL(address, "https://zalo.me"), src = url.pathname;
    return src.length < 2 || src.includes("default") ? null : { url: url.href, src };
  } catch { return null; }
}

export const hashOf = async (b: Bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].slice(0, 6).map((x) => x.toString(16).padStart(2, "0")).join("");

/** Mỗi lượt backup dùng một bộ này: gọi bao nhiêu lần cũng được, mỗi người và nhóm chỉ xét một lần. met: những ai các lượt trước đã xét rồi, để khỏi xét lại */
export function faceSaver(deps: Deps, root: string, today: string, at: () => string, met?: Set<string>) {
  const asked: Record<Kind, Set<string>> = { people: new Set(), groups: new Set() }, store = deps.store;
  /** Nhiều cuộc cùng gọi thì từng lần một, vì tất cả ghi chung một file danh sách */
  const turn = slots(1);
  let have: Avatars | null | undefined, tired = 0;

  /** all: xét cả những người đã có trong mục lục Thư viện, cho kho có từ trước khi biết lưu ảnh đại diện */
  return (ask: Ask, all = false) => turn(() => save(ask, all));

  async function save(ask: Ask, all: boolean): Promise<void> {
    if (!deps.zalo.avatars || tired >= GIVE_UP || deps.signal.aborted) return;
    try {
      have ??= await readJson<Avatars>(store, avatarsPath(root));
      const known = all && !have?.swept ? (await deps.known?.().catch(() => [])) ?? [] : [];
      const fresh = (k: Kind, list: Iterable<string>) => [...new Set(list)].filter((id) => /^[1-9]\d*$/.test(id) && !asked[k].has(id) && asked[k].add(id) && !met?.has(`${k}/${id}`));
      const want = { people: fresh("people", [...ask.people, ...known]), groups: fresh("groups", ask.groups) };
      if (!want.people.length && !want.groups.length) return;
      const urls = await deps.zalo.avatars(want.people, want.groups);
      for (const k of ["people", "groups"] as const) for (const id of want[k]) met?.add(`${k}/${id}`);

      const jobs = (["people", "groups"] as const).flatMap((kind) => want[kind].flatMap((id) => {
        const s = sourceOf(urls[kind][id] ?? ""), old = have?.[kind][id];
        // Ảnh đã lưu rồi, hoặc hôm nay đã thử mà Zalo không còn ảnh đó
        return !s || (old?.src === s.src && (old.tried ? old.tried === today : old.path)) ? [] : [{ kind, id, old, ...s }];
      }));
      const found: Record<Kind, Record<string, Avatar>> = { people: {}, groups: {} };
      let next = 0, saved = 0, failed = 0, missed = 0;
      const worker = async () => {
        while (next < jobs.length && tired < GIVE_UP && !deps.signal.aborted) {
          const { kind, id, old, url, src } = jobs[next++]!;
          let bytes: Bytes, ext: string | undefined;
          try {
            const got = await deps.fetchMedia(url, LIMIT);
            bytes = got.bytes;
            // Ảnh không còn thì Zalo không báo lỗi mà chuyển sang hình mặc định
            ext = got.from && !sourceOf(got.from) ? undefined : sniff(bytes)?.ext;
            tired = 0;
          } catch (e) {
            if (deps.signal.aborted) return;
            failed++;
            // Mất mạng thì lượt sau thử lại ngay; ảnh hết hạn thì mai mới thử
            if ((e as { kind?: string }).kind === "failed") { tired++; missed++; } else { tired = 0; found[kind][id] = { ...(old?.path && { path: old.path }), src, tried: today }; }
            continue;
          }
          if (!ext || !IMAGES.has(ext)) { failed++; found[kind][id] = { ...(old?.path && { path: old.path }), src, tried: today }; continue; }
          // Tên theo nội dung nên đổi ảnh là ra file mới, không bao giờ ghi đè
          const path = `media/avatars/${kind === "groups" ? "g" : "u"}_${id}__${await hashOf(bytes)}.${ext}`;
          if (!(await exists(store, root + path))) await store.write(root + path, bytes);
          found[kind][id] = { path, src };
          saved++;
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      if (saved || failed) deps.log("avatars", { asked: want.people.length + want.groups.length, saved, failed, stopped: tired >= GIVE_UP || undefined });
      // Bấm Dừng giữa chừng thì vẫn ghi lại những ảnh vừa lưu xong
      have = await write(deps.closing ?? store, root, found, known.length > 0 && !missed && next >= jobs.length && !deps.signal.aborted, at());
    } catch (e) {
      if (e instanceof AppError && FATAL.has(e.code)) throw e;
      deps.log("extra-error", { what: "avatars", error: messageOf(e) });
    }
  }
}

const write = (store: Store, root: string, found: Record<Kind, Record<string, Avatar>>, swept: boolean, updatedAt: string) => again(async () => {
  const old = await readJson<Avatars>(store, avatarsPath(root));
  if (!swept && !Object.keys(found.people).length && !Object.keys(found.groups).length) return old;
  const next: Avatars = { schema: "khochat/avatars@1", updatedAt, people: { ...old?.people, ...found.people }, groups: { ...old?.groups, ...found.groups }, ...((swept || old?.swept) && { swept: true }) };
  if (JSON.stringify({ ...next, updatedAt: "" }) === JSON.stringify({ ...old, updatedAt: "" })) return old;
  await writeJson(store, avatarsPath(root), next);
  return next;
});
