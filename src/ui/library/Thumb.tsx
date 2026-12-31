import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Media } from "../../core/types.ts";
import { extOf, groupOf, previewOf, type Preview } from "../../library/kinds.ts";
import { coverOf, press } from "../../library/press.ts";
import { openThumbs, Thumbs } from "../../library/thumbs.ts";
import { isAway } from "../../storage/reach.ts";
import type { Store } from "../../storage/store.ts";
import { MISSING, useNear } from "./parts.tsx";

/** Giữ sẵn đường dẫn của chừng này ảnh nhỏ, để cuộn ngược lại là hiện ngay */
const HELD = 800;
/** Cuộn lướt qua thì đừng đọc: ô phải đứng lại chừng này mili giây. Ô ngoài khung nhìn đợi lâu hơn, để ảnh đang nhìn thấy được làm trước */
const PAUSE = { seen: 60, near: 220 };
/** Bề rộng bản lớn, vừa đúng cỡ ảnh cất sẵn */
const BIG = 400;
const farOf = (el: Element | null) => { if (!el) return Infinity; const r = el.getBoundingClientRect(); return Math.max(0, -r.bottom, r.top - innerHeight); };

const thumbs = new Thumbs((square) => press({ square }), openThumbs, coverOf), urls = new Map<string, string>();
/** Ảnh vừa dùng xuống cuối hàng, để bị bỏ sau cùng */
const recall = (path: string) => { const u = urls.get(path); if (u) { urls.delete(path); urls.set(path, u); } return u; };
function hold(path: string, url: string) {
  urls.set(path, url);
  for (const [k, u] of urls) { if (urls.size <= HELD) break; urls.delete(k); URL.revokeObjectURL(u); }
}

/** Ảnh nhỏ trong một ô. instead: hiện cái này cho tới khi có ảnh, và khi không làm được ảnh; bỏ trống thì nói rõ vì sao không có. */
export function Thumb({ store, path, kind = "image", instead }: { store: Store; path: string; kind?: Preview; instead?: ReactNode }) {
  const [got, set] = useState<{ url?: string; lost?: string }>(() => ({ url: recall(path) }));
  const have = !!got.url, box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (have) return;
    const stop = new AbortController();
    let own: string | undefined;
    const t = setTimeout(() => {
      thumbs.get(store, path, stop.signal, () => farOf(box.current), kind).then((r) => {
        if (!r || r === "bare") { if (!stop.signal.aborted) set({ lost: r ? "Không mở được ảnh này" : MISSING.saved }); return; }
        if (stop.signal.aborted && !r.small) return;
        const url = recall(path) ?? URL.createObjectURL(r.blob);
        if (r.small) { if (!urls.has(path)) hold(path, url); } else own = url;
        if (!stop.signal.aborted) set({ url });
      }, (e: unknown) => { if (!stop.signal.aborted) set({ lost: isAway(e) ? e.message : MISSING.saved }); });
    }, farOf(box.current) ? PAUSE.near : PAUSE.seen);
    return () => { clearTimeout(t); stop.abort(); if (own) URL.revokeObjectURL(own); };
  // Chỉ chạy một lần cho mỗi ô: có ảnh rồi thì không làm lại
  }, [store, path]);
  const [bad, setBad] = useState(false);
  return (
    <span ref={box} className="picture fit">
      {got.url && !bad ? <img src={got.url} alt="" decoding="async" onError={() => setBad(true)} />
        : instead ?? ((got.lost || bad) && <span className="lost">{!bad ? got.lost : path.endsWith(".jxl") ? "Chrome này chưa hiện được ảnh JPEG XL" : "Không mở được ảnh này"}</span>)}
    </span>
  );
}

const Play = () => <svg className="play" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><circle cx="12" cy="12" r="11" /><path d="M9.8 7.8v8.4l6.6-4.2z" /></svg>;
/** Zalo ghi độ dài khi thì bằng giây, khi thì bằng mili giây */
export const seconds = (n: number) => { const s = Math.round(n > 1000 ? n / 1000 : n); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
/** Một khung hình của video, có nút phát ở giữa. Chưa có hình thì chỉ có nút phát. near: chưa tới gần thì chưa đọc file */
export const Film = ({ store, path, duration, near = true }: { store: Store; path: string; duration?: number; near?: boolean }) => <span className="film">{near && <Thumb store={store} path={path} kind="video" instead={<></>} />}<Play /><small>{duration ? seconds(duration) : "Video"}</small></span>;

type FileLike = Pick<Media, "kind" | "status" | "path" | "name">;
const nameOf = (x: FileLike) => x.name ?? x.path ?? "", labelOf = (x: FileLike) => (x.kind === "voice" ? "thoại" : extOf(nameOf(x)) || "tệp");
/** Nhãn màu ghi loại tệp, đứng trước tên. Chỉ hiện khi ô bên cạnh đang là ảnh trang đầu, xem .kind trong ui.css: chưa có ảnh thì biểu tượng ở đó đã ghi loại rồi. */
export const Kind = ({ x }: { x: FileLike }) => <span className="kind" aria-hidden="true" data-of={groupOf(x.kind, nameOf(x))}>{labelOf(x)}</span>;

/** Mặt của một tệp: ảnh trang đầu nếu làm được, còn không thì biểu tượng có màu theo loại. Ô luôn cao như nhau dù có ảnh hay chưa, để danh sách không nhảy. */
export function FileFace({ x, root, store }: { x: FileLike; root: string; store: Store }) {
  const [box, near] = useNear<HTMLSpanElement>("300px"), kind = x.status === "saved" && x.path ? previewOf(x.kind, x.path) : null;
  // Ở cỡ nhỏ chỉ thấy dáng trang giấy, nên rê chuột vào thì hiện bản lớn ở bên cạnh
  const [big, setBig] = useState<{ src: string; left: number; top: number; width: number } | null>(null);
  const zoom = (e: MouseEvent) => {
    const i = e.currentTarget.querySelector("img"), r = e.currentTarget.getBoundingClientRect(), room = innerWidth - r.right - 24;
    if (!i?.naturalWidth || room < 160) return;
    const width = Math.min(BIG, room, ((innerHeight - 24) * i.naturalWidth) / i.naturalHeight), high = (width * i.naturalHeight) / i.naturalWidth;
    setBig({ src: i.src, left: r.right + 12, top: Math.max(12, Math.min(r.top, innerHeight - high - 12)), width });
  };
  const icon = <span className="ext" data-of={groupOf(x.kind, nameOf(x))}>{labelOf(x)}</span>;
  return (
    <span ref={box} aria-hidden="true" className={`page ${!kind ? "none" : kind === "pdf" || kind === "docx" ? "" : "flat"}`} onMouseEnter={zoom} onMouseLeave={() => setBig(null)}>
      {kind && near ? <Thumb store={store} path={root + x.path} kind={kind} instead={icon} /> : icon}
      {big && createPortal(<img className="zoom" src={big.src} alt="" style={{ left: big.left, top: big.top, width: big.width }} />, document.body)}
    </span>
  );
}
