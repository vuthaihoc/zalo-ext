/** Bảng nhỏ mở từ nút ở đầu cuộc trò chuyện của Zalo: đã lưu gì, backup ngay, xem bản backup. */
import { useEffect, useRef, useState } from "react";
import { openPlace } from "../app/go.ts";
import { send, type Held, type LastRun } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import { convKey } from "../core/naming.ts";
import type { Place } from "../storage/place.ts";
import type { FromFrame, ToFrame } from "../zalo/protocol.ts";
import { askPlace, askText, Need } from "./Allow.tsx";
import { choices } from "./choices.ts";
import { number, startRun, useHome, useJob, useStored } from "./hooks.ts";
import { doing, Outcome } from "./Outcome.tsx";
import { findSaved, type Found } from "./SavedInfo.tsx";

type Shown = Extract<ToFrame, { t: "card" }>;
/** Backup ngay lấy hôm nay và bảy ngày trước, như tự động backup */
const DAYS = 8;
const vn = (day: string) => day.slice(0, 10).split("-").reverse().join("/");

/** Chrome không cho hỏi quyền thư mục trong khung nhúng. Khi đó mở một tab để hỏi; cho phép xong thì tab đó đưa về lại Zalo. */
export async function allowElsewhere(place: Place, key: string): Promise<boolean> {
  const ok = await askPlace(place).catch(() => null);
  if (ok === null) await chrome.tabs.create({ url: chrome.runtime.getURL(`library.html?back=${(await chrome.tabs.getCurrent())?.id}#${key}`) });
  return ok === "granted";
}

export function Card({ port, tell }: { port: chrome.runtime.Port; tell: (m: FromFrame) => void }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [home, reload] = useHome();
  const job = useJob(), last = useStored<LastRun>("local", "lastRun"), held = useStored<Held>("local", "held");
  const [found, setFound] = useState<Found | null | { problem: string }>();
  const [asked, setAsked] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const conv = shown?.conv ?? null, key = conv && convKey(conv.type, conv.id), granted = home?.state === "granted";

  useEffect(() => {
    port.onMessage.addListener((m: ToFrame) => { if (m.t === "card") { document.documentElement.className = m.dark ? "dark" : "light"; setShown(m); } });
    tell({ t: "ready" });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") tell({ t: "back" }); };
    // Vừa cho phép ở tab khác rồi quay về
    const again = () => { if (!document.hidden) void reload(); };
    addEventListener("keydown", esc);
    document.addEventListener("visibilitychange", again);
    const size = new ResizeObserver(() => { if (box.current?.offsetHeight) tell({ t: "size", height: box.current.offsetHeight }); });
    size.observe(box.current!);
    return () => { removeEventListener("keydown", esc); document.removeEventListener("visibilitychange", again); size.disconnect(); };
  }, []);

  const stamp = last?.finishedAt;
  useEffect(() => {
    if (!granted || !key || !shown) return;
    let alive = true;
    findSaved(home.place, shown.accountId, key).then((f) => { if (alive) setFound(f); }, (e) => { if (alive) setFound({ problem: messageOf(e) }); });
    return () => { alive = false; };
  }, [home?.place.id, granted, key, stamp]);

  const start = (kind: "one" | "all") => { setAsked(Date.now()); void startRun(home, reload, kind, { key: key!, days: kind === "one" ? DAYS : 1 }, kind === "all" ? { since: null, scope: "all" } : undefined); };

  const body = () => {
    if (home === null) return <><p>Chưa chọn nơi lưu.</p><button className="main" onClick={() => void openPlace()}>Chọn nơi lưu</button></>;
    if (!shown || !home) return <p className="hint">Đang đọc…</p>;
    if (!conv || !key) return <p className="bad" role="alert">{shown.problem}</p>;
    if (!granted) return (
      <>
        <Need place={home.place} to="đọc và ghi" />
        {!(__DRIVE__ && home.place.kind === "drive") && <p className="hint">Chrome sẽ hỏi ở một tab mới. Chọn "Cho phép mỗi lần truy cập" thì lần sau không phải hỏi lại.</p>}
        <button className="main" onClick={async () => { if (await allowElsewhere(home.place, key)) void reload(); }}>{askText(home.place)}</button>
      </>
    );
    if (found === undefined) return <p className="hint">Đang đọc kho…</p>;
    const problem = found && "problem" in found ? found.problem : null, saved = found && "info" in found ? found : null;
    const can = choices(conv, saved?.info ?? null, job ?? null), t = saved?.info.totals;
    return (
      <>
        {problem && <p className="bad" role="alert">{problem}</p>}
        {!problem && !saved && <p>Chưa lưu gì của cuộc này.</p>}
        {saved && t && (
          <dl className="facts">
            <div><dt>Đã lưu</dt><dd>{[[t.messages, "tin"], [t.images, "ảnh"], [t.files, "video, tệp"]].filter(([n]) => n).map(([n, w]) => `${number(n as number)} ${w}`).join(", ") || "Chưa có tin"}</dd></div>
            {saved.info.oldest && saved.info.newest && <div><dt>Từ ngày</dt><dd>{vn(saved.info.oldest.time)} đến {vn(saved.info.newest.time)}</dd></div>}
            {saved.changed && <div><dt>Cập nhật lúc</dt><dd>{new Date(saved.changed).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" })}</dd></div>}
          </dl>
        )}
        {held && <p className="hint">Có phần đang giữ tạm, chưa ghi vào kho nên chưa tính ở đây.</p>}
        {job && can.own && <p className="problem" role="status">{doing(job)} <button className="link" disabled={job.stopping} onClick={() => send({ to: "bg", type: "stop" })}>Dừng</button></p>}
        {!job && last?.only?.key === key && asked > 0 && Date.parse(last.startedAt) >= asked - 1000 && <Outcome run={last} />}
        {can.note && <p className="hint">{can.note}</p>}
        <div className="row">
          <button className="main" disabled={!can.backup} title="Tin hôm nay và bảy ngày trước" onClick={() => start("one")}>Backup ngay</button>
          <button disabled={!can.read} onClick={() => tell({ t: "read" })}>Xem bản backup</button>
        </div>
        <div className="more">
          {can.all && <button className="link" disabled={!can.backup} onClick={() => start("all")}>{can.all}</button>}
          {can.read && <button className="link" onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL(`library.html#${key}`) })}>Tìm trong Thư viện</button>}
        </div>
      </>
    );
  };

  return (
    <div className="card" ref={box} role="dialog" aria-label="Bản backup">
      <header><h1>Bản backup</h1><button className="icon" aria-label="Đóng" title="Đóng" onClick={() => tell({ t: "back" })}>×</button></header>
      {body()}
    </div>
  );
}
