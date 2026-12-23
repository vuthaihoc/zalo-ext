/**
 * Nút "Bản backup" ở đầu cuộc trò chuyện của Zalo, bấm thì mở một bảng nhỏ. Bảng là khung của extension, nằm trong shadow root đóng
 * của vùng tin nhắn, nên trang Zalo không đọc được. Nút chỉ là một phần tử thêm vào hàng nút, không sửa nút nào của Zalo.
 */
import type { ZaloConversation } from "../core/types.ts";
import { OLD_PORT, type Command, type Commands, type FromFrame, type Reply, type ToFrame } from "./protocol.ts";

const WIDTH = 320, EDGE = 8, NAME = "Bản backup của cuộc này";
const CSS = `
:host { all: initial; flex: none; margin-right: 4px; }
button { width: 32px; height: 32px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--button-tertiary-neutral-text, #081b3a); cursor: pointer; }
button:hover { background: var(--button-tertiary-neutral-hover, #e5e7eb); }
button[aria-expanded=true] { background: var(--button-tertiary-primary-hover, #e5f1ff); color: var(--button-tertiary-primary-text, #005ae0); }
button:focus-visible { outline: 2px solid var(--border-focused, #005ae0); outline-offset: -2px; }
`;
const ICON = ["M4.5 9.5v9a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-9", "M3.5 4.5h17v5h-17z", "M12 12v4.5m-2-2 2 2 2-2"];

/** Giao diện Zalo đang tối hay sáng, đoán theo màu nền của nó */
export function isDark(at: Element) {
  const c = getComputedStyle(at).getPropertyValue("--layer-background").trim(), m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c)?.[1];
  if (!m) return false;
  const [r, g, b] = (m.length === 3 ? [...m].map((x) => x + x) : m.match(/../g)!).map((x) => parseInt(x, 16)) as [number, number, number];
  return r * 0.3 + g * 0.59 + b * 0.11 < 128;
}

/** read: mở cả bản backup trong vùng tin nhắn. */
export function card(ask: (cmd: Command, args: unknown) => Promise<Reply>, read: (accountId: string, key: string) => void) {
  let spot: HTMLElement | null = null, button: HTMLButtonElement, root: ShadowRoot | null = null;
  let frame: HTMLIFrameElement | null = null, port: chrome.runtime.Port | null = null, nonce = "", pending: ToFrame | null = null;
  let at: { accountId: string; key: string } | null = null;

  function make() {
    spot = document.createElement("div");
    spot.id = "khochat-card";
    const inside = spot.attachShadow({ mode: "closed" }), style = document.createElement("style"), NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    style.textContent = CSS;
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: "20", height: "20", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
    for (const d of ICON) { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); svg.append(p); }
    button = document.createElement("button");
    button.type = "button";
    button.title = NAME;
    button.setAttribute("aria-label", NAME);
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.onclick = () => (frame ? hide(true) : void show());
    button.append(svg);
    inside.append(style, button);
  }

  /** Zalo có thể dựng lại hàng nút bất cứ lúc nào, nên gọi đều đặn. */
  function mount(r: ShadowRoot) {
    root = r;
    // Cửa sổ rất hẹp thì Zalo bỏ hàng nút, chỉ còn nút thông tin nằm cuối thanh
    const row = document.getElementById("headerBtns"), bar = row ?? document.getElementById("header");
    if (!bar) return remove();
    if (!spot) make();
    if (spot!.parentElement !== bar) bar.insertBefore(spot!, row ? row.firstChild : bar.lastElementChild);
  }
  function remove() { hide(false); spot?.remove(); spot = null; }

  const post = (m: ToFrame) => { if (port) port.postMessage(m); else pending = m; };
  async function show() {
    if (!root) return;
    const mine = frame = document.createElement("iframe"), box = root.host.getBoundingClientRect(), width = Math.min(WIDTH, box.width - 2 * EDGE), dark = isDark(root.host.parentElement!);
    nonce = crypto.randomUUID();
    frame.className = `card ${dark ? "dark" : ""}`;
    frame.setAttribute("aria-label", NAME);
    frame.src = `${chrome.runtime.getURL("old.html")}?card#${nonce}`;
    // Mép phải thẳng với nút. Chưa vẽ xong thì để trong suốt; không để cao 0 hay ẩn hẳn, vì khi đó Chrome ngưng vẽ bên trong
    frame.style.cssText = `width:${width}px;height:160px;opacity:0;right:${Math.max(EDGE, Math.min(box.right - button.getBoundingClientRect().right, box.width - width - EDGE))}px`;
    button.setAttribute("aria-expanded", "true");
    root.append(frame);

    const c = await ask("current", {}), now = c.ok ? (c.value as Commands["current"]["value"]) : null;
    const l = now && (await ask("conversations", { accountId: now.accountId }));
    if (frame !== mine) return; // đã đóng, hoặc đã sang cuộc khác
    at = now;
    const conv = l?.ok ? (l.value as ZaloConversation[]).find((x) => x.key === now!.key) ?? null : null;
    post({ t: "card", accountId: now?.accountId ?? "", conv, dark, problem: conv ? undefined : !c.ok ? c.error : l && !l.ok ? l.error : "Chưa đọc được cuộc trò chuyện này. Hãy đóng bảng rồi thử lại." });
  }
  function hide(focus: boolean) {
    if (!frame) return;
    frame.remove();
    port?.disconnect();
    frame = port = pending = at = null;
    button.setAttribute("aria-expanded", "false");
    if (focus) button.focus({ preventScroll: true });
  }

  const connect = (p: chrome.runtime.Port) => {
    if (!frame || p.name !== `${OLD_PORT}:${nonce}`) return;
    port = p;
    p.onDisconnect.addListener(() => { if (port === p) hide(false); });
    p.onMessage.addListener((m: FromFrame) => {
      if (port !== p || !frame) return;
      if (m.t === "ready" && pending) { p.postMessage(pending); pending = null; }
      if (m.t === "size") {
        const first = frame.style.opacity === "0";
        frame.style.height = `${Math.min(Math.ceil(m.height), root!.host.clientHeight - 2 * EDGE)}px`;
        frame.style.opacity = "1";
        if (first) frame.focus();
      }
      if (m.t === "back") hide(true);
      if (m.t === "remove") hide(false);
      if (m.t === "read" && at) { const { accountId, key } = at; hide(false); read(accountId, key); }
    });
  };
  // Bấm ra ngoài thì đóng. Bấm trong khung thì trang này không nghe thấy
  const press = (e: Event) => { if (frame && e.target !== spot) hide(false); };
  const key = (e: KeyboardEvent) => { if (frame && e.key === "Escape") hide(true); };

  document.getElementById("khochat-card")?.remove(); // của bản cũ để lại
  chrome.runtime.onConnect.addListener(connect);
  document.addEventListener("pointerdown", press, { capture: true, passive: true });
  document.addEventListener("keydown", key, { capture: true });
  return {
    mount, remove, hide,
    stop() {
      remove();
      document.removeEventListener("pointerdown", press, { capture: true });
      document.removeEventListener("keydown", key, { capture: true });
      try { chrome.runtime.onConnect.removeListener(connect); } catch { /* extension đã tải lại */ }
    },
  };
}
