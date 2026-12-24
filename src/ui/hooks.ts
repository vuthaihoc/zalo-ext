import { useCallback, useEffect, useRef, useState } from "react";
import { openPlace } from "../app/go.ts";
import { send, type Copying, type Job, type Rules, type ToPages, type Wording } from "../app/messages.ts";
import { changeRules, type Overrides, type Rule } from "../core/rules.ts";
import { readSettings, type Only, type Reach, type RunKind, type Settings } from "../engine/types.ts";
import { loadCopy, loadPlace, loadSpot, type Main, type Spot } from "../storage/place.ts";

/** Giá trị trong chrome.storage, tự cập nhật khi nơi khác ghi. undefined khi chưa đọc xong. */
export function useStored<T>(area: "local" | "session", key: string): T | null | undefined {
  const [value, set] = useState<T | null>();
  useEffect(() => {
    const store = chrome.storage[area];
    void store.get(key).then((o) => set((o[key] as T | undefined) ?? null));
    const hear = (c: Record<string, chrome.storage.StorageChange>) => { if (key in c) set((c[key]!.newValue as T | undefined) ?? null); };
    store.onChanged.addListener(hear);
    return () => store.onChanged.removeListener(hear);
  }, [area, key]);
  return value;
}

export function useSettings(): [Settings | undefined, (s: Settings) => void] {
  const stored = useStored<unknown>("local", "settings");
  return [stored === undefined ? undefined : readSettings(stored), (settings) => void chrome.storage.local.set({ settings })];
}

/** Luật riêng của từng cuộc trong một tài khoản. */
export function useRules(accountId: string | undefined): [Overrides, (base: Rule, keys: string[], change: Partial<Rule>) => void] {
  const stored = useStored<Rules>("local", "rules");
  // Bấm nhanh nhiều cuộc liền nhau: lần sau phải thấy kết quả của lần trước dù bộ nhớ chưa báo lại
  const latest = useRef<Rules>({});
  useEffect(() => { latest.current = stored ?? {}; }, [stored]);
  const own = (accountId && stored?.[accountId]) || NONE;
  return [own, (base, keys, change) => {
    if (!accountId) return;
    latest.current = { ...latest.current, [accountId]: changeRules(latest.current[accountId] ?? {}, base, keys, change) };
    void chrome.storage.local.set({ rules: latest.current });
  }];
}
const NONE: Overrides = {};

export interface Home { place: Main; state: PermissionState }
/** Nơi lưu và quyền hiện có. null khi chưa chọn. */
export function useHome(): [Home | null | undefined, () => Promise<void>] {
  const [home, set] = useState<Home | null>();
  const load = useCallback(async () => {
    const place = await loadPlace();
    set(place ? { place, state: await place.allowed() } : null);
  }, []);
  useEffect(() => {
    void load();
    const hear = () => void load();
    // Chọn ở tab cài đặt thì side panel biết qua khoá này
    chrome.storage.local.onChanged.addListener(hear);
    window.addEventListener("focus", hear);
    return () => { chrome.storage.local.onChanged.removeListener(hear); window.removeEventListener("focus", hear); };
  }, [load]);
  return [home, load];
}

/** Kho chính và bản sao, kèm cách kết nối. Nằm trong IndexedDB nên phải nghe chrome.storage để biết lúc nào đổi. */
export function useSpots(): [{ main: Spot | null; copy: Spot | null } | undefined, () => Promise<void>] {
  const [spots, set] = useState<{ main: Spot | null; copy: Spot | null }>();
  const load = useCallback(async () => { set({ main: await loadSpot(), copy: await loadCopy() }); }, []);
  useEffect(() => {
    void load();
    const hear = (c: Record<string, unknown>) => { if (["placeName", "folderAlways", "copy", "move"].some((k) => k in c)) void load(); };
    chrome.storage.local.onChanged.addListener(hear);
    return () => chrome.storage.local.onChanged.removeListener(hear);
  }, [load]);
  return [spots, load];
}

/** Xin quyền ghi nếu cần rồi bắt đầu backup. Phải gọi ngay trong lúc bấm; ở side panel Chrome thường cấp luôn mà không hỏi. */
export async function startRun(home: { place: Pick<Main, "allow">; state: PermissionState } | null | undefined, reload: () => Promise<void>, kind: RunKind, only?: Only, reach?: Reach) {
  const ok = home && (home.state === "granted" || (await home.place.allow()) === "granted");
  await reload();
  if (!ok) return openPlace();
  await send({ to: "bg", type: "start", kind, only, reach });
}

/** Trang chạy ngầm bị tắt đột ngột thì không còn ai báo kết thúc, nên phải tự hỏi lại. */
function useWatch<T>(key: string) {
  const job = useStored<T>("session", key), running = !!job;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void send({ to: "bg", type: "sync" }).catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [running]);
  return job;
}
/** Lượt đang chạy */
export const useJob = () => useWatch<Job>("job");
/** Đang chép sang bản sao */
export const useCopying = () => useWatch<Copying>("copying");
/** Đang lấy chữ của tin cũ về để tìm */
export const useWording = () => useWatch<Wording>("wording");

/** Báo cho service worker khi trang đóng, để nó kiểm tra quyền ghi lâu dài. Đóng cả trang khi được yêu cầu. */
export function joinPages() {
  addEventListener("pagehide", () => void send({ to: "bg", type: "closing" }).catch(() => {}));
  chrome.runtime.onMessage.addListener((m: ToPages) => { if (m?.to === "pages" && m.type === "close") window.close(); });
}

export const number = (n: number) => n.toLocaleString("vi-VN");
/** "09:00 ngày mai" */
export function when(ts: number) {
  const d = new Date(ts), day = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toDateString(); };
  const time = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const name = d.toDateString() === day(0) ? "hôm nay" : d.toDateString() === day(1) ? "ngày mai" : d.toDateString() === day(-1) ? "hôm qua" : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  return `${time} ${name}`;
}
