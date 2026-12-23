/** Đi tới trang khác. Dùng được ở mọi trang của extension và ở service worker. */
import type { ToPages } from "./messages.ts";
import { ZALO_URL } from "../zalo/protocol.ts";

/** Mở mục Nơi lưu. Trang Cài đặt có thể đang mở sẵn ở mục khác, nên phải báo nó chuyển mục. */
export async function openPlace() {
  if (location.pathname === "/settings.html") return void (location.hash = "place");
  void chrome.runtime.sendMessage<ToPages>({ to: "pages", type: "place" }).catch(() => {});
  await chrome.runtime.openOptionsPage();
}

/** Tới tab Zalo đang mở, kể cả trang đăng nhập; chưa có thì mở tab mới. */
export async function openZalo() {
  const [tab] = await chrome.tabs.query({ url: "https://*.zalo.me/*" });
  if (!tab?.id) return void (await chrome.tabs.create({ url: ZALO_URL }));
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
