import { useEffect, useRef, useState } from "react";
import { Thumbs } from "../../library/thumbs.ts";
import { isAway } from "../../storage/reach.ts";
import type { Store } from "../../storage/store.ts";
import { MISSING } from "./parts.tsx";

/** Giữ sẵn đường dẫn của chừng này ảnh nhỏ, để cuộn ngược lại là hiện ngay */
const HELD = 800;
/** Cuộn lướt qua thì đừng đọc: ô phải đứng lại chừng này mili giây. Ô ngoài khung nhìn đợi lâu hơn, để ảnh đang nhìn thấy được làm trước */
const PAUSE = { seen: 60, near: 220 };
const farOf = (el: Element | null) => { if (!el) return Infinity; const r = el.getBoundingClientRect(); return Math.max(0, -r.bottom, r.top - innerHeight); };

let worker: Worker | null = null, seq = 0;
const waiting = new Map<number, (d: ArrayBuffer | null) => void>();
function shrink(b: Blob): Promise<ArrayBuffer | null> {
  if (!worker) {
    worker = new Worker(chrome.runtime.getURL("thumb.js"));
    worker.onmessage = ({ data: [id, d] }: MessageEvent<[number, ArrayBuffer | null]>) => { waiting.get(id)?.(d); waiting.delete(id); };
    worker.onerror = () => { worker = null; for (const done of waiting.values()) done(null); waiting.clear(); };
  }
  return new Promise((ok) => { const id = ++seq; waiting.set(id, ok); worker!.postMessage([id, b]); });
}
const thumbs = new Thumbs(shrink), urls = new Map<string, string>();
/** Ảnh vừa dùng xuống cuối hàng, để bị bỏ sau cùng */
const recall = (path: string) => { const u = urls.get(path); if (u) { urls.delete(path); urls.set(path, u); } return u; };
function hold(path: string, url: string) {
  urls.set(path, url);
  for (const [k, u] of urls) { if (urls.size <= HELD) break; urls.delete(k); URL.revokeObjectURL(u); }
}

/** Ảnh nhỏ trong một ô vuông. */
export function Thumb({ store, path }: { store: Store; path: string }) {
  const [got, set] = useState<{ url?: string; lost?: string }>(() => ({ url: recall(path) }));
  const have = !!got.url, box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (have) return;
    const stop = new AbortController();
    let own: string | undefined;
    const t = setTimeout(() => {
      thumbs.get(store, path, stop.signal, () => farOf(box.current)).then((r) => {
        if (!r) { if (!stop.signal.aborted) set({ lost: MISSING.saved }); return; }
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
        : (got.lost || bad) && <span className="lost">{!bad ? got.lost : path.endsWith(".jxl") ? "Chrome này chưa hiện được ảnh JPEG XL" : "Không mở được ảnh này"}</span>}
    </span>
  );
}
