import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";

export interface MenuItem { label: string; note?: string; act: () => void; disabled?: boolean; apart?: boolean }

export const DotsIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
);

/** Menu của một dòng. Nằm ở lớp trên cùng (popover) vì mỗi dòng danh sách tự cắt phần tràn ra ngoài. */
export function RowMenu({ at, name, items, close }: { at: HTMLElement; name: string; items: MenuItem[]; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!, b = at.getBoundingClientRect();
    el.showPopover();
    el.style.right = `${document.documentElement.clientWidth - b.right}px`;
    el.style.top = `${b.bottom + el.offsetHeight + 6 > innerHeight ? Math.max(4, b.top - el.offsetHeight - 2) : b.bottom + 2}px`;
    el.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [at]);
  useEffect(() => {
    const hide = () => box.current?.hidePopover();
    addEventListener("scroll", hide, true);
    addEventListener("resize", hide);
    return () => { removeEventListener("scroll", hide, true); removeEventListener("resize", hide); };
  }, []);
  const keys = (e: KeyboardEvent) => {
    const list = [...box.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")], i = list.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (e.key === "Tab") box.current!.hidePopover();
    if (to === undefined) return;
    e.preventDefault();
    list[to]?.focus();
  };
  return (
    <div ref={box} popover="auto" role="menu" aria-label={name} className="menu" onKeyDown={keys} onToggle={(e) => { if (e.newState === "closed") close(); }}>
      {items.map((x) => (
        <button key={x.label} role="menuitem" tabIndex={-1} className={x.apart ? "apart" : ""} disabled={x.disabled} onClick={() => { box.current!.hidePopover(); x.act(); }}>
          {x.label}{x.note && <small>{x.note}</small>}
        </button>
      ))}
    </div>
  );
}
