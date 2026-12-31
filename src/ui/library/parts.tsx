import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { firstBelow } from "../../library/grid.ts";
import { highlight } from "../../library/query.ts";
import { readKept } from "../../library/keep.ts";
import { isAway } from "../../storage/reach.ts";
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
const UNITS: [string, number][] = [["GB", 1024 ** 3], ["MB", 1024 ** 2]];
export function sizeOf(n: number | undefined) {
  if (n === undefined) return "";
  // 1.023 MB thì ghi là 1 GB, cho khỏi phải đọc số bốn chữ số
  const [unit, one] = UNITS.find(([, one]) => n >= one * 0.9995) ?? ["KB", 1024];
  return `${unit === "KB" ? Math.max(1, Math.round(n / one)) : (n / one).toLocaleString("vi-VN", { maximumFractionDigits: unit === "GB" ? 2 : 1 })} ${unit}`;
}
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
    // Trang bận thì Chrome gộp nhiều lần báo làm một, cũ trước mới sau; lấy lần đầu là lấy nhầm tình trạng đã qua, rồi kẹt ở đó
    const o = new IntersectionObserver((l) => set(l.at(-1)!.isIntersecting),
      // Nằm trong dòng thời gian thì tính theo chính khung cuộn đó; ở chỗ khác thì scrollMargin mới tính cả khung cuộn bên trong trang
      { root: ref.current!.closest(".flow"), rootMargin: margin, scrollMargin: margin } as IntersectionObserverInit);
    o.observe(ref.current!);
    return () => o.disconnect();
  }, [margin]);
  return [ref, near];
}

/**
 * Danh sách có thêm dòng ở trên do vừa có tin mới thì giữ nguyên dòng đang nhìn. Đang ở đầu danh sách thì để dòng mới hiện ra.
 * data: đổi là danh sách vừa được cập nhật. view: đổi là người dùng vừa chọn xem thứ khác, khi đó không giữ. shown: danh sách đang ẩn thì để lúc hiện lại mới chỉnh.
 */
export function useHold(box: React.RefObject<HTMLElement | null>, rows: string, data: unknown, view: string, shown: boolean) {
  const seen = useRef<{ el: Element; top: number; view: string } | null>(null);
  const mark = () => {
    const b = box.current;
    if (!b) return;
    const top = b.getBoundingClientRect().top, el = b.scrollTop > 0 ? firstBelow(b.querySelectorAll(rows), top) : undefined;
    seen.current = el ? { el, top: el.getBoundingClientRect().top - top, view } : null;
  };
  useLayoutEffect(() => {
    if (!shown) return;
    const b = box.current, s = seen.current;
    if (b && s && s.view === view && s.el.isConnected && b.scrollTop > 0) b.scrollTop += s.el.getBoundingClientRect().top - b.getBoundingClientRect().top - s.top;
    mark();
  }, [data, view, shown]);
  return mark;
}

/** Đường dẫn tạm tới một file trong kho; tự thu hồi để không giữ hết ảnh trong bộ nhớ. lost: vì sao không có. Cả hai trống là đang đọc */
export function useFile(store: Store, path: string | undefined, on = true) {
  const [got, set] = useState<{ url?: string; lost?: string }>({});
  useEffect(() => {
    if (!path || !on) return;
    let alive = true, made: string | undefined;
    readKept(store, path).then((b) => { if (!alive) return; if (b) made = URL.createObjectURL(b); set(made ? { url: made } : { lost: MISSING.saved }); }, (e: unknown) => { if (alive) set({ lost: isAway(e) ? e.message : MISSING.saved }); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); set({}); };
  }, [store, path, on]);
  return got;
}

/** Ảnh chỉ đọc khi cuộn tới gần. Chrome quá cũ không hiện được JPEG XL thì nói rõ thay vì để khung trống. */
export function Picture({ store, path, alt, width, height, fit }: { store: Store; path: string | undefined; alt: string; width?: number; height?: number; fit?: boolean }) {
  const [box, near] = useNear<HTMLSpanElement>();
  const { url, lost } = useFile(store, path, near), [bad, setBad] = useState(false);
  // Giữ sẵn chỗ kể cả khi không biết cỡ ảnh, để ảnh hiện ra không đẩy tin đang đọc đi chỗ khác
  const n = width && height ? width / height : 1, ratio = { aspectRatio: n, "--ratio": n } as CSSProperties;
  return (
    <span ref={box} className={`picture ${fit ? "fit" : ""}`} style={fit ? undefined : ratio}>
      {url && !bad ? <img src={url} alt={alt} decoding="async" onError={() => setBad(true)} />
        : (lost || bad) && <span className="lost">{!bad ? lost : path?.endsWith(".jxl") ? "Chrome này chưa hiện được ảnh JPEG XL" : "Không mở được ảnh này"}</span>}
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

/** Loại Chrome tự xem được. HTML và SVG không có ở đây, vì mở ra là chạy mã trong đó với quyền của extension. */
const VIEWABLE: Record<string, string> = { pdf: "application/pdf", txt: "text/plain;charset=utf-8", md: "text/plain;charset=utf-8", csv: "text/plain;charset=utf-8", json: "text/plain;charset=utf-8", log: "text/plain;charset=utf-8", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", mp4: "video/mp4" };
const typeOf = (path: string) => VIEWABLE[/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ""];
export const viewable = (path: string) => !!typeOf(path);
/** Xem ngay ở tab mới, không phải tải về. */
export async function openFile(store: Store, path: string) {
  const b = await store.read(path);
  if (b) await chrome.tabs.create({ url: URL.createObjectURL(new Blob([b], { type: typeOf(path) })) });
  return !!b;
}

/** Danh sách dài: hiện thêm mỗi khi cuộn gần tới cuối. view: đang xem cái gì; còn giữ nguyên thì danh sách có thêm tin mới cũng không co lại. */
export function Paged<T>({ list, size, view, children }: { list: T[]; size: number; view: string; children: (part: T[]) => ReactNode }) {
  const [shown, set] = useState({ view, n: size });
  const n = shown.view === view ? shown.n : size;
  const [end, near] = useNear<HTMLDivElement>("800px");
  useEffect(() => { if (near && n < list.length) { const t = setTimeout(() => set({ view, n: n + size }), 30); return () => clearTimeout(t); } }, [near, n, list.length, view, size]);
  return <>{children(n < list.length ? list.slice(0, n) : list)}<div ref={end} /></>;
}
