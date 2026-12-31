/** Nối bộ đọc trong trang Zalo với extension. Chỉ chuyển lời, không tự gửi gì đi. */
import { agreed, NOT_AGREED } from "../app/consent.ts";
import { STAY_PORT } from "../app/live.ts";
import { isQuiet, readSettings } from "../engine/types.ts";
import { alive, drop } from "./alive.ts";
import { beyond } from "./beyond.ts";
import { HIDDEN, limitOf, PANEL_PORT, type FromZalo, type Reply } from "./protocol.ts";

/** Cửa duy nhất tới bộ đọc. Chưa đồng ý thì không câu hỏi nào qua được, dù từ đâu tới. */
const ask = async (cmd: string, args: unknown): Promise<Reply> => ((await agreed().catch(() => false)) ? pass(cmd, args) : NOT_AGREED);
const pass = (cmd: string, args: unknown) => new Promise<Reply>((resolve) => {
  const id = crypto.randomUUID();
  const done = (reply: Reply) => { clearTimeout(timer); document.removeEventListener("khochat-backup:answer", hear); resolve(reply); };
  const hear = (e: Event) => { const m = JSON.parse((e as CustomEvent<string>).detail) as { id: string; reply: Reply }; if (m.id === id) done(m.reply); };
  const timer = setTimeout(() => done({ ok: false, code: "retry", error: "Trang Zalo không trả lời." }), limitOf(cmd));
  document.addEventListener("khochat-backup:answer", hear);
  document.dispatchEvent(new CustomEvent("khochat-backup:ask", { detail: JSON.stringify({ id, cmd, args }) }));
});

/** Báo Zalo vừa mở: Zalo ẩn phải nhường, và lượt tự động đã lỡ thì chạy bù */
const here = () => void chrome.runtime.sendMessage<FromZalo>({ to: "bg", type: "here" }).catch(() => {});

/** Người dùng cho tự lưu trong lúc dùng Zalo thì giữ một đường nối, để phần nền biết Zalo còn mở. Không cho thì không nối, để service worker được ngủ. */
function stay() {
  let port: chrome.runtime.Port | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  const join = async () => {
    clearTimeout(timer);
    if (!alive()) return; // extension vừa được tải lại, trang này không nối được nữa
    const on = (await agreed().catch(() => false)) && isQuiet(readSettings((await chrome.storage.local.get("settings").catch(() => ({ settings: undefined }))).settings));
    if (!on) { drop(port); port = null; return; }
    if (port) return;
    try { port = chrome.runtime.connect({ name: STAY_PORT }); } catch { return; }
    // Service worker bị Chrome tắt: nối lại thì nó chạy lại
    port.onDisconnect.addListener(() => { void chrome.runtime.lastError; port = null; timer = setTimeout(() => void join(), 5000); });
  };
  chrome.storage.local.onChanged.addListener((c) => { if (c.settings || c.agreed) void join(); });
  void join();
}

// Trang đăng nhập Zalo nhúng ngầm một khung chat.zalo.me. Chỉ nhận tab chính, hoặc khung nằm ngay trong side panel hay trang ngầm của ta.
const parents = [...location.ancestorOrigins], ours = (at: string | undefined) => !!at && chrome.runtime.getURL("").startsWith(`${at}/`);
if (!parents.length) {
  chrome.runtime.onMessage.addListener((m, _sender, reply) => {
    if (m?.to !== "zalo") return;
    ask(m.cmd, m.args).then(reply).catch(() => {}); // extension tải lại trong lúc đợi thì không còn ai nghe
    return true;
  });
  beyond(ask);
  here();
  stay();
} else if (parents.length === 1 && ours(parents[0])) {
  // Khung nằm trong trang của extension không thuộc tab nào nên phải tự nối ra
  const hidden = window.name === HIDDEN, port = chrome.runtime.connect({ name: hidden ? HIDDEN : PANEL_PORT });
  port.onMessage.addListener(async (m) => { const reply = await ask(m.cmd, m.args); try { port.postMessage({ id: m.id, reply }); } catch { /* trang chứa khung đã đóng */ } });
  if (!hidden) { here(); stay(); }
} else if (parents.length === 2 && parents[0] === "https://id.zalo.me" && ours(parents[1])) {
  // Khung của ta đang ở trang đăng nhập
  void chrome.runtime.sendMessage({ to: "offscreen", type: "zalo-out" }).catch(() => {});
}
