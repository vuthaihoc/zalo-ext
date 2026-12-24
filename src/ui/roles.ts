/** Những bước chung khi đổi vai trò hay chép giữa các nơi lưu từ trang Cài đặt. */
import { send, type Held } from "../app/messages.ts";
import { assign, forget, loadHomes, placeOf, savePlan, type Conn, type Plan } from "../storage/place.ts";

/** Xin quyền vào những nơi này nếu còn thiếu. Phải gọi ngay trong cú bấm. */
export async function reach(places: (Conn | null)[]) {
  for (const c of new Set(places)) {
    const p = c && placeOf(c.spot);
    if (p && (await p.allowed()) !== "granted" && (await p.allow().catch(() => "denied")) !== "granted") throw new Error(`Chưa dùng được ${p.label}. ${p.need} Bấm lại để thử lần nữa.`);
  }
}
/** Bắt đầu, hoặc làm tiếp việc đang dở */
export async function begin(plan: Plan, anyway?: true) {
  const { plan: had } = await loadHomes(), again = JSON.stringify(had) === JSON.stringify(plan);
  if (!again) await savePlan(plan);
  if (await send<boolean | null>({ to: "bg", type: "move", anyway })) return;
  if (!again) await savePlan(had);
  throw new Error("Đang có một lượt khác chạy. Đợi xong rồi bấm lại.");
}
/** Đổi vai trò ngay, khi không phải chép gì trước. Bản sao mới thì tự chép ở nền. */
export async function take(next: { main?: string; copy?: string | null }) {
  await send({ to: "bg", type: "copy-halt" });
  await assign(next);
  await chrome.storage.local.remove("move");
  await send({ to: "bg", type: "roles", main: !!next.main });
  const { held } = await chrome.storage.local.get<{ held?: Held | null }>("held"), { main, copy } = await loadHomes();
  if (next.main && held && main?.spot.kind !== "local") return void send({ to: "bg", type: "start", kind: "today" }).catch(() => {});
  if (copy) await send({ to: "bg", type: "copy" });
}
/** Gỡ một nơi khỏi danh sách trên máy này */
export async function drop(c: Conn, copy: boolean) {
  if (copy) await send({ to: "bg", type: "copy-halt" });
  await forget(c.id);
  if (copy) await send({ to: "bg", type: "roles", main: false }); else await chrome.storage.local.set({ placeAt: Date.now() });
}
