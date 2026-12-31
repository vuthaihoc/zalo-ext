/** Ảnh trong thẻ xem trước của link. Zalo đã tải sẵn ảnh này về máy chủ của họ, nên lấy từ đó mà không phải hỏi tới trang được dẫn. Hỏng thì thôi, không được làm hỏng việc lưu tin nhắn. */
import { sniff } from "../core/image/embed.ts";
import type { Slots } from "../core/lanes.ts";
import type { Message } from "../core/types.ts";
import { exists, StoreError } from "../storage/store.ts";
import { hashOf, IMAGES } from "./faces.ts";
import { isZalo } from "./fetch.ts";
import { hostOf } from "./log.ts";
import type { Deps, MediaError } from "./types.ts";

const LIMIT = 2 * 1024 * 1024;

/** Mỗi lượt backup dùng một bộ này: cùng một link gửi vào nhiều nhóm thì ảnh chỉ tải và lưu một lần. slots: chỗ tải dùng chung với ảnh và tệp */
export function cardSaver(deps: Deps, root: string, slots: Slots) {
  const { store } = deps, asked = new Map<string, Promise<string | null | undefined>>(), written = new Map<string, Promise<void>>();
  /** Trả về đường dẫn trong kho. null: không có ảnh, lần sau khỏi thử. undefined: do mạng, lần sau thử lại */
  async function fetchCard(url: string): Promise<string | null | undefined> {
    if (!isZalo(url)) return null;
    const tired = `link ${url}`;
    if (deps.tired?.has(tired)) return undefined;
    try {
      const { bytes } = await deps.fetchMedia(url, LIMIT), ext = sniff(bytes)?.ext;
      if (!ext || !(IMAGES.has(ext) || ext === "jxl")) return null;
      // Tên theo nội dung, không bao giờ ghi đè
      const path = `media/links/${await hashOf(bytes)}.${ext}`, put = async () => { if (!(await exists(store, root + path))) await store.write(root + path, bytes); };
      if (!written.has(path)) written.set(path, put());
      await written.get(path);
      return path;
    } catch (e) {
      if (e instanceof StoreError && e.code !== "blocked") throw e;
      if (deps.signal.aborted || (e as Partial<MediaError>).kind === "expired" || (e as Partial<MediaError>).kind === "too-big") return deps.signal.aborted ? undefined : null;
      deps.tired?.set(tired, { status: "failed" });
      return undefined;
    }
  }
  /** on: người dùng có cho lưu ảnh không */
  return async (messages: Message[], on: boolean): Promise<Message[]> => {
    if (!messages.some((m) => m.link?.thumb !== undefined)) return messages;
    return Promise.all(messages.map(async (m) => {
      if (m.link?.thumb === undefined) return m;
      const { thumb, ...link } = m.link;
      if (!on || m.recalled) return { ...m, link };
      if (!asked.has(thumb)) asked.set(thumb, slots(() => fetchCard(thumb)));
      const image = await asked.get(thumb);
      deps.log("link-image", { host: hostOf(thumb), result: image ? "saved" : image === null ? "none" : "later" });
      return { ...m, link: image === undefined ? link : { ...link, image } };
    }));
  };
}
