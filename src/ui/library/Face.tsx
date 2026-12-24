import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { stickerKey, stickerLabel, stickerName, type StickerId } from "../../core/stickers.ts";
import type { Avatars, ConvType, Stickers } from "../../core/types.ts";
import type { Store } from "../../storage/store.ts";
import { useNear } from "./parts.tsx";

/** Kho đang mở, danh sách ảnh đại diện và nhãn dán trong đó */
export const Faces = createContext<{ store: Store; root: string; avatars: Avatars | null; stickers: Stickers | null } | null>(null);

/** Chữ đầu của từ đầu và từ cuối, như Zalo vẽ khi không có ảnh đại diện. */
function initials(name: string) {
  const w = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  return [w[0], w.length > 1 ? w.at(-1) : ""].map((x) => [...(x ?? "")][0] ?? "").join("").toUpperCase() || "#";
}

/** Một người có mặt ở hàng trăm chỗ nên cả trang dùng chung một ảnh. Ảnh chỉ vài KB nên giữ luôn tới khi đóng trang. */
const made = new WeakMap<Store, Map<string, Promise<string | null>>>();
function urlOf(store: Store, path: string) {
  const all = made.get(store) ?? new Map<string, Promise<string | null>>();
  made.set(store, all);
  let url = all.get(path);
  if (!url) all.set(path, (url = store.read(path).then((b) => b && URL.createObjectURL(b)).catch(() => { all.delete(path); return null; })));
  return url;
}

/** Đường dẫn tạm tới một hình dùng chung, chỉ đọc khi cuộn tới gần. null: không mở được */
function useShared(path: string | undefined) {
  const from = useContext(Faces), [box, near] = useNear<HTMLSpanElement>("400px"), [seen, setSeen] = useState<{ path: string; url: string | null } | null>(null);
  const store = from?.store, full = path && from ? from.root + path : null, url = seen && seen.path === full ? seen.url : undefined;
  useEffect(() => {
    if (!near || !store || !full || url !== undefined) return;
    let alive = true;
    void urlOf(store, full).then((u) => { if (alive) setSeen({ path: full, url: u }); });
    return () => { alive = false; };
  }, [near, store, full, url]);
  return { box, url, lost: () => setSeen({ path: full!, url: null }) };
}

/** Ảnh đại diện. Kho chưa có thì hiện chữ đầu của tên. */
export function Face({ name, type = "user", id }: { name: string; type?: ConvType; id: string }) {
  const { box, url, lost } = useShared(useContext(Faces)?.avatars?.[type === "group" ? "groups" : "people"]?.[id]?.path);
  return <span ref={box} className={`face ${type}`} aria-hidden="true">{url ? <img src={url} alt="" onError={lost} /> : initials(name)}</span>;
}

/** Hình nhãn dán. Kho chưa có hình thì ghi bằng chữ. */
export function StickerPicture({ sticker, title }: { sticker: StickerId; title: string }) {
  const s = useContext(Faces)?.stickers?.stickers[stickerKey(sticker)], name = stickerName(s), words = name ? `Nhãn dán: ${name}` : "Nhãn dán", plain = <p title={title}><em>{words}</em></p>;
  return s?.path ? <Drawn key={s.path} path={s.path} words={words} title={name ? `${name}, ${title}` : title} plain={plain} /> : plain;
}
function Drawn({ path, words, title, plain }: { path: string; words: string; title: string; plain: ReactNode }) {
  const { box, url, lost } = useShared(path);
  return url === null ? plain : <span ref={box} className="sticker" title={title}>{url && <img src={url} alt={words} decoding="async" onError={lost} />}</span>;
}
/** Chữ thay cho nhãn dán ở những chỗ chỉ hiện chữ */
export function useStickerLabel() {
  const list = useContext(Faces)?.stickers;
  return (key: string | undefined) => stickerLabel(list, key);
}
