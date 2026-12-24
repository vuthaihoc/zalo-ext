/** Đổi kho chính mà phần cũ nằm lại ở nơi cũ: kho mới chỉ có phần khung, cần gì cũ thì đọc từ bản sao */
import { beforeEach, describe, expect, it } from "vitest";
import type { ConversationInfo, DayFile } from "../../src/core/types.ts";
import { holdsOld, leave, type LeaveDeps } from "../../src/engine/leave.ts";
import { mirror } from "../../src/engine/mirror.ts";
import { move } from "../../src/engine/move.ts";
import { countIn, dayState, openArchive, search, type Saved } from "../../src/library/library.ts";
import { parseQuery } from "../../src/library/query.ts";
import { keysOf } from "../../src/seal/rclone.ts";
import { SealedStore } from "../../src/storage/sealed.ts";
import { AWAY, isAway, loadAway, Reach, type Away } from "../../src/storage/reach.ts";
import { StoreError } from "../../src/storage/store.ts";
import { Book, Disk, photo, say, ts, World } from "./kit.ts";
import { CODE, LIGHT } from "./seal-kit.ts";
import { lockCode } from "../../src/seal/key.ts";

const ROOT = "999/conversations/g_1__nhom/", INFO = `${ROOT}info.json`, dayOf = (d: string) => `${ROOT}2026/${d}.json`;
const [D1, D2, D3, NEXT] = ["2026-12-01", "2026-12-21", "2026-12-22", "2026-12-23"], WHERE = { id: "drive:kho", label: "Google Drive (ZaloKeep)" };
let w: World, old: Disk, main: Disk, ledger: Book, logs: string[], online: boolean, clock: number;
const log = (e: string, d?: unknown) => void logs.push(JSON.stringify([e, d])), signal = new AbortController().signal;
const reach = (id = WHERE.id) => new Reach(main, { id, label: WHERE.label, open: () => old }, () => clock);
const go = (over: Partial<LeaveDeps> = {}) => leave({ from: old, to: main, where: WHERE, ledger, log, signal, onProgress: () => {}, now: () => ts(D3, "13:00"), ...over });
const backup = (over = {}) => { w.store = reach() as never; return w.run("today", {}, over); };
const read = <T>(s: Disk, p: string) => JSON.parse(s.get(p)!) as T, ids = (s: Disk, d: string) => read<DayFile>(s, dayOf(d)).messages.map((m) => m.cliMsgId).join();
const copyOver = () => mirror({ from: main, to: old, ledger: new Book(), log, signal, onProgress: () => {}, back: { store: main, alone: (fn) => fn() } });
/** Những file ngày và ảnh đang nằm ở kho chính */
const heavy = () => [...main.all_.keys()].filter((p) => /\/\d{4}\/|\/media\//.test(p)).sort();
const library = (cache = new Map<string, Saved>()) => openArchive(reach(), "999", { get: async (k) => structuredClone(cache.get(k)), put: async (k, v) => void cache.set(k, structuredClone(v)) }, () => {});

beforeEach(async () => {
  w = new World(); old = new Disk(); main = new Disk(); ledger = new Book(); logs = []; online = true; clock = 0;
  old.onRead = () => { if (!online) throw new StoreError("network", "Không kết nối được tới Google Drive. Kiểm tra mạng."); };
  w.convs = [w.group("1", ts(D3, "12:00"))]; w.store = old as never;
  w.local = { g1: [say(1, ts(D1)), photo(2, ts(D1, "11:00")), say(3, ts(D2)), photo(4, ts(D3))] };
  for (const d of [D1, D2, D3]) { w.now = ts(d, "12:30"); w.convs[0]!.last = null; await w.run("today", {}); }
  old.set("999/avatars.json", '{"cu":1}'); old.set("999/stickers.json", '{"stickers":{}}'); old.writes = []; old.reads = [];
});

describe("Đổi kho chính, để phần cũ ở lại", () => {
  it("chỉ mang theo phần khung: số file theo số cuộc, không theo số ngày", async () => {
    const before = old.dump(); expect(await go()).toMatchObject({ outcome: "done", files: 1, totalFiles: 1, failed: [] });
    expect([...main.all_.keys()].sort()).toEqual(["999/avatars.json", "999/backup.json", "999/conversations.json", INFO, "999/stickers.json", AWAY].sort());
    for (const p of main.all_.keys()) if (p !== AWAY) expect(main.get(p)).toBe(old.get(p));
    expect(await loadAway(main)).toMatchObject({ where: WHERE, since: D3, accounts: { 999: { conversations: 1, days: 3, messages: 4, from: D1 } } });
    expect(old.dump()).toEqual(before); expect(old.writes).toEqual([]);
  });

  it("đọc qua kho mới thì thấy đúng như kho cũ, từng file một", async () => {
    await go(); const r = reach();
    for (const [p, text] of Object.entries(old.dump())) if (/\/\d{4}\/|\/media\//.test(p)) { expect(await (await r.read(p))?.text(), p).toBe(text); expect(await r.has(p), p).toBe(true); }
    expect(await r.read(dayOf("2026-12-05"))).toBeNull(); expect(heavy()).toEqual([]);
  });

  it("đứt giữa chừng thì chưa tính là xong, làm lại thì tiếp được", async () => {
    main.before = (p) => { if (p === INFO) throw new StoreError("full", "Ổ đĩa đã đầy."); };
    expect(await go()).toMatchObject({ outcome: "failed", error: { code: "full" } }); expect(await loadAway(main)).toBeNull(); expect(await reach().read(dayOf(D1))).toBeNull();
    main.before = () => {}; main.writes = []; expect(await go()).toMatchObject({ outcome: "done" }); expect(main.writes.filter((p) => p !== AWAY)).toEqual([INFO]); expect(await loadAway(main)).not.toBeNull();
  });

  it("đang làm dở mà đổi ý chép hết sang thì vẫn chép được", async () => {
    main.before = (p) => { if (p === INFO) throw new StoreError("full", "Ổ đĩa đã đầy."); }; await go(); main.before = () => {};
    expect(await move({ from: old, to: main, ledger, log, signal, onProgress: () => {} })).toMatchObject({ outcome: "done", failed: [] });
    for (const [p, text] of Object.entries(old.dump())) expect(main.get(p), p).toBe(text); expect(await loadAway(main)).toBeNull();
  });

  it("nơi mới đã có bản backup của tài khoản này thì dừng, không đè", async () => {
    main.set("999/backup.json", "{}"); expect(await go()).toMatchObject({ outcome: "failed", error: { code: "conflict" } }); expect(main.writes).toEqual([]);
  });

  it("một file ở nơi cũ bị hỏng thì không chặn được việc đổi kho", async () => {
    old.onRead = (p) => { if (p === "999/stickers.json") throw new StoreError("other", "hỏng"); }; expect(await go()).toMatchObject({ outcome: "done" }); expect(main.get(INFO)).toBeTruthy(); expect(logs.join()).toContain("leave-error");
  });

  it("nhật ký không có tên cuộc trò chuyện", async () => { old.onRead = (p) => { if (p === INFO) throw new StoreError("other", "hỏng"); }; await go(); expect(logs.join()).not.toContain("nhom"); });
});

describe("Backup sau khi đổi kho", () => {
  beforeEach(async () => { await go(); old.reads = []; w.asked = 0; });
  const shots = () => { let n = 0; return { get n() { return n; }, fetchMedia: async () => { n++; return { bytes: new Uint8Array([1, 2, 3]) as never, mime: "image/png" }; } }; };

  it("ngày mới tinh không phải hỏi nơi cũ, kể cả lúc mất mạng tới đó", async () => {
    online = false; w.now = ts(NEXT, "12:00"); w.local.g1!.push(photo(5, ts(NEXT)));
    expect(await backup()).toMatchObject({ outcome: "done", errors: [] }); expect(ids(main, NEXT)).toBe("5"); expect(old.reads).toEqual([]);
  });

  it("đúng ngày đổi kho: tin buổi sáng ở nơi cũ và tin buổi chiều gộp thành một ngày đủ, ảnh cũ không tải lại", async () => {
    w.now = ts(D3, "20:00"); w.local.g1 = [say(6, ts(D3, "18:00"))]; const s = shots(); // Zalo không còn tin buổi sáng
    expect(await backup({ fetchMedia: s.fetchMedia })).toMatchObject({ outcome: "done", errors: [] }); expect(ids(main, D3)).toBe("4,6"); expect(s.n).toBe(0);
    const f = read<DayFile>(main, dayOf(D3)), pic = f.messages[0]!.media![0]!.path!; expect(main.get(`999/${pic}`)).toBeUndefined(); expect(await reach().read(`999/${pic}`)).not.toBeNull();
    expect(read<ConversationInfo>(main, INFO).days[D3]).toMatchObject({ messages: 2, images: 1 }); expect(heavy()).toEqual([dayOf(D3), dayOf(D3).replace("json", "md")]);
    // Chép sang bản sao: hai bên giống hệt, bản sao vẫn đủ phần cũ, và không có mục lục
    expect(await copyOver()).toMatchObject({ outcome: "done", failed: [], left: 0 }); for (const [p, text] of Object.entries(main.dump())) expect(old.get(p), p).toBe(p === AWAY ? undefined : text); expect(ids(old, D1)).toBe("1,2");
  });

  it("chạy lại mà không có gì mới thì không kéo ngày cũ nào về", async () => {
    w.now = ts(NEXT, "12:00"); const s = shots(); w.store = reach() as never; main.writes = [];
    expect(await w.run("daily", { sinceOf: () => D1 }, { fetchMedia: s.fetchMedia })).toMatchObject({ outcome: "done", errors: [] }); expect(s.n).toBe(0);
    const before = heavy(); w.store = reach() as never; await w.run("daily", { sinceOf: () => D1 }); expect(heavy()).toEqual(before);
  });

  it("Backup tất cả: không tải lại ảnh nào đã có ở nơi cũ", async () => {
    w.now = ts(NEXT, "12:00"); w.cloud = { g1: w.local.g1! }; w.local = { g1: [] }; const s = shots(); w.store = reach() as never;
    expect(await w.run("all", { reach: { since: null, scope: "all" } }, { fetchMedia: s.fetchMedia })).toMatchObject({ outcome: "done", errors: [] }); expect(s.n).toBe(0);
    await copyOver(); expect([ids(old, D1), ids(old, D2), ids(old, D3)]).toEqual(["1,2", "3", "4"]);
  });

  it("tin tới muộn ở ngày cũ mà mất mạng tới nơi cũ: để lại chứ không ghi bản thiếu, có mạng thì ghi đủ", async () => {
    w.now = ts(NEXT, "12:00"); w.local.g1 = [say(7, ts(D3, "23:00")), say(8, ts(NEXT))]; online = false; w.store = reach() as never;
    const r = await w.run("daily", { sinceOf: () => D3 }); expect(r).toMatchObject({ outcome: "done", errors: [{ conversation: "Nhóm" }] }); expect(r.errors[0]!.message).toContain("đang ở Google Drive (ZaloKeep), cần có mạng");
    expect(main.get(dayOf(D3))).toBeUndefined(); expect(ids(main, NEXT)).toBe("8"); const held = read<ConversationInfo>(main, INFO); expect(held.days[D3]!.messages).toBe(1); expect(held.coverage.some((c) => c.to >= NEXT)).toBe(false);
    online = true; w.store = reach() as never; expect(await w.run("daily", { sinceOf: () => D3 })).toMatchObject({ outcome: "done", errors: [] }); expect(ids(main, D3)).toBe("4,7");
  });

  it("lượt thích tới muộn cho tin cũ: ghi đủ ngày đó vào kho chính; mất mạng thì để lượt sau, không tính là lỗi", async () => {
    w.now = ts(NEXT, "12:00"); w.local.g1 = []; const at = ts(NEXT, "11:00"), like = { reacted: async () => ({ g1: at }), reactions: async () => ({ list: [{ id: "7000000000001", cliMsgId: String(ts(D1)), reactions: [{ uid: "222", name: "C", icon: "/-heart", count: 1 }] }], upTo: at, more: false }) };
    const go2 = () => { w.store = reach() as never; const d = w.deps(); return w.run("today", {}, { zalo: { ...d.zalo, ...like } as never }); };
    online = false; expect(await go2()).toMatchObject({ outcome: "done", errors: [] }); expect(main.get(dayOf(D1))).toBeUndefined(); expect(read<ConversationInfo>(main, INFO).reactedAt).toBeUndefined();
    online = true; expect(await go2()).toMatchObject({ outcome: "done", errors: [] }); expect(ids(main, D1)).toBe("1,2"); expect(read<DayFile>(main, dayOf(D1)).messages[0]!.reactions?.length).toBe(1); expect(read<ConversationInfo>(main, INFO).reactedAt).toBe(at);
  });

  it("nhóm đổi tên sau khi đổi kho: vẫn là một cuộc, một thư mục, ở cả hai nơi", async () => {
    w.now = ts(NEXT, "12:00"); w.convs[0]!.name = "Tên mới"; w.local.g1!.push(photo(9, ts(NEXT)), say(10, ts(D3, "15:00"))); w.store = reach() as never;
    expect(await w.run("daily", { sinceOf: () => D3 })).toMatchObject({ outcome: "done", errors: [] }); const i = read<ConversationInfo>(main, INFO);
    expect(i).toMatchObject({ name: "Tên mới", nameHistory: [{ name: "Nhóm", until: NEXT }], dir: "g_1__nhom" }); expect(ids(main, D3)).toBe("4,10"); await copyOver();
    for (const s of [main, old]) expect(await s.list("999/conversations")).toEqual(["g_1__nhom"]); expect(old.get(INFO)).toBe(main.get(INFO)); expect(ids(old, D1)).toBe("1,2");
  });

  it("bản sao đang nối không phải nơi giữ phần cũ thì nói rõ là nơi nào", async () => {
    const e = await reach("s3:khac").read(dayOf(D1)).catch((x: unknown) => x); expect(isAway(e)).toBe(true); expect((e as Error).message).toContain("Google Drive (ZaloKeep)");
    await expect(new Reach(main, null).read(dayOf(D1))).rejects.toThrow("Hãy thêm nơi đó làm bản sao");
  });

  it("mất mạng thì chỉ thử một lần rồi nghỉ, có mạng lại thì đọc tiếp", async () => {
    const r = reach(); online = false; for (const d of [D1, D2, D3]) await expect(r.read(dayOf(d))).rejects.toThrow("cần có mạng"); expect(old.reads.length).toBe(1);
    online = true; await expect(r.read(dayOf(D1))).rejects.toThrow(); clock += 31_000; expect(await r.read(dayOf(D1))).not.toBeNull();
  });
});

describe("Thư viện sau khi đổi kho", () => {
  beforeEach(async () => { await go(); });
  const find = (a: Awaited<ReturnType<typeof library>>, q: string) => search(a, "messages", { ...parseQuery(q) }).map((h) => h.day);

  it("thấy và tìm được tin cũ như trước; mở lại thì không phải đọc nơi cũ nữa", async () => {
    const cache = new Map<string, Saved>(), a = await library(cache); expect(a.away).toBeUndefined(); expect(a.broken).toEqual([]); expect([...a.convs[0]!.days.keys()]).toEqual([D1, D2, D3]); expect(find(a, "tin 1")).toContain(D1);
    online = false; old.reads = []; const b = await library(cache); expect(b.away).toBeUndefined(); expect(find(b, "tin 1")).toContain(D1); expect(old.reads).toEqual([]);
  });

  it("mất mạng và máy chưa từng mở: vẫn thấy có tin ngày nào, không coi là file hỏng, có mạng thì đọc bù", async () => {
    online = false; const cache = new Map<string, Saved>(), a = await library(cache), c = a.convs[0]!; expect(a.away).toMatchObject({ days: 3, why: "Đang ở Google Drive (ZaloKeep), cần có mạng" }); expect(a.broken).toEqual([]);
    expect([D1, D2, "2026-12-10"].map((d) => [dayState(c, d), countIn(c, d)])).toEqual([["messages", 2], ["messages", 1], ["missing", 0]]);
    online = true; const b = await library(cache); expect(b.away).toBeUndefined(); expect(countIn(b.convs[0]!, D1)).toBe(2); expect(find(b, "tin 1")).toContain(D1);
  });
});

describe("Phần cũ chỉ có một bản", () => {
  beforeEach(async () => { await go(); });
  const away = () => loadAway(main) as Promise<Away>;

  it("nhận ra đúng kho cũ khi nó đổi chỗ, và không nhận nơi khác hay nơi thiếu tin cũ", async () => {
    const moved = new Disk(old.dump()); expect(await holdsOld(main, moved, await away())).toBe(true);
    moved.all_.delete(dayOf(D1)); expect(await holdsOld(main, moved, await away())).toBe(false); expect(await holdsOld(main, new Disk(), await away())).toBe(false);
    const other = new Disk(old.dump()); other.set("999/backup.json", JSON.stringify({ ...read<object>(old, "999/backup.json"), createdAt: "2020-01-01" })); expect(await holdsOld(main, other, await away())).toBe(false);
  });

  it("kho chính lại đổi chỗ, chép hết sang: mang theo cả file chỉ chỗ phần cũ", async () => {
    w.now = ts(NEXT, "12:00"); w.local.g1!.push(say(5, ts(NEXT))); await backup(); const third = new Disk();
    expect(await move({ from: main, to: third, ledger: new Book(), log, signal, onProgress: () => {} })).toMatchObject({ outcome: "done", failed: [] }); expect(third.get(AWAY)).toBe(main.get(AWAY));
    expect(await new Reach(third, { ...WHERE, open: () => old }).read(dayOf(D1))).not.toBeNull();
  });

  it("xuất bản thường: ra đủ cả phần cũ, mỗi file một lần, và không còn trỏ đi đâu", async () => {
    w.now = ts(NEXT, "12:00"); w.local.g1!.push(photo(5, ts(NEXT))); await backup(); const out = new Disk();
    expect(await move({ from: reach(), to: out, ledger: new Book(), log, signal, onProgress: () => {}, whole: true })).toMatchObject({ outcome: "done", failed: [] });
    expect([D1, D2, D3, NEXT].map((d) => ids(out, d))).toEqual(["1,2", "3", "4", "5"]); expect(out.get(AWAY)).toBeUndefined(); expect([...out.all_.keys()].filter((p) => p.includes("/media/images/")).length).toBe(3); expect(new Set(out.writes).size).toBe(out.writes.length);
  });

  it("cả hai nơi đều mã hoá: đọc được đồ cũ, xuất ra đủ và đúng cả những tên quá dài", async () => {
    const keys = await keysOf(CODE), file = await lockCode(CODE, "mật khẩu bịa để thử", 63, LIGHT), raw = [new Disk(), new Disk()], seal = (d: Disk) => new SealedStore(d, keys, file), long = `999/media/files/${"Thông báo lịch học ".repeat(8)}__7.docx`;
    const f = read<DayFile>(old, dayOf(D1)); f.messages[0]!.media = [{ kind: "file", status: "saved", path: long.slice(4) }]; old.set(dayOf(D1), JSON.stringify(f)); old.set(long, "tệp dài tên");
    for (const [p, text] of Object.entries(old.dump())) await seal(raw[0]!).write(p, text as string); expect(await leave({ from: seal(raw[0]!), to: seal(raw[1]!), where: WHERE, ledger: new Book(), log, signal, onProgress: () => {} })).toMatchObject({ outcome: "done" });
    const both = () => new Reach(seal(raw[1]!), { ...WHERE, open: () => seal(raw[0]!) }); expect(await (await both().read(long))!.text()).toBe("tệp dài tên"); expect([...raw[1]!.all_.keys()].some((p) => p.includes("noi-luu") || p.includes("nhom"))).toBe(false);
    const out = new Disk(); expect(await move({ from: both(), to: out, ledger: new Book(), log, signal, onProgress: () => {}, whole: true })).toMatchObject({ outcome: "done", failed: [] }); expect(out.dump()).toEqual(old.dump());
  });

  it("bản sao không bao giờ nhận file chỉ chỗ, kể cả khi chép đi chép lại", async () => { await copyOver(); await copyOver(); expect([...old.all_.keys()].filter((p) => p.startsWith("_"))).toEqual([]); });
});
