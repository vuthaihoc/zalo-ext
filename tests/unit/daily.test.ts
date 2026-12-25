import { beforeEach, describe, expect, it } from "vitest";
import { closeDay, copyAfterRun, copySince, firstDay, localDay, mayOpen, miss, nextCopy, nextRun, slotName, SOON } from "../../src/core/schedule.ts";
import type { Bytes, ConversationInfo, DayFile, ZaloConversation, ZaloMessage } from "../../src/core/types.ts";
import { backup } from "../../src/engine/backup.ts";
import { flush } from "../../src/engine/flush.ts";
import { DEFAULTS, MediaError, readSettings, type Deps } from "../../src/engine/types.ts";
import { StoreError, type HeldStore } from "../../src/storage/store.ts";

class Memory implements HeldStore {
  files = new Map<string, Blob>();
  writes: string[] = [];
  failOn: RegExp | null = null;
  async read(p: string) { const b = this.files.get(p); return b?.size ? b : null; }
  async write(p: string, d: Bytes | string | Blob) { if (this.failOn?.test(p)) throw new StoreError("permission", "mất quyền"); this.writes.push(p); this.files.set(p, new Blob([d])); }
  async list(dir: string) { return [...new Set([...this.files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1).split("/")[0]!))]; }
  async keys() { return [...this.files.keys()].sort(); }
  async drop(paths: string[]) { for (const p of paths) this.files.delete(p); }
  async json<T>(p: string) { return JSON.parse(await this.files.get(p)!.text()) as T; }
  /** Nội dung kho, bỏ những chỗ chỉ khác nhau vì giờ ghi */
  async content() {
    const text = async (b: Blob) => (await b.text()).replace(/"(updatedAt|createdAt|recalledAt)": "[^"]*"/g, "");
    return Object.fromEntries(await Promise.all([...this.files].filter(([k]) => !/_runs|_logs/.test(k)).sort().map(async ([k, b]) => [k, await text(b)])));
  }
}

const at = (day: number, hhmm: string) => Date.parse(`2026-12-${String(day).padStart(2, "0")}T${hhmm}:00+07:00`);
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)) as Bytes;
const G = "999/conversations/g_1__nhom/2026/2026-12-";
const say = (id: number, ts: number, message: unknown, x: Partial<ZaloMessage> = {}): ZaloMessage => ({ id: String(7000000000000 + id), cliMsgId: String(id), from: "111", fromName: "B", ts, type: "MSG_TEXT", ttl: 0, e2ee: false, message, ...x });
const photo = (id: number, ts: number) => say(id, ts, { oriUrl: `https://ori/${id}`, title: "" }, { type: "MSG_PHOTO" });

let store: Memory, held: Memory, msgs: ZaloMessage[], convs: ZaloConversation[], now: number, fetched: string[], broken: boolean;
const deps = (to: Memory): Deps => ({
  zalo: { account: async () => ({ id: "999", name: "Tôi" }), conversations: async () => convs, messages: async (_k, a, b) => msgs.filter((m) => m.ts >= a && m.ts < b), oldest: async () => null, older: async () => ({ state: "none", mark: null, got: 0, asked: false }) },
  store: to, settings: DEFAULTS, rules: {}, now: () => now, onProgress: () => {}, pause: async () => {}, log: () => {}, signal: new AbortController().signal,
  fetchMedia: async (url) => { fetched.push(url); if (broken) throw new MediaError("failed", "lỗi mạng"); return { bytes: PNG, mime: "image/png" }; },
});
const daily = (to: Memory, closed?: string) => backup(deps(to), "daily", { sinceOf: (today) => firstDay(today, closed) });
const pour = () => flush({ held, store, markdown: true, now: () => now, signal: new AbortController().signal, log: () => {} });

beforeEach(() => {
  store = new Memory(); held = new Memory(); fetched = []; broken = false; now = at(22, "09:00");
  convs = [{ key: "g1", id: "1", type: "group", name: "Nhóm", blocked: false, last: null }];
  msgs = [say(1, at(17, "10:00"), "ngày 17"), say(2, at(18, "10:00"), "ngày 18"), photo(3, at(20, "08:00")), say(4, at(21, "23:59"), "ngày 21"), say(5, at(22, "00:01"), "ngày 22")];
});

describe("Backup hàng ngày", () => {
  it("lần đầu lấy cả tuần, chốt sổ những ngày đã qua", async () => {
    const r = await daily(store);
    expect(r).toMatchObject({ kind: "daily", outcome: "done", since: "2026-12-15", day: "2026-12-22", totals: { conversations: 1, messages: 5, newMessages: 5 } });
    expect((await store.json<DayFile>(`${G}21.json`)).closed).toBe(true);
    expect((await store.json<DayFile>(`${G}22.json`)).closed).toBe(false);
    expect([...store.files.keys()].some((k) => k.endsWith("-daily.json"))).toBe(true);
  });

  it("tắt máy 4 ngày rồi mở lại: đủ file cho cả 4 ngày, quét liền mạch", async () => {
    now = at(18, "09:00"); await daily(store);
    now = at(22, "09:00"); await daily(store, "2026-12-17");
    expect((await store.keys()).filter((k) => /\d\d\.json$/.test(k) && k.startsWith(G))).toEqual([17, 18, 20, 21, 22].map((d) => `${G}${d}.json`));
    for (const d of [17, 18, 20, 21]) expect((await store.json<DayFile>(`${G}${d}.json`)).closed).toBe(true);
    const info = await store.json<ConversationInfo>("999/conversations/g_1__nhom/info.json");
    expect(info).toMatchObject({ coverage: [{ from: "2026-12-11", to: "2026-12-21" }], totals: { messages: 5, images: 1, days: 5 }, oldest: { id: "7000000000001" }, newest: { id: "7000000000005" } });
  });

  it("hôm sau: chốt ngày đã lưu dù Zalo không còn tin, và thử lại ảnh còn thiếu", async () => {
    msgs = [photo(3, at(22, "08:00"))]; broken = true;
    await daily(store);
    expect((await store.json<DayFile>(`${G}22.json`)).messages[0]!.media![0]).toMatchObject({ status: "failed" });
    msgs = []; broken = false; now = at(23, "09:00");
    expect((await daily(store, "2026-12-21")).totals.images).toBe(1);
    expect(await store.json<DayFile>(`${G}22.json`)).toMatchObject({ closed: true, messages: [{ media: [{ status: "saved" }] }] });
    store.writes = [];
    await daily(store, "2026-12-22");
    expect(store.writes.filter((w) => !w.includes("_runs"))).toEqual([]);
  });

  it("một file bị sửa hỏng chỉ làm hỏng cuộc đó", async () => {
    convs.push({ key: "2", id: "2", type: "user", name: "C", blocked: false, last: null });
    await daily(store);
    await store.write(`${G}21.json`, "{hỏng");
    const r = await daily(store);
    expect(r).toMatchObject({ outcome: "done", errors: [{ conversation: "Nhóm" }], totals: { conversations: 1 } });
    expect(await store.files.get(`${G}21.json`)!.text()).toBe("{hỏng");
  });
});

describe("Backup riêng một cuộc", () => {
  const one = (days: number, over: Partial<Deps> = {}) => backup({ ...deps(store), ...over }, "one", { only: { key: "g_1", days } });
  it("chỉ đọc đúng cuộc đó, kể cả khi nó đang tắt", async () => {
    convs.push({ key: "2", id: "2", type: "user", name: "C", blocked: false, last: null });
    const r = await one(1, { rules: { g_1: { on: false } } });
    expect(r).toMatchObject({ kind: "one", only: { key: "g_1" }, outcome: "done", totals: { conversations: 1, messages: 1 }, skipped: { off: 0 } });
    expect(await store.list("999/conversations")).toEqual(["g_1__nhom"]);
  });
  it("30 ngày: lấy hết tin, nhưng chỉ nhận là quét đủ một tuần", async () => {
    msgs.unshift(say(0, at(1, "10:00"), "ngày 1"));
    const r = await one(30);
    expect(r).toMatchObject({ since: "2026-11-23", totals: { messages: 6, images: 1 } });
    expect((await store.json<ConversationInfo>("999/conversations/g_1__nhom/info.json")).coverage).toEqual([{ from: "2026-12-15", to: "2026-12-21" }]);
  });
  it("cuộc không còn trong Zalo thì báo lỗi", async () => {
    expect(await backup(deps(store), "one", { only: { key: "g_404", days: 1 } })).toMatchObject({ outcome: "failed", error: { message: "Zalo không còn cuộc trò chuyện này." } });
  });
});

describe("Giữ tạm rồi ghi xuống", () => {
  it("kết quả y như ghi thẳng, và phần giữ tạm được dọn sạch", async () => {
    await daily(held, "2026-12-16");
    expect(await pour()).toEqual({ done: 1, kept: 0 });
    const direct = new Memory(); await daily(direct, "2026-12-16");
    expect(await store.content()).toEqual(await direct.content());
    expect([...store.files.keys()].some((k) => k.includes("_runs/"))).toBe(true);
    expect(held.files.size).toBe(0);
  });

  it("gộp vào kho đã có: giữ thư mục cũ, không nhân đôi ảnh, không mất tin", async () => {
    msgs = [photo(3, at(21, "08:00")), say(4, at(21, "09:00"), "sẽ bị thu hồi")];
    await daily(store);
    const images = () => [...store.files.keys()].filter((k) => k.includes("/images/")).length;
    convs[0]!.name = "Tên mới";
    msgs[1] = say(4, at(21, "09:00"), "", { type: "MSG_UNDO" }); msgs.push(photo(6, at(22, "08:00")));
    await daily(held);
    await pour();
    expect(images()).toBe(2);
    expect(await store.list("999/conversations")).toEqual(["g_1__nhom"]);
    expect((await store.json<DayFile>(`${G}21.json`)).messages[1]).toMatchObject({ text: "sẽ bị thu hồi", recalled: true });
    expect(await store.json<ConversationInfo>("999/conversations/g_1__nhom/info.json")).toMatchObject({ name: "Tên mới", nameHistory: [{ name: "Nhóm" }], totals: { images: 2 } });
  });

  it("mất quyền giữa lúc ghi: không mất gì, chạy lại thì đủ", async () => {
    await daily(held, "2026-12-16");
    const before = held.files.size;
    store.failOn = /2026-12-21\.json$/;
    await expect(pour()).rejects.toMatchObject({ code: "permission" });
    expect(held.files.size).toBe(before);
    store.failOn = null;
    await pour();
    const direct = new Memory(); await daily(direct, "2026-12-16");
    expect(await store.content()).toEqual(await direct.content());
  });

  it("ảnh giữ tạm được trước khi tin bị thu hồi vẫn vào kho", async () => {
    msgs = [photo(3, at(21, "08:00"))]; broken = true;
    await daily(store); // kho có tin nhưng chưa có ảnh
    broken = false; await daily(held);
    msgs = [say(3, at(21, "08:00"), "", { type: "MSG_UNDO" })]; await daily(held);
    await pour();
    expect((await store.json<DayFile>(`${G}21.json`)).messages[0]).toMatchObject({ recalled: true, media: [{ status: "saved" }] });
  });

  it("lượt thích và folders.json giữ tạm cũng về tới kho, và không đánh dấu là đã ghi đủ cho tin cũ", async () => {
    await daily(store);
    const like = (id: number, sent: number, at: number) => ({ id: String(7000000000000 + id), cliMsgId: String(sent), at, reactions: [{ uid: "5", name: "Năm", icon: "/-heart", count: 1 }] });
    const table = [like(1, at(17, "10:00"), 10), like(5, at(22, "00:01"), 20)];
    const zalo = { ...deps(store).zalo, messages: async (_k: string, a: number, b: number) => msgs.filter((m) => m.ts >= a && m.ts < b).map((m) => ({ ...m, reactions: table.find((x) => x.id === m.id)?.reactions })),
      reacted: async () => ({ g1: 20 }), reactions: async (_k: string, after: number) => ({ list: table.filter((x) => x.at > after), upTo: 20, more: false }), folders: async () => ({ other: ["g1"], pinned: null, labels: [] }) };
    const run = (to: Memory) => backup({ ...deps(to), zalo }, "today", { sinceOf: (today) => today });
    await run(held);
    expect(await pour()).toEqual({ done: 1, kept: 0 });
    const likes = async (d: number) => (await store.json<DayFile>(`${G}${d}.json`)).messages.at(-1)!.reactions;
    expect(await likes(22)).toEqual([{ icon: "/-heart", by: { 5: 1 } }]);
    expect(await store.json("999/folders.json")).toMatchObject({ other: ["g_1"], pinned: null });
    expect(await store.json("999/conversations/g_1__nhom/info.json")).not.toHaveProperty("reactedAt");
    expect(await likes(17)).toBeUndefined();
    await run(store);
    expect(await likes(17)).toEqual([{ icon: "/-heart", by: { 5: 1 } }]);
  });
});

describe("Lịch chạy", () => {
  const t = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();
  const today = localDay(t(22, 12));
  it("chưa đến giờ, đã xong, lỡ giờ", () => {
    expect(nextRun(t(22, 8), "09:00", {})).toMatchObject({ at: t(22, 9), due: false });
    expect(nextRun(t(22, 12), "09:00", { doneOn: today })).toMatchObject({ at: t(23, 9), due: false });
    expect(nextRun(t(22, 12), "09:00", { doneOn: "2026-12-20" })).toMatchObject({ at: t(22, 12) + SOON, due: true });
  });
  it("thử lại thưa dần rồi thôi đến hôm sau", () => {
    const after = (n: number) => nextRun(t(22, 12), "09:00", { tries: { day: today, n, at: t(22, 12) } }).at;
    expect([1, 2, 3, 4, 5].map(after)).toEqual([t(22, 12, 10), t(22, 12, 30), t(22, 14), t(22, 16), t(23, 9)]);
    expect(nextRun(t(22, 12), "09:00", { tries: { day: "2026-12-21", n: 5, at: 0 } }).due).toBe(true);
  });
  it("lặp lại mỗi giờ: tính từ lượt trước, trễ thì chạy ngay, qua nửa đêm vẫn đều", () => {
    const next = (now: number, s: Parameters<typeof nextRun>[2], every = 60) => nextRun(now, "09:00", s, every);
    const ran = (n: number, ts: number) => ({ doneOn: localDay(ts), tries: { day: localDay(ts), n, at: ts } });
    expect(next(t(22, 12), {})).toMatchObject({ at: t(22, 12) + SOON, due: true });
    expect(next(t(22, 12, 1), ran(9, t(22, 12)))).toMatchObject({ at: t(22, 13), due: false });
    expect(next(t(22, 15), ran(9, t(22, 12)))).toMatchObject({ at: t(22, 15) + SOON, due: true, from: t(22, 13) });
    expect(next(t(23, 0, 10), ran(9, t(22, 23, 40)))).toMatchObject({ at: t(23, 0, 40), due: false });
    expect(next(t(22, 12), ran(1, t(25, 9)))).toMatchObject({ at: t(22, 12) + SOON, due: true }); // đồng hồ bị chỉnh lùi
  });
  it("lặp lại: hôm nay chưa lượt nào xong thì thử lại sớm, nhưng không thưa hơn khoảng đã chọn", () => {
    const after = (n: number, every: number) => (nextRun(t(22, 12, 1), "09:00", { tries: { day: today, n, at: t(22, 12) } }, every).at - t(22, 12)) / 60_000;
    expect([1, 2, 3, 4, 5].map((n) => after(n, 60))).toEqual([10, 30, 60, 60, 60]);
    expect([1, 2, 3, 4, 5].map((n) => after(n, 720))).toEqual([10, 30, 120, 240, 720]);
  });
  it("lặp lại: chỉ tự mở Zalo cho lượt đầu trong ngày, và hỏng mãi thì thôi", () => {
    expect(mayOpen(t(22, 12), {})).toBe(true);
    expect(mayOpen(t(22, 12), { doneOn: "2026-12-21", tries: { day: "2026-12-21", n: 20, at: 0 } })).toBe(true);
    expect(mayOpen(t(22, 12), { doneOn: today })).toBe(false);
    expect([4, 5].map((n) => mayOpen(t(22, 12), { tries: { day: today, n, at: 0 } }))).toEqual([true, false]);
  });
  it("lặp lại: tới lượt mà Zalo đóng thì đợi lượt sau, nhớ lỡ từ lúc nào, mỗi ngày chỉ nhắc một lần", () => {
    const a = miss(t(22, 12), { doneOn: today, tries: { day: today, n: 1, at: t(22, 11) } });
    expect(a).toEqual({ part: { tries: { day: today, n: 1, at: t(22, 12) }, missed: t(22, 12), nudged: today }, nudge: true });
    expect(nextRun(t(22, 12), "09:00", { doneOn: today, ...a.part }, 60).at).toBe(t(22, 13));
    const b = miss(t(22, 13), { doneOn: today, ...a.part }); expect(b.nudge).toBe(false); expect(b.part.missed).toBe(t(22, 12)); expect(b.part.tries!.at).toBe(t(22, 13));
    // Đã chạy bù rồi lại lỡ trong cùng ngày thì vẫn hiện, chỉ không nhắc thêm; sang ngày khác thì nhắc lại
    const c = miss(t(22, 15), { ...b.part, missed: undefined, nudged: today }); expect([c.nudge, c.part.missed]).toEqual([false, t(22, 15)]);
    expect(miss(t(23, 9), { ...b.part, nudged: today }).nudge).toBe(true);
    expect(miss(t(22, 12), { problem: "Zalo chưa đăng nhập." })).toEqual({ part: { tries: { day: today, n: 0, at: t(22, 12) }, missed: t(22, 12) }, nudge: false });
  });
  it("lặp lại: báo cáo và nhật ký dùng lại 48 tên file", async () => {
    expect([t(22, 0), t(22, 9, 29), t(22, 9, 30), t(23, 9, 59)].map(slotName)).toEqual(["repeat-0000", "repeat-0900", "repeat-0930", "repeat-0930"]);
    for (const h of ["09:00", "09:10"]) { now = at(22, h); await backup(deps(store), "daily", { name: "repeat-0900" }); }
    expect((await store.keys()).filter((k) => k.includes("_runs/"))).toEqual(["999/_runs/repeat-0900-daily.json"]);
  });
  it("cài đặt lưu từ bản trước vẫn là mỗi ngày một lần", () => {
    expect(readSettings({ daily: { on: true, time: "21:30" } }).daily).toMatchObject({ on: true, time: "21:30", every: 0 });
  });
  it("ngày chốt", () => {
    expect(closeDay("2026-12-22", undefined)).toBe("2026-12-21");
    expect(closeDay("2026-12-22", "2026-12-10")).toBe("2026-12-09");
  });
  it("khoảng ngày cần lấy", () => {
    expect(firstDay("2026-12-22", undefined)).toBe("2026-12-15");
    expect(firstDay("2026-12-22", "2026-12-21")).toBe("2026-12-15");
    expect(firstDay("2026-12-22", "2026-12-10")).toBe("2026-12-11");
    expect(firstDay("2026-12-22", "2020-01-01")).toBe("2026-09-23");
  });
});

describe("Lịch chép sang bản sao", () => {
  const H = 3_600_000, now = new Date(2026, 11, 22, 12).getTime();
  it("mới thêm hoặc bị ngắt giữa chừng thì chép sớm; chép đủ rồi thì hôm sau", () => {
    expect(nextCopy(now, {})).toBe(now + SOON);
    expect(nextCopy(now, { tried: now - H, tries: 0, done: now - 2 * H })).toBe(now + SOON);
    expect(nextCopy(now, { tried: now - 2 * H, tries: 0, done: now - H })).toBe(now + 23 * H);
    expect(nextCopy(now, { tried: now - 60 * H, tries: 0, done: now - 50 * H })).toBe(now + SOON);
  });
  it("hỏng thì thử lại thưa dần, không quá 6 giờ một lần; bấm Dừng thì đợi hôm sau", () => {
    expect([1, 2, 3, 4, 9].map((tries) => (nextCopy(now, { tried: now, tries, done: now - 99 * H }) - now) / 60_000)).toEqual([10, 30, 120, 360, 360]);
    expect(nextCopy(now, { tried: now - 30 * H, tries: 3 })).toBe(now + SOON);
    expect(nextCopy(now, { tried: now - H, tries: 0, stopped: true })).toBe(now + 23 * H);
  });
  it("đồng hồ máy bị chỉnh lùi thì không hẹn quá một ngày", () => {
    expect(nextCopy(now, { tried: now + 900 * H, done: now + 999 * H })).toBe(now + 24 * H);
    expect(nextCopy(now, { tried: now + 900 * H, tries: 1 })).toBe(now + H / 6);
  });
  it("lượt hằng ngày chỉ xem phần mới, lùi lại một ngày cho chắc; đủ một tuần hoặc chưa từng xem hết thì xem toàn bộ", () => {
    expect(copySince(now, {})).toBeNull(); expect(copySince(now, { done: now - H, seen: now - H })).toBeNull(); expect(copySince(now, { full: now - H })).toBeNull();
    expect(copySince(now, { seen: now - 24 * H, full: now - 5 * 24 * H })).toBe(now - 48 * H);
    expect(copySince(now, { seen: now - 24 * H, full: now - 7 * 24 * H + H })).toBeNull(); expect(copySince(now, { seen: now - 24 * H, full: now - 90 * 24 * H })).toBeNull();
    // Đồng hồ máy vừa bị chỉnh lùi
    expect(copySince(now, { seen: now + 24 * H, full: now - H })).toBe(now - 24 * H); expect(copySince(now, { seen: now + 24 * H, full: now + H })).toBeNull();
  });
  it("vừa backup xong: mỗi ngày chép một lần", () => {
    expect(copyAfterRun(now, {})).toBe(true); expect(copyAfterRun(now, { done: now - 20 * H })).toBe(true); expect(copyAfterRun(now, { done: now - H })).toBe(false);
    expect(copyAfterRun(now, { tried: now - H, stopped: true })).toBe(false); expect(copyAfterRun(now, { tried: now - 30 * H, stopped: true })).toBe(true);
  });
});
