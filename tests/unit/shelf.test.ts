import { describe, expect, it } from "vitest";
import { countCached, isBefore, keysOf, openOlder } from "../../src/library/shelf.ts";
import type { Store } from "../../src/storage/store.ts";

const at = (day: string, h = 12) => Date.parse(`${day}T${String(h).padStart(2, "0")}:00:00+07:00`);
const day = (d: string, ids: [string, number][]) => ({ date: d, messages: ids.map(([id, h]) => ({ id, ts: at(d, h) })) });

/** Kho giả trong bộ nhớ, ghi lại những file đã đọc */
function fake(files: Record<string, unknown>) {
  const read: string[] = [];
  const store = {
    list: async (dir: string) => [...new Set(Object.keys(files).filter((f) => f.startsWith(dir && `${dir}/`)).map((f) => f.slice(dir ? dir.length + 1 : 0).split("/")[0]!))],
    read: async (path: string) => { read.push(path); return path in files ? new Blob([JSON.stringify(files[path])]) : null; },
  } as unknown as Store;
  return { store, read };
}
const files = {
  "1/backup.json": { timezone: "Asia/Ho_Chi_Minh" },
  "1/conversations/g_9__nhom/info.json": { name: "Nhóm", coverage: [], days: { "2026-12-01": { messages: 2 }, "2026-12-02": { messages: 0 }, "2026-12-03": { messages: 3 }, "2026-12-04": { messages: 5 } } },
  "1/conversations/g_9__nhom/2026/2026-12-03.json": day("2026-12-03", [["100", 8], ["101", 9], ["102", 10]]),
  "1/conversations/me_77__cloud/info.json": { name: "Cloud", coverage: [], days: { "2026-12-04": { messages: 1 } } },
};

describe("phần cũ hơn tin Zalo đang có", () => {
  it("đếm đúng ở ngày giáp ranh, bỏ ngày trống và ngày mới hơn, chỉ đọc file của ngày giáp ranh", async () => {
    const { store, read } = fake(files);
    const r = await openOlder(store, "1", "g9", { id: "102", ts: at("2026-12-03", 10) });
    expect(r).toMatchObject({ count: 4, from: "2026-12-01", root: "1/", timezone: "Asia/Ho_Chi_Minh" });
    expect([...r!.shelf.days]).toEqual([["2026-12-01", { length: 2 }], ["2026-12-03", { length: 2 }]]);
    expect(read.filter((f) => f.includes("/2026/"))).toEqual(["1/conversations/g_9__nhom/2026/2026-12-03.json"]);
  });

  it("Zalo không có tin nào thì là cả bản backup; không có gì cũ hơn, hoặc chưa backup, thì là null", async () => {
    const { store } = fake(files);
    expect((await openOlder(store, "1", "g9", null))?.count).toBe(10);
    expect(await openOlder(store, "1", "g9", { id: "1", ts: at("2026-11-30") })).toBeNull();
    expect(await openOlder(store, "1", "g8", null)).toBeNull();
    expect(await openOlder(store, "2", "g9", null)).toBeNull();
  });

  it("nhận ra Cloud của tôi dù Zalo chỉ cho một con số", async () => {
    expect((await openOlder(fake(files).store, "1", "77", null))?.shelf.key).toBe("me_77");
    expect(keysOf("g12")).toEqual(["g_12"]);
    expect(keysOf("12")).toEqual(["u_12", "me_12", "oa_12"]);
  });

  it("hai tin cùng giờ thì so theo mã, kể cả mã dài ngắn khác nhau", () => {
    const until = { id: "1000", ts: 5 };
    expect([isBefore({ id: "999", ts: 5 }, until), isBefore({ id: "1000", ts: 5 }, until), isBefore({ id: "1001", ts: 5 }, until), isBefore({ id: "2", ts: 4 }, until), isBefore({ id: "2", ts: 6 }, until)]).toEqual([true, false, false, true, false]);
  });

  it("đếm từ mục lục đã cất khi chưa được đọc thư mục", () => {
    const row = (id: string, t: number) => ({ id, t, f: 0, k: "text" as const, s: "" });
    const saved = { v: 2 as const, people: [], days: { "2026-12-03": { at: "", rows: [row("5", at("2026-12-03", 8)), row("6", at("2026-12-03", 9))] }, "2026-12-01": { at: "", rows: [row("1", at("2026-12-01"))] } } };
    expect(countCached([saved], { id: "6", ts: at("2026-12-03", 9) })).toEqual({ count: 2, from: "2026-12-01" });
    expect(countCached([saved], { id: "1", ts: at("2026-12-01") })).toBeNull();
  });
});
