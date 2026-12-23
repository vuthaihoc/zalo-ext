/** Gom những gì cần biết để xét tự động backup đã sẵn sàng chưa. Dùng được ở service worker và ở trang giao diện. */
import { readiness } from "../core/ready.ts";
import { savesNothing } from "../core/rules.ts";
import { readSettings, type Settings } from "../engine/types.ts";
import { loadPlace, type Place } from "../storage/place.ts";
import type { DailyState, LastRun, Roster, Rules } from "./messages.ts";

interface Stored { settings?: unknown; placeName?: string; folderAlways?: boolean | "maybe" | null; zaloOk?: boolean; roster?: Roster; rules?: Rules; daily?: DailyState; lastRun?: LastRun; /** Vừa đăng nhập lại Google */ placeAt?: number }
/** Đổi một trong các khoá này thì phải xét lại */
export const READY_KEYS: (keyof Stored)[] = ["settings", "placeName", "folderAlways", "zaloOk", "roster", "rules", "daily", "lastRun", "placeAt"];
export type Ready = ReturnType<typeof readiness> & { place: Place | null; settings: Settings; daily: DailyState | null };

export async function readReady(): Promise<Ready> {
  const o = await chrome.storage.local.get<Stored>(READY_KEYS);
  const settings = readSettings(o.settings), place = await loadPlace();
  return {
    ...readiness({
      place: place && { kind: place.kind, allowed: (await place.allowed()) === "granted" },
      always: o.folderAlways ?? null,
      // Bản cũ chưa ghi zaloOk; từng đọc được danh sách hay từng backup nghĩa là đã kết nối được
      zalo: o.zaloOk ?? (!!o.roster || (!!o.lastRun && "account" in o.lastRun)),
      nothing: savesNothing(settings.base) && !Object.values(o.rules ?? {}).some((own) => Object.values(own).some((r) => !savesNothing({ ...settings.base, ...r }))),
      on: settings.daily.on, skip: settings.daily.skip, problem: o.daily?.problem,
    }),
    place, settings, daily: o.daily ?? null,
  };
}
