/** Đi tới trang khác. Dùng được ở mọi trang của extension và ở service worker. */
import type { ToPages } from "./messages.ts";
import { ZALO_URL } from "../zalo/protocol.ts";

/** Mở một mục của trang Cài đặt. Trang có thể đang mở sẵn ở mục khác, nên phải báo nó chuyển mục. */
export async function openPage(view: Extract<ToPages, { type: "show" }>["view"]) {
  if (location.pathname === "/settings.html") return void (location.hash = view);
  const there = await chrome.runtime.sendMessage<ToPages, true>({ to: "pages", type: "show", view }).catch(() => null);
  if (there || view === "place") await chrome.runtime.openOptionsPage();
  else await chrome.tabs.create({ url: chrome.runtime.getURL(`settings.html#${view}`) });
}
export const openPlace = () => openPage("place");

/** Tới tab Zalo đang mở, kể cả trang đăng nhập; chưa có thì mở tab mới. */
export async function openZalo() {
  const [tab] = await chrome.tabs.query({ url: "https://*.zalo.me/*" });
  if (!tab?.id) return void (await chrome.tabs.create({ url: ZALO_URL }));
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
