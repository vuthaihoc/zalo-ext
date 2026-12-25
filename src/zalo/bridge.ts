/** Nối bộ đọc trong trang Zalo với extension. Chỉ chuyển lời, không tự gửi gì đi. */
import { agreed, NOT_AGREED } from "../app/consent.ts";
import { beyond } from "./beyond.ts";
import { limitOf, PANEL_PORT, type FromZalo, type Reply } from "./protocol.ts";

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

/** Báo Zalo vừa mở, để lượt tự động đã lỡ vì Zalo đóng được chạy bù */
const here = () => void chrome.runtime.sendMessage<FromZalo>({ to: "bg", type: "here" }).catch(() => {});

// Trang đăng nhập Zalo nhúng ngầm một khung chat.zalo.me. Chỉ nhận tab chính, hoặc khung nằm ngay trong side panel của ta.
const parents = [...location.ancestorOrigins];
if (!parents.length) {
  chrome.runtime.onMessage.addListener((m, _sender, reply) => {
    if (m?.to !== "zalo") return;
    ask(m.cmd, m.args).then(reply).catch(() => {}); // extension tải lại trong lúc đợi thì không còn ai nghe
    return true;
  });
  beyond(ask);
  here();
} else if (parents.length === 1 && chrome.runtime.getURL("").startsWith(`${parents[0]}/`)) {
  // Khung trong side panel không thuộc tab nào nên phải tự nối ra
  const port = chrome.runtime.connect({ name: PANEL_PORT });
  port.onMessage.addListener(async (m) => { const reply = await ask(m.cmd, m.args); try { port.postMessage({ id: m.id, reply }); } catch { /* panel đã đóng */ } });
  here();
}
