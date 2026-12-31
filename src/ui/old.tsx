/** Khung nằm trong trang Zalo: xem tiếp tin cũ từ bản backup. Chỉ đọc. Hỏi đáp với trang Zalo qua một đường riêng, trang Zalo không nghe được. */
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { send, type ToPages } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import { openCache } from "../library/cache.ts";
import type { Saved } from "../library/library.ts";
import { countCached, keysOf, openOlder, type Older } from "../library/shelf.ts";
import { loadPlace, type Place } from "../storage/place.ts";
import type { Store } from "../storage/store.ts";
import { OLD_PORT, type FromFrame, type ToFrame } from "../zalo/protocol.ts";
import { askText, Need } from "./Allow.tsx";
import { allowElsewhere, Card } from "./Card.tsx";
import { number, useStored } from "./hooks.ts";
import { Faces } from "./library/Face.tsx";
import { vn } from "./library/parts.tsx";
import { Tubes } from "./library/Thumb.tsx";
import { Timeline } from "./library/Timeline.tsx";
import { Viewer, type Photo } from "./library/Viewer.tsx";

type Look = Extract<ToFrame, { t: "look" }>;
type View = { look: Look } & ({ older: Older; store: Store } | { locked: Place });

let port: chrome.runtime.Port;
const tell = (m: FromFrame) => { try { port.postMessage(m); } catch { /* trang Zalo đã đóng */ } };

async function find(look: Look): Promise<{ view: View | null; count: number; from: string }> {
  const none = { view: null, count: 0, from: "" };
  const place = await loadPlace();
  if (!place) return none;
  if ((await place.allowed()) === "granted") {
    const store = place.whole(), older = await openOlder(store, look.accountId, look.key, look.before);
    return older ? { view: { look, older, store }, count: older.count, from: older.from } : none;
  }
  const cache = await openCache(), names = await cache.find(`${look.accountId}/`);
  // Tên có kèm lúc tạo kho nên cái cuối là của kho mới nhất. Mỗi năm một phần, xem years.ts
  const mine = names.filter((n) => keysOf(look.key).includes(n.split("/")[2]?.split("__")[0] ?? "") && !n.endsWith("#")), base = mine.at(-1)?.split("#")[0];
  const seen = base && countCached((await Promise.all(mine.filter((n) => n.split("#")[0] === base).map((n) => cache.get(n)))) as Saved[], look.before);
  return seen ? { view: { look, locked: place }, ...seen } : none;
}

function App() {
  const [view, setView] = useState<View | null>(null);
  const [turn, setTurn] = useState(0);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const tubes = useStored<boolean>("local", "youtube"), blur = useStored<boolean>("local", "blur"), pushed = useRef({ sum: 0, at: 0 }), latest = useRef(0);

  const look = async (m: Look) => {
    latest.current = m.n;
    const r = await find(m).catch((e) => { console.warn("ZaloKeep Pro: không đọc được bản backup", messageOf(e)); return { view: null, count: 0, from: "" }; });
    if (latest.current !== m.n) return;
    setPhoto(null);
    setView(r.view);
    setTurn((n) => n + 1);
    tell({ t: "found", n: m.n, count: r.count, from: r.from, locked: !!r.view && "locked" in r.view });
  };

  useEffect(() => {
    port.onMessage.addListener((m: ToFrame) => {
      if (m.t === "look") void look(m);
      if (m.t === "shown") document.documentElement.className = m.dark ? "dark" : "light";
      if (m.t === "shown" && m.focus) document.querySelector<HTMLElement>(".flow, .gate button")?.focus({ preventScroll: true });
      // Đóng rồi mở lại thì bắt đầu lại từ chỗ giáp với Zalo
      if (m.t === "hidden") setTimeout(() => { setPhoto(null); setTurn((n) => n + 1); }, 300);
    });
    tell({ t: "ready" });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) tell({ t: "back" }); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  if (!view) return null;
  const { before, accountId, key, whole } = view.look;
  if ("locked" in view) return <Gate look={view.look} place={view.locked} retry={() => look({ ...view.look })} />;
  const { older, store } = view, archive = { store, root: older.root, timezone: older.timezone };
  const past = (e: React.WheelEvent) => {
    if (whole) return; // tự bấm vào xem thì chỉ về khi bấm
    const flow = (e.target as Element).closest(".flow");
    if (e.deltaY <= 0 || !flow?.querySelector(".tail") || flow.scrollTop + flow.clientHeight < flow.scrollHeight - 2) { pushed.current.sum = 0; return; }
    const p = pushed.current;
    if (e.timeStamp - p.at > 500) p.sum = 0;
    p.at = e.timeStamp;
    if ((p.sum += e.deltaY * (e.deltaMode ? 30 : 1)) >= 240) { p.sum = 0; tell({ t: "back" }); }
  };
  const library = () => void chrome.tabs.create({ url: chrome.runtime.getURL(`library.html#${older.shelf.key}`) });
  return (
    <Faces.Provider value={{ store, root: older.root, avatars: older.avatars, stickers: older.stickers }}><Tubes.Provider value={!!tubes}><div className={`library ${blur ? "blur" : ""}`} onWheel={past}>
      <Timeline key={`${accountId}/${key}/${turn}`} archive={archive} conv={older.shelf} place={{ conv: older.shelf.key }} words={[]} view={setPhoto} before={{
        until: before, title: whole ? "Bản backup" : "Tin cũ từ bản backup", note: `Chỉ để xem. ${number(older.count)} tin, từ ${vn(older.from)}`,
        tools: <><button onClick={library} title="Mở Thư viện ở tab mới để tìm kiếm">Tìm</button><button onClick={() => tell({ t: "back" })}>Về Zalo</button></>,
        tail: <button className="tail" onClick={() => tell({ t: "back" })}>{whole ? "Hết bản backup. Về Zalo" : before ? "Từ đây là tin đang có trong Zalo. Cuộn tiếp để về" : "Hết tin trong bản backup. Về Zalo"}</button>,
      }} />
      {photo && <Viewer photo={photo} root={older.root} store={store} tz={older.timezone} close={() => setPhoto(null)} />}
    </div></Tubes.Provider></Faces.Provider>
  );
}

/** Chrome không cho hỏi quyền thư mục trong khung nhúng, nên hỏi ở một tab riêng; cho phép xong thì tab đó đưa về lại đây. */
function Gate({ look, place, retry }: { look: Look; place: Place; retry: () => void }) {
  useEffect(() => {
    const again = () => { if (!document.hidden) void place.allowed().then((s) => { if (s === "granted") retry(); }); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, []);
  const allow = async () => {
    if (await allowElsewhere(place, keysOf(look.key)[0]!)) retry();
  };
  return <div className="gate"><Need place={place} to="đọc" />{place.kind === "local" && <p className="hint">Chrome sẽ hỏi ở một tab mới. Chọn "Cho phép mỗi lần truy cập" thì lần sau không phải hỏi lại.</p>}<div className="row"><button className="main" onClick={() => void allow()}>{askText(place)}</button><button onClick={() => tell({ t: "back" })}>Về Zalo</button></div></div>;
}

addEventListener("pagehide", () => void send({ to: "bg", type: "closing" }).catch(() => {}));
chrome.runtime.onMessage.addListener((m: ToPages) => { if (m?.to === "pages" && m.type === "close") tell({ t: "remove" }); });
void chrome.tabs.getCurrent().then((tab) => {
  if (!tab?.id) return; // mở thẳng trang này thì không có gì để xem
  port = chrome.tabs.connect(tab.id, { name: `${OLD_PORT}:${location.hash.slice(1)}`, frameId: 0 });
  createRoot(document.getElementById("root")!).render(location.search === "?card" ? <Card port={port} tell={tell} /> : <App />);
});
