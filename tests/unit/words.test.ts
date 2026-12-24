/** Gói chữ của tin cũ: tìm được trong phần cũ mà không phải đọc từng ngày ở nơi cũ mỗi lần mở */
import { beforeEach, describe, expect, it } from "vitest";
import type { ConversationInfo } from "../../src/core/types.ts";
import { leave } from "../../src/engine/leave.ts";
import { mirror } from "../../src/engine/mirror.ts";
import { measure } from "../../src/engine/usage.ts";
import { gather, type GatherDeps } from "../../src/library/gather.ts";
import { addWords, openArchive, search, senderOf, type Archive, type Saved } from "../../src/library/library.ts";
import { gunzip, marksPath, packPath, readPack } from "../../src/library/pack.ts";
import { parseQuery } from "../../src/library/query.ts";
import { lockCode } from "../../src/seal/key.ts";
import { keysOf } from "../../src/seal/rclone.ts";
import { Reach } from "../../src/storage/reach.ts";
import { SealedStore } from "../../src/storage/sealed.ts";
import { StoreError, type ListedStore } from "../../src/storage/store.ts";
import { Book, Disk, photo, say, ts, World } from "./kit.ts";
import { CODE, LIGHT } from "./seal-kit.ts";

const DAYS = ["2026-10-05", "2026-10-20", "2026-11-03", "2026-12-01", "2026-12-21"], LAST = DAYS.at(-1)!, WHERE = { id: "drive:kho", label: "Google Drive (ZaloKeep)" };
const [OCT, NOV, DEC] = ["2026-10", "2026-11", "2026-12"].map((m) => packPath("999", m)) as [string, string, string], one = "999/conversations/g_1__nhom", file = (d: string, dir = one) => `${dir}/${d.slice(0, 4)}/${d}.json`;
let w: World, old: Disk, main: Disk, logs: string[], online: boolean, cache: Map<string, Saved>, clock: number;
const log = (e: string, d?: unknown) => void logs.push(JSON.stringify([e, d])), quiet = new AbortController().signal;
const shelf = (m = cache) => ({ get: async (k: string) => structuredClone(m.get(k)), put: async (k: string, v: Saved) => void m.set(k, structuredClone(v)) });
const reach = (to: ListedStore = main) => new Reach(to, { ...WHERE, open: () => old }, () => clock);
const collect = (over: Partial<GatherDeps> = {}) => gather({ store: reach(), cache: shelf(), log, signal: quiet, onProgress: () => {}, ...over });
const library = (m = cache) => openArchive(reach(), "999", shelf(m), () => {});
/** Mọi tin tìm được, kèm người gửi và ảnh: để so hai cách mở có ra cùng một thứ không */
const all = (a: Archive) => (["messages", "images", "files", "links"] as const).map((want) => search(a, want, parseQuery("")).map((h) => [h.conv.key, h.day, h.row.id, h.row.s, senderOf(h), h.item?.path, h.link?.url].join("|")).sort());
const oldDays = () => old.reads.filter((p) => /\/\d{4}\//.test(p)), packs = (s = main) => [...s.all_.keys()].filter((p) => p.endsWith(".gz")).sort();

beforeEach(async () => {
  w = new World(); old = new Disk(); main = new Disk(); logs = []; online = true; cache = new Map(); clock = 0;
  old.onRead = () => { if (!online) throw new StoreError("network", "Không kết nối được tới Google Drive. Kiểm tra mạng."); };
  w.convs = [w.group("1", ts(LAST, "12:00")), w.group("2", ts(LAST, "12:00"))]; w.store = old as never;
  w.local = { g1: DAYS.flatMap((d, i) => [say(10 + i, ts(d)), photo(20 + i, ts(d, "11:00"))]), g2: [say(30, ts(DAYS[1]!)), say(31, ts(LAST))] };
  for (const d of DAYS) { w.now = ts(d, "12:30"); for (const c of w.convs) c.last = null; await w.run("today", {}); }
  expect(await leave({ from: old, to: main, where: WHERE, ledger: new Book(), log, signal: quiet, onProgress: () => {}, now: () => ts(LAST, "13:00") })).toMatchObject({ outcome: "done" });
  old.reads = []; old.writes = []; main.writes = []; logs = [];
});

describe("Lập gói chữ", () => {
  it("máy chưa từng mở Thư viện: đọc mỗi ngày cũ đúng một lần, xong thì tìm được y như mở thẳng kho cũ", async () => {
    const full = all(await openArchive(old, "999", shelf(new Map()), () => {})); old.reads = [];
    const before = await library(); expect(before.away).toEqual({ days: 7, newest: LAST }); expect(all(before)).toEqual([[], [], [], []]);
    expect(await collect()).toEqual({ outcome: "done", packs: 3, kept: 0, read: 7, bad: 0 }); expect(oldDays().length).toBe(7); expect(packs()).toEqual([OCT, NOV, DEC]);
    online = false; const a = await library(); expect(a.away).toBeUndefined(); expect(a.broken).toEqual([]); expect(all(a)).toEqual(full); expect(full[0]!.length).toBeGreaterThan(10); expect(full[1]!.length).toBeGreaterThan(0);
    // Đang mở sẵn thì điền thêm từng tháng, không phải mở lại
    const some = await addWords(before, ["2026-12"]); expect(some.away).toEqual({ days: 4, newest: "2026-11-03" }); expect(before.away!.days).toBe(7);
    const rest = await addWords(some, ["2026-11", "2026-10"]); expect(rest.away).toBeUndefined(); expect(all(rest)).toEqual(full); expect(await addWords(rest, ["2026-10"])).toBe(rest);
  });

  it("máy đã từng mở: lấy chữ từ trình duyệt, không đọc ngày nào ở nơi cũ, kể cả lúc mất mạng", async () => {
    await openArchive(old, "999", shelf(), () => {}); old.reads = []; online = false;
    expect(await collect()).toMatchObject({ outcome: "done", packs: 3, kept: 7, read: 0 }); expect(old.reads).toEqual([]);
    const a = await library(new Map()); expect(a.away).toBeUndefined(); expect(search(a, "messages", parseQuery("tin 10")).map((h) => h.day)).toEqual([DAYS[0]]);
  });

  it("làm từ mới tới cũ; dừng giữa chừng thì tháng đã xong không phải làm lại", async () => {
    const stop = new AbortController(), months: string[] = [];
    expect(await collect({ signal: stop.signal, onMonth: (_, m) => { months.push(m); if (m === "2026-11") stop.abort(); } })).toMatchObject({ outcome: "stopped", packs: 2 }); expect(months).toEqual(["2026-12", "2026-11"]);
    expect((await library()).away).toEqual({ days: 3, newest: "2026-10-20" });
    old.reads = []; expect(await collect({ onMonth: (_, m) => void months.push(m) })).toMatchObject({ outcome: "done", packs: 1, read: 3 }); expect(oldDays().every((p) => p.includes("2026-10"))).toBe(true); expect(months.at(-1)).toBe("2026-10");
  });

  it("mất mạng giữa chừng: giữ những tháng đã xong, nói rõ lý do, có mạng thì làm nốt", async () => {
    const r = await collect({ onMonth: () => { online = false; } }); expect(r).toMatchObject({ outcome: "failed", packs: 1, error: { code: "away", message: "Đang ở Google Drive (ZaloKeep), cần có mạng" } }); expect(packs()).toEqual([DEC]);
    online = true; expect(await collect({ store: reach() })).toMatchObject({ outcome: "done", packs: 2 });
  });

  it("xong rồi thì lần sau không mở gói nào, không đọc nơi cũ, không ghi gì", async () => {
    await collect(); main.writes = []; main.reads = []; old.reads = []; logs = [];
    expect(await collect()).toEqual({ outcome: "done", packs: 0, kept: 0, read: 0, bad: 0 }); expect(main.writes).toEqual([]); expect(main.reads.filter((p) => p.endsWith(".gz"))).toEqual([]); expect(oldDays()).toEqual([]); expect(logs).toEqual([]);
    expect(await collect({ check: true })).toMatchObject({ outcome: "done", packs: 0, read: 0 }); expect(main.writes).toEqual([]);
  });

  it("gói bị xoá hay hỏng: Thư viện vẫn mở được, và khi được bảo xem lại thì lập lại đúng gói đó", async () => {
    await collect(); main.all_.delete(OCT); main.set(NOV, "không phải gzip"); const a = await library(new Map()); expect(a.away).toEqual({ days: 4, newest: "2026-11-03" });
    expect(await collect({ check: true })).toMatchObject({ outcome: "done", packs: 2, read: 4 }); expect((await library(new Map())).away).toBeUndefined();
  });

  it("một ngày ở nơi cũ bị hỏng hay mất: các ngày khác vẫn tìm được, ngày đó báo là file hỏng, sửa xong thì lần sau có", async () => {
    const text = old.get(file(DAYS[0]!))!; old.set(file(DAYS[0]!), "{hỏng"); const lost = old.get(file(DAYS[2]!))!; old.all_.delete(file(DAYS[2]!));
    expect(await collect()).toMatchObject({ outcome: "done", read: 5, bad: 2 }); const a = await library(new Map()); expect(a.away).toBeUndefined(); expect(a.broken.length).toBe(2); expect(search(a, "messages", parseQuery("tin 11")).length).toBe(1);
    main.writes = []; expect(await collect()).toMatchObject({ outcome: "done", packs: 0, bad: 2 }); expect(main.writes).toEqual([]);
    old.set(file(DAYS[0]!), text); old.set(file(DAYS[2]!), lost); expect(await collect()).toMatchObject({ packs: 2, read: 2, bad: 0 }); expect((await library(new Map())).broken).toEqual([]);
  });
});

describe("Gói chữ và phần mới", () => {
  it("ngày cũ có tin tới muộn: Thư viện đọc bản mới ở kho chính chứ không dùng gói, và không phải đọc lại nơi cũ", async () => {
    await collect(); w.store = reach() as never; w.now = ts(LAST, "18:00"); w.local.g1!.push(say(99, ts(LAST, "17:00"))); for (const c of w.convs) c.last = null; await w.run("today", {}); expect(main.get(file(LAST))).toContain("tin 99");
    old.reads = []; const a = await library(new Map()); expect(a.away).toBeUndefined(); expect(search(a, "messages", parseQuery("tin 99")).length).toBe(1); expect(search(a, "messages", parseQuery("tin 14")).length).toBe(1);
    expect(await collect()).toMatchObject({ outcome: "done", read: 0 }); expect(oldDays()).toEqual([]);
  });

  it("ngày mới không vào gói, và không làm gói nào phải lập lại", async () => {
    await collect(); const before = main.get(marksPath("999")); w.store = reach() as never; w.now = ts("2027-01-04", "12:30"); w.local.g1!.push(say(100, ts("2027-01-04"))); for (const c of w.convs) c.last = null; await w.run("today", {});
    expect((JSON.parse(main.get(`${one}/info.json`)!) as ConversationInfo).days["2027-01-04"]).toBeTruthy(); main.writes = []; expect(await collect()).toMatchObject({ packs: 0, read: 0 }); expect(main.writes).toEqual([]); expect(main.get(marksPath("999"))).toBe(before);
    const a = await library(new Map()); expect(a.away).toBeUndefined(); expect(search(a, "messages", parseQuery("tin 100")).length).toBe(1);
  });

  it("chỉ nằm ở kho chính: chép bản sao không mang theo; trang Dung lượng có tính", async () => {
    await collect(); await mirror({ from: main, to: old, ledger: new Book(), log, signal: quiet, onProgress: () => {}, back: { store: main, alone: (fn) => fn() } });
    expect([...old.all_.keys()].filter((p) => p.startsWith("_index"))).toEqual([]); expect((await measure(main)).files).toBe([...main.all_.keys()].length);
  });

  it("kho có đủ mọi thứ thì không làm gì", async () => { old.writes = []; expect(await collect({ store: old })).toEqual({ outcome: "done", packs: 0, kept: 0, read: 0, bad: 0 }); expect(old.writes).toEqual([]); });

  it("nhật ký và sổ tháng không có tên ai, tên nhóm hay chữ nào trong tin", async () => {
    old.set(file(DAYS[0]!), "{hỏng"); await collect(); const text = logs.join() + main.get(marksPath("999")); expect(text).not.toMatch(/nhom|Nhóm|tin \d|An|Bình/); expect(logs.length).toBeGreaterThan(0);
  });

  it("kho chính mã hoá: gói nằm trong đó cũng được mã hoá, và đọc lại được", async () => {
    const raw = new Disk(), keys = await keysOf(CODE), lock = await lockCode(CODE, "mật khẩu bịa để thử", 63, LIGHT), sealed = () => new SealedStore(raw, keys, lock);
    for (const [p, text] of Object.entries(main.dump())) await sealed().write(p, text as string);
    expect(await collect({ store: reach(sealed()) })).toMatchObject({ outcome: "done", packs: 3 }); expect([...raw.all_.keys()].join()).not.toMatch(/chu|2026-1\d/);
    expect(Object.keys((await readPack(sealed(), "999", "2026-10"))!.convs).sort()).toEqual(["g_1", "g_2"]); for (const [, f] of raw.all_) await expect(gunzip(new Blob([f.data as never]))).rejects.toThrow();
  });
});
