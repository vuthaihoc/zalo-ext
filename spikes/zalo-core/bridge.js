// Nối trang Zalo với extension. Service worker ngủ thì cổng đứt, nên phải nối lại.
let port;
function connect() {
  if (!chrome.runtime?.id) return; // extension vừa được nạp lại; trang này cần tải lại
  port = chrome.runtime.connect({ name: "zalo" });
  port.onMessage.addListener((m) => document.dispatchEvent(new CustomEvent("khochat:req", { detail: JSON.stringify(m) })));
  port.onDisconnect.addListener(() => setTimeout(connect, 500));
}
document.addEventListener("khochat:res", (e) => port?.postMessage(JSON.parse(e.detail)));

// Trang đăng nhập Zalo nhúng ngầm một khung chat.zalo.me. Chỉ nhận tab chính, hoặc khung nằm ngay trong side panel của ta.
const parents = [...location.ancestorOrigins];
if (!parents.length || (parents.length === 1 && chrome.runtime.getURL("").startsWith(parents[0]))) connect();
