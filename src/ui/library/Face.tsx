import { createContext, useContext, useEffect, useState } from "react";
import type { Avatars, ConvType } from "../../core/types.ts";
import type { Store } from "../../storage/store.ts";
import { useNear } from "./parts.tsx";

/** Kho đang mở và danh sách ảnh đại diện trong đó */
export const Faces = createContext<{ store: Store; root: string; avatars: Avatars | null } | null>(null);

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

/** Ảnh đại diện. Kho chưa có thì hiện chữ đầu của tên. */
export function Face({ name, type = "user", id }: { name: string; type?: ConvType; id: string }) {
  const from = useContext(Faces), path = from?.avatars?.[type === "group" ? "groups" : "people"]?.[id]?.path;
  const [box, near] = useNear<HTMLSpanElement>("400px"), [seen, setSeen] = useState<{ path: string; url: string | null } | null>(null);
  const store = from?.store, full = path && from ? from.root + path : null, url = seen && seen.path === full ? seen.url : undefined;
  useEffect(() => {
    if (!near || !store || !full || url !== undefined) return;
    let alive = true;
    void urlOf(store, full).then((u) => { if (alive) setSeen({ path: full, url: u }); });
    return () => { alive = false; };
  }, [near, store, full, url]);
  return <span ref={box} className={`face ${type}`} aria-hidden="true">{url ? <img src={url} alt="" onError={() => setSeen({ path: full!, url: null })} /> : initials(name)}</span>;
}
