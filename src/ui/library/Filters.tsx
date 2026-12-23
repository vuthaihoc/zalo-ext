import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { fold } from "../../core/naming.ts";
import { PRESETS, type Filters, type Person } from "../../library/browse.ts";
import type { Conv } from "../../library/library.ts";
import { number } from "../hooks.ts";
import { vn } from "./parts.tsx";

/** Mũi tên lên xuống để đi giữa các dòng; ở dòng đầu mà bấm lên thì về ô nhập. */
export function walk(e: KeyboardEvent<HTMLElement>, rows: string) {
  // Trong ô ngày thì mũi tên là đổi ngày
  if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || (e.target as HTMLInputElement).type === "date") return;
  const list = [...e.currentTarget.querySelectorAll<HTMLElement>(rows)], i = list.indexOf(document.activeElement as HTMLElement), to = list[i + (e.key === "ArrowDown" ? 1 : -1)];
  const box = i === 0 && e.key === "ArrowUp" ? e.currentTarget.querySelector<HTMLElement>("input[type=search]") : null;
  if (!to && !box) return;
  e.preventDefault();
  (to ?? box)!.focus();
}

/** Nút mở ra một bảng chọn. Đang lọc thì nút ghi rõ đang lọc gì và có dấu × để bỏ. */
function Drop({ name, value, clear, children }: { name: string; value?: string; clear: () => void; children: (close: () => void) => ReactNode }) {
  const at = useRef<HTMLSpanElement>(null), box = useRef<HTMLDivElement>(null), [open, set] = useState(false);
  const show = () => {
    const el = box.current!, b = at.current!.getBoundingClientRect();
    el.showPopover();
    el.style.left = `${Math.max(8, Math.min(b.left, document.documentElement.clientWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${b.bottom + 4}px`;
    el.style.maxHeight = `${Math.max(180, innerHeight - b.bottom - 16)}px`;
  };
  // Đo và đặt chỗ sau khi nội dung đã vẽ; ô nhập trong bảng thì nhận con trỏ luôn
  useEffect(() => { if (open) { show(); box.current!.querySelector<HTMLElement>("input[type=search], button")?.focus(); } }, [open]);
  return (
    <span ref={at} className={`drop ${value ? "set" : ""}`}>
      <button aria-haspopup="dialog" aria-expanded={open} onClick={() => set(true)}>{value ? <><small>{name}</small> <span className="veil">{value}</span></> : <>{name} <i aria-hidden="true">▾</i></>}</button>
      {value && <button className="off" aria-label={`Bỏ lọc ${name.toLowerCase()}`} onClick={clear}>×</button>}
      {open && <div ref={box} popover="auto" className="menu picker" role="dialog" aria-label={name} onToggle={(e) => { if (e.newState === "closed") set(false); }} onKeyDown={(e) => walk(e, "li button")}>{children(() => box.current?.hidePopover())}</div>}
    </span>
  );
}

interface Choice { key: string; name: string; note: string }
function Choose({ list, hint, pick }: { list: Choice[]; hint: string; pick: (key: string) => void }) {
  const [text, set] = useState(""), slow = useDeferredValue(text);
  const found = useMemo(() => { const w = fold(slow).split(/\s+/).filter(Boolean); return list.filter((c) => { const n = fold(c.name); return w.every((x) => n.includes(x)); }); }, [list, slow]);
  return (
    <>
      <input type="search" placeholder={hint} aria-label={hint} value={text} onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) pick(found[0].key); }} />
      <ul>{found.slice(0, 80).map((c) => <li key={c.key}><button onClick={() => pick(c.key)}><span className="veil">{c.name}</span><small>{c.note}</small></button></li>)}</ul>
      {found.length === 0 && <p className="hint">Không có ai hay nhóm nào tên như vậy.</p>}
      {found.length > 80 && <p className="hint">Còn {number(found.length - 80)} mục nữa. Gõ tên để tìm.</p>}
    </>
  );
}

const span = (f: Filters, today: string) => {
  const p = PRESETS.find(([, of]) => { const x = of(today); return x.since === f.since && x.until === f.until; });
  if (p) return p[0];
  if (f.since && f.since === f.until) return vn(f.since);
  return f.since && f.until ? `${vn(f.since)} đến ${vn(f.until)}` : f.since ? `từ ${vn(f.since)}` : f.until ? `tới ${vn(f.until)}` : undefined;
};

export function FilterBar({ f, set, convs, people, today, liked, children }: { /** Kho có tin nào được thích không */ liked: boolean; f: Filters; set: (f: Filters) => void; convs: Conv[]; people: Person[]; today: string; children?: ReactNode }) {
  const listC = useMemo(() => convs.map((c) => ({ key: c.key, name: c.name, note: `${number(c.info.totals.messages)} tin` })), [convs]);
  const listP = useMemo(() => people.map((p) => ({ key: p.uid, name: p.name, note: `${number(p.count)} tin` })), [people]);
  const without = (...k: (keyof Filters)[]) => { const x = { ...f }; for (const n of k) delete x[n]; set(x); };
  const some = Object.values(f).filter((v) => v !== undefined).length;
  return (
    <div className="drops" role="group" aria-label="Bộ lọc">
      <Drop name="Cuộc trò chuyện" value={f.conv && (convs.find((c) => c.key === f.conv)?.name ?? "?")} clear={() => without("conv")}>{(close) => <Choose list={listC} hint="Tên nhóm hoặc người" pick={(conv) => { close(); set({ ...f, conv }); }} />}</Drop>
      <Drop name="Người gửi" value={f.who !== undefined ? people.find((p) => p.uid === f.who)?.name ?? "người đã chọn" : undefined} clear={() => without("who")}>{(close) => <Choose list={listP} hint="Tên người gửi" pick={(who) => { close(); set({ ...f, who }); }} />}</Drop>
      <Drop name="Thời gian" value={span(f, today)} clear={() => without("since", "until")}>{(close) => (
        <>
          <ul>{PRESETS.map(([name, of]) => <li key={name}><button onClick={() => { close(); set({ ...f, ...of(today) }); }}>{name}</button></li>)}</ul>
          <div className="dates">
            <label>Từ ngày <input type="date" max={f.until ?? today} value={f.since ?? ""} onChange={(e) => set({ ...f, since: e.target.value || undefined })} /></label>
            <label>Đến ngày <input type="date" min={f.since} max={today} value={f.until ?? ""} onChange={(e) => set({ ...f, until: e.target.value || undefined })} /></label>
          </div>
        </>
      )}</Drop>
      {(liked || f.liked) && <button className="drop like" aria-pressed={!!f.liked} onClick={() => (f.liked ? without("liked") : set({ ...f, liked: true }))}>Nhiều lượt thích</button>}
      {some > 1 && <button className="link" onClick={() => set({})}>Bỏ hết bộ lọc</button>}
      {children}
    </div>
  );
}
