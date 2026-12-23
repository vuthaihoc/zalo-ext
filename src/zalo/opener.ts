/** Nút "Bản backup" cạnh nút Phân loại, ở dòng dưới tên cuộc trò chuyện: bấm là mở cả bản backup trong khung chat, bấm lần nữa là về. */
import { icon } from "./icon.ts";

const CSS = `
:host { all: initial; flex: none; display: flex; align-items: center; font-size: .875rem; line-height: 1.5; }
button { display: flex; align-items: center; gap: 4px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--text-secondary, #5a6981); font: inherit; white-space: nowrap; cursor: pointer; }
button:hover, button[aria-pressed=true] { color: var(--text-information, #005ae0); }
button:focus-visible { outline: 2px solid var(--border-focused, #005ae0); outline-offset: 2px; }
button[aria-busy=true] { opacity: .6; cursor: progress; }
svg { flex: none; }
.small span { display: none; }
i { width: 1px; height: 14px; margin: 0 8px; background: var(--border, #d6dbe1); }
`;
/** Đồng hồ có mũi tên quay ngược */
const ICON = ["M3.6 12a8.4 8.4 0 1 0 2.7-6.2L3.6 8.3", "M3.6 3.9v4.4H8", "M12 7.4V12l3.2 2"];
/** Dòng hẹp hơn chừng này thì chỉ còn icon, để nhường chỗ cho số thành viên và nhãn */
const TIGHT = 300;
export type OpenerState = "" | "busy" | "open";

export function opener(press: () => void) {
  let spot: HTMLElement | null = null, button: HTMLButtonElement, word: HTMLElement;

  function make() {
    spot = document.createElement("div");
    spot.id = "khochat-opener";
    const inside = spot.attachShadow({ mode: "closed" }), style = document.createElement("style");
    style.textContent = CSS;
    button = document.createElement("button");
    button.type = "button";
    button.onclick = press;
    word = document.createElement("span");
    button.append(icon(ICON, 18), word);
    inside.append(style, button, document.createElement("i")); // vạch ngăn với nút Phân loại, như giữa các mục khác của dòng này
  }

  return {
    /** Zalo dựng lại dòng này mỗi khi đổi cuộc, nên gọi đều đặn. */
    mount(state: OpenerState) {
      const label = document.querySelector("#header .threadChat__title :is(.label-ico-header, .subtitle__label)")?.parentElement, row = label?.parentElement;
      if (!label || !row) return this.remove();
      if (!spot) make();
      if (spot!.nextElementSibling !== label) {
        spot!.style.fontFamily = getComputedStyle(row).fontFamily;
        row.insertBefore(spot!, label);
      }
      button.className = row.clientWidth < TIGHT ? "small" : "";
      this.set(state);
    },
    set(state: OpenerState) {
      if (!spot) return;
      const title = state === "open" ? "Đóng bản backup, về Zalo" : "Xem bản backup của cuộc này";
      if (button.title === title && button.ariaBusy === String(state === "busy")) return;
      button.title = button.ariaLabel = title;
      button.ariaPressed = String(state === "open");
      button.ariaBusy = String(state === "busy");
      word.textContent = state === "open" ? "Về Zalo" : state === "busy" ? "Đang mở…" : "Bản backup";
    },
    remove() { spot?.remove(); spot = null; },
  };
}
