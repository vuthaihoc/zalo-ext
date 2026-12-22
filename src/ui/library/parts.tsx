import { useEffect, useRef, useState, type ReactNode } from "react";
import { highlight } from "../../library/query.ts";
import type { Store } from "../../storage/store.ts";

export const vn = (day: string) => day.slice(0, 10).split("-").reverse().join("/");
const formats = new Map<string, Intl.DateTimeFormat>();
/** Giờ của kho, không phải giờ của máy đang xem */
export function when(ts: number, tz: string, full = true) {
  const key = `${tz}${full}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat("vi-VN", { timeZone: tz, hour: "2-digit", minute: "2-digit", ...(full && { day: "2-digit", month: "2-digit", year: "numeric" }) })));
  return f.format(ts);
}
export const longDay = (day: string) => { const s = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", weekday: "long" }).format(Date.parse(day)); return `${s[0]!.toUpperCase()}${s.slice(1)}, ${vn(day)}`; };
export const sizeOf = (n: number | undefined) => (n === undefined ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`);
export const MISSING = { pending: "Chưa tải", expired: "Zalo không còn file này", skipped: "Không lưu theo cài đặt", failed: "Tải lỗi", saved: "Không thấy file trong kho" };

export const Marked = ({ text, words }: { text: string; words: string[] }) => <>{words.length ? highlight(text, words).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text)) : text}</>;

/** Chữ có đường dẫn bấm được. Chỉ nhận http và https. */
export const Linked = ({ text, words = [] }: { text: string; words?: string[] }) => (
  <>{text.split(/(https?:\/\/[^\s<>"]+)/).map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer noopener"><Marked text={p} words={words} /></a> : <Marked key={i} text={p} words={words} />))}</>
);

/** true khi phần tử ở gần khung nhìn. */
export function useNear<T extends Element>(margin = "600px"): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null), [near, set] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => set(e!.isIntersecting),
      // Nằm trong dòng thời gian thì tính theo chính khung cuộn đó; ở chỗ khác thì scrollMargin mới tính cả khung cuộn bên trong trang
      { root: ref.current!.closest(".flow"), rootMargin: margin, scrollMargin: margin } as IntersectionObserverInit);
    o.observe(ref.current!);
    return () => o.disconnect();
  }, [margin]);
  return [ref, near];
}

/** Đường dẫn tạm tới một file trong kho; tự thu hồi để không giữ hết ảnh trong bộ nhớ. */
export function useFile(store: Store, path: string | undefined, on = true) {
  const [url, set] = useState<string | null>();
  useEffect(() => {
    if (!path || !on) return;
    let alive = true, made: string | undefined;
    store.read(path).then((b) => { if (!alive) return; if (b) made = URL.createObjectURL(b); set(made ?? null); }, () => { if (alive) set(null); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); set(undefined); };
  }, [store, path, on]);
  return url;
}

/** Ảnh chỉ đọc khi cuộn tới gần. Chrome quá cũ không hiện được JPEG XL thì nói rõ thay vì để khung trống. */
export function Picture({ store, path, alt, width, height, fit }: { store: Store; path: string | undefined; alt: string; width?: number; height?: number; fit?: boolean }) {
  const [box, near] = useNear<HTMLSpanElement>();
  const url = useFile(store, path, near), [bad, setBad] = useState(false);
  // Giữ sẵn chỗ kể cả khi không biết cỡ ảnh, để ảnh hiện ra không đẩy tin đang đọc đi chỗ khác
  const ratio = { aspectRatio: width && height ? `${width} / ${height}` : "1" };
  return (
    <span ref={box} className={`picture ${fit ? "fit" : ""}`} style={fit ? undefined : ratio}>
      {url && !bad ? <img src={url} alt={alt} decoding="async" onError={() => setBad(true)} />
        : (url === null || bad) && <span className="lost">{!bad ? MISSING.saved : path?.endsWith(".jxl") ? "Chrome này chưa hiện được ảnh JPEG XL" : "Không mở được ảnh này"}</span>}
    </span>
  );
}

/** Tải về máy. Tên lấy từ file gốc nếu có. */
export async function download(store: Store, path: string, name?: string) {
  const b = await store.read(path);
  if (!b) return false;
  const a = document.createElement("a"), url = URL.createObjectURL(b);
  a.href = url;
  a.download = name || path.slice(path.lastIndexOf("/") + 1);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

/** Danh sách dài: hiện thêm mỗi khi cuộn gần tới cuối. */
export function Paged<T>({ list, size, children }: { list: T[]; size: number; children: (part: T[]) => ReactNode }) {
  const [shown, set] = useState({ list, n: size });
  const n = shown.list === list ? shown.n : size;
  const [end, near] = useNear<HTMLDivElement>("800px");
  useEffect(() => { if (near && n < list.length) { const t = setTimeout(() => set({ list, n: n + size }), 30); return () => clearTimeout(t); } }, [near, n, list, size]);
  return <>{children(n < list.length ? list.slice(0, n) : list)}<div ref={end} /></>;
}
