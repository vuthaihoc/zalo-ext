/**
 * Xem tiếp tin cũ ngay trong Zalo. Khi người dùng cuộn tới chỗ Zalo hết tin mà bản backup còn tin cũ hơn thì mời xem tiếp:
 * một khung của extension phủ đúng lên vùng tin nhắn, cuộn xuống hết là về lại Zalo.
 * Chỉ thêm một phần tử vào trang; không sửa gì của Zalo, không ghi gì vào dữ liệu của Zalo.
 */
import { isAgreed } from "../app/consent.ts";
import { alive, drop, say as tell } from "./alive.ts";
import { card, isDark } from "./card.ts";
import { opener } from "./opener.ts";
import { OLD_PORT, type Command, type Commands, type FromFrame, type Reply, type ToFrame } from "./protocol.ts";

type Ask = (cmd: Command, args: unknown) => Promise<Reply>;
type Current = NonNullable<Commands["current"]["value"]>;

const EVERY = 700, NEWER = "khochat-backup:newer";
/** Lăn chuột thêm chừng này khi đã ở trên cùng thì coi là muốn xem tiếp */
const PUSH = 240;
/** Không dùng tới nữa thì bỏ khung đi cho nhẹ trang */
const IDLE = 120_000;

const CSS = `
:host { all: initial; position: absolute; inset: 0; z-index: 5; pointer-events: none; font: 14px/1.4 system-ui, sans-serif; }
.bar { position: absolute; top: 10px; left: 50%; max-width: calc(100% - 24px); display: flex; align-items: center; border-radius: 20px; overflow: hidden; pointer-events: auto;
  background: #0b6e63; color: #fff; box-shadow: 0 2px 10px rgb(0 0 0 / .25); transform: translate(-50%, -60px); visibility: hidden; transition: transform .2s ease-out, visibility 0s .2s; }
.bar.on { transform: translate(-50%, 0); visibility: visible; transition: transform .2s ease-out; }
button { font: inherit; color: inherit; background: none; border: 0; padding: 8px 6px 8px 16px; cursor: pointer; text-align: left; }
button:hover { background: rgb(255 255 255 / .14); }
button:focus-visible { outline: 2px solid #fff; outline-offset: -4px; border-radius: 20px; }
.x { padding: 8px 14px 8px 10px; font-size: 16px; line-height: 1.2; }
.old { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: #fff; pointer-events: auto; transform: translateY(-100%); visibility: hidden; transition: transform .22s ease-out, visibility 0s .22s; }
iframe.dark { background: #151b1a; }
.old.on { transform: none; visibility: visible; transition: transform .22s ease-out; }
.card { position: absolute; top: 8px; border: 0; border-radius: 12px; background: #fff; pointer-events: auto; box-shadow: 0 4px 24px rgb(0 0 0 / .28); }
@media (prefers-reduced-motion: reduce) { .bar, .old { transition: none !important; } }
`;

const number = (n: number) => n.toLocaleString("vi-VN");
const vn = (day: string) => day.split("-").reverse().join("/");

export function beyond(ask: Ask) {
  let host: HTMLElement | null = null, bar: HTMLElement, say: HTMLButtonElement, frame: HTMLIFrameElement | null = null, root: ShadowRoot;
  let port: chrome.runtime.Port | null = null, nonce = "";
  /** Khung chứa tin của cuộc đang mở. Đổi cuộc là Zalo dựng khung khác. */
  let inner: Element | null = null, scroller: HTMLElement | null = null;
  let height = 0, still = 0, on = true;
  let now: Current | null = null, asked = "", n = 0, pending: ToFrame | null = null;
  let found: { count: number; from: string; locked: boolean } | null = null;
  let open = false, shownAt = 0, pushed = 0, lastPush = 0, usedAt = 0;
  const dismissed = new Set<string>();
  /** Đang mở cả bản backup theo ý người dùng: không tự đóng khi Zalo cuộn */
  let whole = false;
  const quick = card(ask, readAll);
  const button = opener(() => { if (whole) { if (open) hide(true); } else void readNow(); });
  const state = () => (!whole ? "" : open ? "open" : "busy");
  async function readNow() {
    const r = await ask("current", {}), c = r.ok ? (r.value as Current | null) : null;
    if (c) readAll(c.accountId, c.key); else void quick.show(); // bảng nhỏ nói rõ vì sao chưa đọc được
  }
  function readAll(accountId: string, key: string) {
    hide(false);
    whole = true;
    found = null;
    now = { accountId, key, oldest: null };
    usedAt = Date.now();
    offer();
    load();
    post({ t: "look", n: ++n, accountId, key, before: null, whole: true });
  }

  /** Phần tử của ta nằm trong vùng tin nhắn nên tự co giãn, tự mất theo nó. */
  function mount(view: Element) {
    if (host?.parentElement === view) return;
    unmount();
    host = document.createElement("div");
    host.id = "khochat-old";
    root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style"), close = document.createElement("button");
    style.textContent = CSS;
    bar = document.createElement("div");
    bar.className = "bar";
    bar.setAttribute("role", "status");
    say = document.createElement("button");
    say.onclick = () => show(true);
    close.className = "x";
    close.textContent = "×";
    close.title = "Ẩn ở cuộc này";
    close.setAttribute("aria-label", "Ẩn lời mời xem tin cũ ở cuộc này");
    close.onclick = () => { if (now) dismissed.add(now.key); offer(); };
    bar.append(say, close);
    root.append(style, bar);
    view.append(host);
  }
  function dropFrame() { frame?.remove(); frame = null; drop(port); port = null; asked = ""; found = null; open = whole = false; }
  function unmount() { quick.hide(false); dropFrame(); host?.remove(); host = null; }

  const post = (m: ToFrame) => { if (port) tell(port, m); else pending = m; };
  function load() {
    if (frame || !alive()) return;
    nonce = crypto.randomUUID();
    frame = document.createElement("iframe");
    frame.className = "old";
    frame.setAttribute("aria-label", "Tin cũ từ bản backup"); // không dùng title, vì Chrome hiện nó thành chú thích khi rê chuột
    frame.src = `${chrome.runtime.getURL("old.html")}#${nonce}`;
    root.append(frame);
  }
  const connect = (p: chrome.runtime.Port) => {
    if (p.name !== `${OLD_PORT}:${nonce}` || !frame) return;
    port = p;
    p.onDisconnect.addListener(() => { if (port === p) dropFrame(); offer(); });
    p.onMessage.addListener((m: FromFrame) => {
      if (m.t === "ready" && pending) { tell(p, pending); pending = null; }
      if (m.t === "found" && m.n === n) { 
        found = m.count ? m : null;
        const wanted = whole;
        if (!found) { whole = false; hide(false); if (wanted) void quick.show(); } // chưa lưu gì: bảng nhỏ có nút backup ngay
        else if (whole) show(true);
        offer();
      }
      if (m.t === "back") hide(true);
      if (m.t === "remove") dropFrame();
    });
  };

  /** Đang ở trên cùng. Cuộc chỉ có vài tin thì gần như không cuộn được, lúc nào cũng tính là ở trên cùng. */
  const top = () => !!scroller && (scroller.scrollTop <= 4 || scroller.scrollHeight - scroller.clientHeight < 80);
  /** Hiện hay ẩn lời mời */
  function offer() {
    button.set(state());
    if (!host) return;
    const yes = on && !open && !whole && !!found && !!now && top() && still >= 2 && !dismissed.has(now.key);
    if (yes) say.textContent = found!.locked ? `Bản backup có ${number(found!.count)} tin cũ hơn. Bấm để cho phép đọc` : `Còn ${number(found!.count)} tin cũ hơn trong bản backup, từ ${vn(found!.from)}. Xem tiếp`;
    if (yes && !bar.classList.contains("on")) { shownAt = performance.now(); pushed = 0; }
    bar.classList.toggle("on", yes);
  }
  function show(focus: boolean) {
    if (!frame || !found || open) return;
    open = true;
    const d = isDark(host!.parentElement!);
    frame.className = `old on ${d ? "dark" : ""}`;
    post({ t: "shown", focus, dark: d });
    if (focus) frame.focus();
    offer();
  }
  function hide(focus: boolean) {
    if (!open) return;
    open = false;
    if (whole) { whole = false; found = null; asked = ""; n++; still = Math.min(still, 1); } // về lại chế độ mời xem tin cũ hơn
    frame?.classList.remove("on");
    post({ t: "hidden" });
    usedAt = Date.now();
    if (focus && document.activeElement === host) frame?.blur();
    offer();
  }

  async function look() {
    const r = await ask("current", {});
    const c = r.ok ? (r.value as Current | null) : null, id = c ? `${c.accountId}/${c.key}/${c.oldest?.id ?? ""}` : "";
    if (open || whole) return; // đang đọc thì không đổi nội dung dưới tay người dùng
    if (!host || !c || id === asked) { if (c) now = c; return offer(); }
    now = c;
    asked = id;
    found = null;
    usedAt = Date.now();
    offer();
    load();
    post({ t: "look", n: ++n, accountId: c.accountId, key: c.key, before: c.oldest });
  }

  function tick() {
    if (!alive()) return stop(); // extension vừa được tải lại, bản này hết tác dụng
    if (document.hidden) return;
    const view = document.getElementById("messageView"), next = document.getElementById("messageViewScroll");
    if (!on || !view || !next || !view.contains(next)) { inner = null; quick.remove(); button.remove(); return unmount(); }
    // Đứng cạnh khung cuộn chứ không trùm cả vùng, để không che thanh tin ghim ở trên
    const beside = document.getElementById("messageViewContainer")?.parentElement;
    mount(beside && view.contains(beside) && getComputedStyle(beside).position !== "static" ? beside : view);
    quick.mount(root);
    if (next !== inner) {
      inner = next;
      whole = false;
      quick.hide(false);
      now = found = null;
      asked = "";
      n++; // câu trả lời cho cuộc trước không còn dùng được
      still = 0;
      hide(false);
      scroller = null;
      for (let e = next.parentElement; e && e !== view.parentElement && !scroller; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) scroller = e;
    }
    button.mount(state());
    if (!scroller) return;
    if (!top()) { still = 0; if (open && !whole) hide(false); else offer(); } // Zalo tự cuộn đi, ví dụ vừa gửi tin
    else if (scroller.scrollHeight !== height || view.querySelector(".chat-list-delayed-loading-spinner")) { still = 0; offer(); } // Zalo còn đang tải thêm
    else if (++still === 2) { if (!open && !whole) void look(); } else if (still > 2 && still % 8 === 0 && !open && !whole) void look();
    height = scroller.scrollHeight;
    if (frame && !open && !top() && Date.now() - usedAt > IDLE) dropFrame();
  }

  const scrolled = (e: Event) => { if (e.target === scroller) { if (!top()) still = 0; offer(); } };
  const wheel = (e: WheelEvent) => {
    if (open || !bar?.classList.contains("on") || found?.locked || e.deltaY >= 0 || !(e.target instanceof Node) || !inner?.parentElement?.contains(e.target)) return;
    const t = performance.now();
    if (t - shownAt < 500) return; // đà cuộn còn sót lại, chưa phải ý muốn xem tiếp
    if (t - lastPush > 500) pushed = 0;
    lastPush = t;
    if ((pushed -= e.deltaY * (e.deltaMode ? 30 : 1)) >= PUSH) show(false);
  };

  const read = async () => {
    const o = await chrome.storage.local.get(["settings", "placeName", "agreed"]);
    on = isAgreed(o.agreed) && !!o.placeName && ((o.settings as { inZalo?: boolean } | undefined)?.inZalo ?? true);
  };
  const changed = (c: Record<string, chrome.storage.StorageChange>) => {
    if (c.settings || c.placeName || c.agreed) void read();
    if (c.lastRun || c.placeName || c.placeAt) asked = ""; // kho vừa có thêm tin, hoặc là kho khác
  };

  // Nạp thêm lần nữa vào cùng một trang thì chỉ giữ bản mới nhất. Bản cũ có thể thuộc về extension trước khi tải lại nên chỉ gọi nhau được qua trang.
  document.dispatchEvent(new Event(NEWER));
  document.addEventListener(NEWER, stop);
  chrome.runtime.onConnect.addListener(connect);
  chrome.storage.local.onChanged.addListener(changed);
  document.addEventListener("scroll", scrolled, { capture: true, passive: true });
  document.addEventListener("wheel", wheel, { capture: true, passive: true });
  for (const id of ["khochat-old", "khochat-opener"]) document.getElementById(id)?.remove(); // của bản cũ để lại
  const timer = setInterval(tick, EVERY);
  function stop() {
    clearInterval(timer);
    document.removeEventListener(NEWER, stop);
    document.removeEventListener("scroll", scrolled, { capture: true });
    document.removeEventListener("wheel", wheel, { capture: true });
    try { chrome.runtime.onConnect.removeListener(connect); chrome.storage.local.onChanged.removeListener(changed); } catch { /* extension đã tải lại */ }
    unmount();
    button.remove();
    quick.stop();
  }
  on = false;
  void read();
}
