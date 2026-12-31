import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { heightOf, itemAt, topOf, windows, type Geo } from "../../library/grid.ts";

export interface Album<T> { title: string; list: T[] }
/** Vẽ sẵn thêm chừng này ở trên và dưới khung nhìn, để cuộn tới là đã có */
const AHEAD = 700;

/**
 * Lưới ảnh chia nhóm. Nhóm nào cũng giữ đúng chiều cao, nhưng chỉ những hàng gần khung nhìn mới có ô thật, nên bao nhiêu ảnh cũng nặng như nhau.
 * view: đổi là người dùng vừa chọn xem thứ khác, khi đó về đầu lưới. cell phải không đổi giữa các lần vẽ, để ô đã vẽ khỏi vẽ lại.
 */
export function Grid<T>({ albums, view, cell }: { albums: Album<T>[]; view: string; cell: (x: T, at: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [geo, setGeo] = useState<Geo | null>(null), [seen, setSeen] = useState<[number, number]>([0, 0]);
  const counts = useMemo(() => albums.map((a) => a.list.length), [albums]);
  const now = useRef({ counts, geo, y: 0 });
  /** Vẽ lại xong thì cuộn tới đây, tính từ mép trên của lưới */
  const keep = useRef<number | null>(null);
  now.current.counts = counts;

  const flow = () => box.current?.closest<HTMLElement>(".results") ?? null;
  /** Khung nhìn đang ở đâu trong lưới */
  const look = useCallback(() => {
    const f = flow(), g = now.current.geo;
    if (!f?.clientHeight || !g) return; // đang ẩn
    const y = f.getBoundingClientRect().top - box.current!.getBoundingClientRect().top, step = g.size + g.gap;
    now.current.y = y;
    const top = Math.floor((y - AHEAD) / step) * step, bottom = Math.ceil((y + f.clientHeight + AHEAD) / step) * step;
    setSeen((s) => (s[0] === top && s[1] === bottom ? s : [top, bottom]));
  }, []);
  /** Số cột và cỡ ô do CSS quyết định, nên hỏi lại trình duyệt chứ không tính ở đây */
  const measure = useCallback(() => {
    const first = box.current?.querySelector<HTMLElement>(".photos"), f = flow();
    if (!first?.clientWidth || !f) return;
    const css = getComputedStyle(first), cols = css.gridTemplateColumns.split(" ").map(parseFloat), album = first.parentElement!;
    const next: Geo = { cols: cols.length, size: cols[0]!, gap: parseFloat(css.columnGap) || 0, head: first.getBoundingClientRect().top - album.getBoundingClientRect().top, between: parseFloat(getComputedStyle(box.current!).rowGap) || 0 };
    const old = now.current.geo;
    if (old && (Object.keys(next) as (keyof Geo)[]).every((k) => Math.abs(old[k] - next[k]) < 0.01)) return;
    now.current.geo = next;
    setGeo(next);
    // Đổi số cột thì ảnh đang xem phải còn ở chỗ cũ. Cỡ có thể đổi hai lần liền trước khi kịp vẽ lại, lúc đó chỗ cần giữ là chỗ tính ở lần trước
    const y = keep.current ?? now.current.y;
    if (old && y > 0) { const { item, past } = itemAt(now.current.counts, old, y); keep.current = topOf(now.current.counts, next, item) + Math.min(past, next.size); }
  }, []);

  useLayoutEffect(() => {
    const f = flow()!, o = new ResizeObserver(() => { measure(); look(); });
    o.observe(f); o.observe(box.current!);
    f.addEventListener("scroll", look, { passive: true });
    return () => { o.disconnect(); f.removeEventListener("scroll", look); };
  }, [look, measure]);
  useLayoutEffect(() => { flow()!.scrollTop = 0; }, [view]);
  // Phần ở trên lưới có thể cao thêm hay thấp đi mà không có lần cuộn nào
  useLayoutEffect(() => {
    measure();
    if (keep.current !== null && geo === now.current.geo) { const f = flow()!, y = f.getBoundingClientRect().top - box.current!.getBoundingClientRect().top; f.scrollTop += keep.current - y; keep.current = null; }
    look();
  });

  const shown = useMemo(() => (geo ? windows(counts, geo, ...seen) : counts.map((): [number, number] => [0, 0])), [counts, geo, seen]);
  const names = new Map<string, number>();
  let start = 0;
  return (
    <div className="albums" ref={box}>
      {albums.map((a, i) => {
        const nth = names.get(a.title) ?? 0, at = start, [from, to] = shown[i]!;
        names.set(a.title, nth + 1); start += a.list.length;
        return (
          <section key={`${a.title}/${nth}`} className="album">
            <h2>{a.title}</h2>
            <div className="photos" style={geo ? { height: heightOf(a.list.length, geo), paddingTop: Math.floor(from / geo.cols) * (geo.size + geo.gap), gridAutoRows: geo.size } : undefined}>
              {a.list.slice(from, to).map((x, n) => cell(x, at + from + n))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Một ô: chỉ vẽ lại khi chính nó đổi */
export const Cell = memo(function Cell<T>({ x, at, draw }: { x: T; at: number; draw: (x: T, at: number) => ReactNode }) { return <>{draw(x, at)}</>; }) as <T>(p: { x: T; at: number; draw: (x: T, at: number) => ReactNode }) => ReactNode;
