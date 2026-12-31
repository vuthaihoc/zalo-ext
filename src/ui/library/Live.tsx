import { useEffect, useState } from "react";
import { openPlace, openZalo } from "../../app/go.ts";
import { isLive, LIVE_PORT, type LiveState } from "../../app/live.ts";
import { useStored } from "../hooks.ts";

/** Nối vào service worker để nó theo dõi Zalo. Còn nối là còn theo dõi; đóng Thư viện thì tự ngắt. */
export function useLive(): LiveState {
  const [state, set] = useState<LiveState>({ at: "starting" });
  useEffect(() => {
    let port: chrome.runtime.Port | undefined, timer: ReturnType<typeof setTimeout> | undefined, gone = false;
    const join = () => {
      if (gone) return;
      try { port = chrome.runtime.connect({ name: LIVE_PORT }); } catch { return; } // extension vừa được tải lại, trang này không nối được nữa
      port.onMessage.addListener(set);
      // Service worker bị Chrome tắt: nối lại thì nó chạy lại
      port.onDisconnect.addListener(() => { void chrome.runtime.lastError; set({ at: "starting" }); timer = setTimeout(join, 1000); });
    };
    join();
    return () => { gone = true; clearTimeout(timer); port?.disconnect(); };
  }, []);
  return state;
}

type Tone = "ok" | "busy" | "bad" | "off";
interface Line { text: string; tone: Tone; /** Giải thích dài hơn, hiện khi rê chuột */ more?: string; act?: [string, () => void] }
const clock = (ts: number) => new Date(ts).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
const STORE = new Set(["no-folder", "permission", "missing", "full", "key", "blocked", "network"]);

/** Một câu ngắn cho mỗi tình trạng. account: tài khoản đang xem trong Thư viện */
export function liveLine(s: LiveState, account: string): Line {
  const zalo: [string, () => void] = ["Mở Zalo", () => void openZalo()], place: [string, () => void] = ["Xem nơi lưu", () => void openPlace()];
  if (s.at === "off" && s.quiet) return { text: "Chỉ tự lưu vài phút một lần", tone: "off", more: "Thư viện không theo dõi nữa, nhưng tin mới vẫn được lưu trong lúc Zalo đang mở. Tắt hẳn ở Cài đặt, mục Tự động backup." };
  if (s.at === "off") return { text: "Không theo dõi Zalo", tone: "off", more: "Bật lên thì tin mới tự được lưu và hiện ở đây khi Thư viện đang mở." };
  if (s.at === "starting") return { text: "Đang nối với Zalo…", tone: "busy" };
  if (s.at === "waiting") return { text: "Đợi lượt đang chạy xong", tone: "busy", more: "Đang có lượt backup hoặc chuyển kho. Xong thì theo dõi tiếp." };
  if (s.at === "trouble") {
    if (s.code === "no-zalo") return { text: "Chưa mở Zalo", tone: "bad", more: "Mở Zalo Web thì những tin còn thiếu sẽ tự được lưu.", act: zalo };
    if (s.code === "login") return { text: "Zalo chưa đăng nhập", tone: "bad", more: s.message, act: zalo };
    if (s.code === "silent") return { text: "Zalo không trả lời", tone: "bad", more: s.message, act: zalo };
    if (s.code === "consent") return { text: "Bạn chưa đồng ý cho đọc Zalo", tone: "bad", more: s.message };
    if (s.code === "no-backup") return { text: "Tài khoản này chưa có trong kho", tone: "bad", more: s.message };
    if (s.code === "changed") return { text: "Chưa đọc được Zalo", tone: "bad", more: s.message };
    if (STORE.has(s.code)) return { text: "Chưa ghi được vào nơi lưu", tone: "bad", more: s.message, act: place };
    return { text: "Đang lỗi, sẽ tự thử lại", tone: "bad", more: s.message };
  }
  if (s.account && s.account.id !== account) return { text: `Zalo đang mở tài khoản khác (…${s.account.id.slice(-4)})`, tone: "bad", more: "Tin mới của tài khoản đó vẫn được lưu, nhưng không hiện ở đây vì bạn đang xem tài khoản khác." };
  if (s.at === "saving") return { text: "Đang lưu tin mới…", tone: "busy" };
  return { text: s.savedAt ? `Đang theo dõi, lưu lúc ${clock(s.savedAt)}` : "Đang theo dõi Zalo", tone: "ok", more: "Tin mới tự được lưu và hiện ở đây. Đóng Thư viện thì thôi theo dõi." };
}

/** Công tắc và một dòng trạng thái. */
export function LiveBar({ state, account }: { state: LiveState; account: string }) {
  const stored = useStored<boolean>("local", "live"), { text, tone, more, act } = liveLine(state, account);
  return (
    <div className="live">
      <label title={more}><input type="checkbox" className="switch" checked={isLive(stored)} aria-label="Theo dõi Zalo khi Thư viện đang mở" onChange={(e) => void chrome.storage.local.set({ live: e.target.checked })} /><i className={`dot ${tone}`} aria-hidden="true" /><span>{text}</span></label>
      {act && <button className="link" onClick={act[1]}>{act[0]}</button>}
    </div>
  );
}
