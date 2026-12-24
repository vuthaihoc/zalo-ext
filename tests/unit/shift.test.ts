/** Việc giữa các nơi đã nối: chép một lần, đặt kho chính, đổi vai, thay bản sao. Chạy đúng đường mà giao diện dùng: xem phải làm gì (roles.ts) rồi làm (shift.ts) */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asCopy, asMain, mustKeep, sendTo } from "../../src/app/roles.ts";
import type { ConversationInfo, DayFile } from "../../src/core/types.ts";
import { conversationDirs } from "../../src/engine/archive.ts";
import { mirror } from "../../src/engine/mirror.ts";
import { shift, type Nook, type ShiftDeps } from "../../src/engine/shift.ts";
import { openArchive, type Saved } from "../../src/library/library.ts";
import type { Around, Conn, Plan } from "../../src/storage/place.ts";
import { AWAY, CLEANED, loadBeyond, Reach } from "../../src/storage/reach.ts";
import { StoreError } from "../../src/storage/store.ts";
import { Book, Disk, photo, say, ts, World } from "./kit.ts";

const ROOT = "999/conversations/g_1__nhom/", INFO = `${ROOT}info.json`, dayOf = (d: string, root = ROOT) => `${root}2026/${d}.json`;
const [D1, D2, D3, NEXT] = ["2026-12-01", "2026-12-21", "2026-12-22", "2026-12-23"];
vi.stubGlobal("__DRIVE__", true);

/** Các nơi đã nối, mỗi nơi một kho S3 giả ở bucket riêng */
let disks: Map<string, Disk>, h: Around, books: Map<string, Book>, logs: string[], stop: AbortController, w: World;
const conn = (id: string, prefix = "", bucket = id): Conn => ({ id, at: 0, spot: { kind: "s3", config: { endpoint: "https://s3.example.com", region: "", bucket, prefix, accessKeyId: "k", secretAccessKey: "s" } } });
const place = (id: string) => `s3:https://s3.example.com/${id}`;
const add = (id: string, disk = new Disk(), c = conn(id)) => { disks.set(id, disk); h.list.push(c); return disk; };
const at = (id: string) => h.list.find((c) => c.id === id)!, open = (c: Conn) => disks.get(c.id)!;
const nook = (c: Conn | null): Nook | null => c && { id: c.id, place: place(c.id), label: `S3 ${c.id}`, open: () => open(c) };
const roles = () => [h.main?.id ?? null, h.copy?.id ?? null];
const book = async (a: { id: string }, b: { id: string }) => { const k = `${a.id}>${b.id}`; if (!books.has(k)) books.set(k, new Book()); return books.get(k)!; };
async function run(plan: Plan, over: Partial<ShiftDeps> = {}) {
  const to = at(plan.to), ask = plan.do === "main" ? await asMain(h, to, open) : null;
  return shift({
    plan, main: nook(h.main), copy: nook(h.copy), to: nook(to)!, ...("from" in plan && { from: nook(at(plan.from))! }), find: (p) => nook(h.list.find((c) => place(c.id) === p) ?? null),
    stay: ask?.way === "ask" && !!ask.second, book, log: (e, d) => void logs.push(JSON.stringify([e, d])), signal: stop.signal, onProgress: () => {}, now: () => ts(D3, "13:00"),
    assign: async (r) => { if (r.main) h.main = at(r.main); if (r.copy !== undefined) h.copy = r.copy ? at(r.copy) : null; }, ...over,
  });
}
/** Lượt chép bản sao hằng ngày */
const daily = async () => mirror({ from: open(h.main!), to: open(h.copy!), ledger: await book(h.main!, h.copy!), back: { store: open(h.main!), alone: (fn) => fn() }, log: () => {}, signal: stop.signal, onProgress: () => {} });
const read = <T>(s: Disk, p: string) => JSON.parse(s.get(p)!) as T, ids = (s: Disk, d: string, root = ROOT) => read<DayFile>(s, dayOf(d, root)).messages.map((m) => m.cliMsgId).join();
const plain = (s: Disk) => Object.fromEntries(Object.entries(s.dump()).filter(([p]) => !/^(_index|_logs)\//.test(p)));
/** Lập một bản backup: mỗi ngày một lượt chạy */
async function fill(s: Disk, name: string, days: Record<string, Parameters<typeof say>[0][]>, pics: number[] = []) {
  w = new World(); w.store = s as never; w.convs = [w.group("1", ts(D3, "12:00"), name)];
  w.local = { g1: Object.entries(days).flatMap(([d, l]) => l.map((n, i) => (pics.includes(n) ? photo : say)(n, ts(d, `1${i}:00`)))) };
  for (const d of Object.keys(days).sort()) { w.now = ts(d, "20:30"); w.convs[0]!.last = null; expect(await w.run("today", {})).toMatchObject({ outcome: "done", errors: [] }); }
  s.writes = []; s.reads = [];
}
/** Thư viện mở kho chính, đọc xuyên sang bản sao */
const library = async () => { const cache = new Map<string, Saved>(), c = h.copy; return openArchive(new Reach(open(h.main!), c && { id: place(c.id), label: "", open: () => open(c) }), "999", { get: async (k) => cache.get(k), put: async (k, v) => void cache.set(k, v as Saved) }, () => {}); };
const seen = async () => { const a = await library(); return a.convs.map((c) => [...c.days].map(([d, rows]) => `${d}:${rows.length}`).join()); };

beforeEach(async () => {
  disks = new Map(); h = { list: [], main: null, copy: null, plan: null }; books = new Map(); logs = []; stop = new AbortController();
  await fill(add("cu"), "Nhóm", { [D1]: [1, 2], [D2]: [3], [D3]: [4] }, [2, 4]);
  h.main = at("cu"); h.list.forEach((c) => c);
  add("moi");
});

describe("Đặt làm kho chính", () => {
  it("chưa có kho chính, hay kho chính còn trống: dùng luôn", async () => {
    h.main = null; expect(await asMain(h, at("cu"), open)).toEqual({ way: "now" });
    h.main = at("moi"); expect(await asMain(h, at("cu"), open)).toEqual({ way: "now" });
  });

  it("nơi mới còn trống, chép hết sang: đủ từng file, nơi cũ còn nguyên và thành bản sao, lượt chép sau không ghi lại gì", async () => {
    const before = disks.get("cu")!.dump(), ask = await asMain(h, at("moi"), open);
    expect(ask).toMatchObject({ way: "ask", same: false, leave: { id: "cu" }, second: { id: "cu" }, from: { id: "cu" } });
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "done", changed: "main", second: "S3 cu", failed: [] });
    expect(roles()).toEqual(["moi", "cu"]); expect(plain(disks.get("moi")!)).toEqual(plain(disks.get("cu")!)); expect(disks.get("cu")!.dump()).toEqual(before);
    disks.get("cu")!.writes = []; disks.get("cu")!.reads = [];
    expect(await daily()).toMatchObject({ outcome: "done", failed: [], held: 0 }); expect(disks.get("cu")!.writes).toEqual([]); expect(disks.get("cu")!.reads.length).toBeLessThanOrEqual(3); // chỉ mở thử
  });

  it("để nguyên tin cũ: chỉ mang phần khung, Thư viện vẫn thấy đủ, và nơi cũ thành bản sao", async () => {
    expect(await run({ do: "main", to: "moi", old: "leave" })).toMatchObject({ outcome: "done", stage: "leave", files: 1, changed: "main", second: "S3 cu" });
    const moi = disks.get("moi")!; expect([...moi.all_.keys()].filter((p) => /\/\d{4}\/|\/media\//.test(p))).toEqual([]); expect((await loadBeyond(moi)).where).toEqual({ id: place("cu"), label: "S3 cu" });
    const a = await library(); expect(a.convs[0]!.info.totals.messages).toBe(4); expect(await (await a.store.read(dayOf(D1)))!.text()).toBe(disks.get("cu")!.get(dayOf(D1)));
    disks.get("cu")!.writes = []; expect(await daily()).toMatchObject({ outcome: "done", failed: [] }); expect(disks.get("cu")!.writes).toEqual([]);
  });

  it("nơi mới đã có backup của cùng tài khoản, chép hết sang: gộp, không mất tin nào của bên nào", async () => {
    await fill(disks.get("moi")!, "Nhóm", { "2026-11-30": [90], [D2]: [3, 5] });
    expect(await asMain(h, at("moi"), open)).toMatchObject({ way: "ask", same: true });
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "done", failed: [] });
    const moi = disks.get("moi")!; expect([ids(moi, "2026-11-30"), ids(moi, D1), ids(moi, D2), ids(moi, D3)]).toEqual(["90", "1,2", "3,5", "4"]);
    expect(await seen()).toEqual([`2026-11-30:1,${D1}:2,${D2}:2,${D3}:1`]);
    expect(await daily()).toMatchObject({ outcome: "done", failed: [], left: 0 }); expect(plain(disks.get("cu")!)).toEqual(plain(moi));
  });

  it("nơi mới đã có backup, để nguyên tin cũ: chỉ những ngày cả hai cùng có mới được gộp, không kéo ngày nào khác về", async () => {
    await fill(disks.get("moi")!, "Nhóm", { "2026-11-30": [90], [D2]: [3, 5] });
    expect(await run({ do: "main", to: "moi", old: "leave" })).toMatchObject({ outcome: "done", second: "S3 cu" });
    const moi = disks.get("moi")!; expect(ids(moi, D2)).toBe("3,5"); expect(moi.get(dayOf(D1))).toBeUndefined(); expect(read<ConversationInfo>(moi, INFO)).toMatchObject({ totals: { messages: 6, days: 4 } });
    const r = new Reach(moi, { id: place("cu"), label: "", open: () => disks.get("cu")! }); expect(JSON.parse(await (await r.read(dayOf(D1)))!.text()).messages.length).toBe(2);
    expect(await daily()).toMatchObject({ outcome: "done", failed: [], left: 0 });
    for (const [p, text] of Object.entries(plain(moi))) expect(disks.get("cu")!.get(p), p).toBe(text); expect(ids(disks.get("cu")!, D1)).toBe("1,2");
    // Làm lại lần nữa thì không đổi gì
    moi.writes = []; h.main = at("cu"); h.copy = null; await run({ do: "main", to: "moi", old: "leave" }); expect(moi.writes.filter((p) => !p.startsWith("_index"))).toEqual([]);
  });

  it.each(["all", "leave"] as const)("nhóm đã đổi tên giữa hai bản backup (%s): dồn về một thư mục, Thư viện thấy đủ trong một cuộc", async (old) => {
    await fill(disks.get("moi")!, "Tên cũ của nhóm", { "2026-11-30": [90, 91], [D2]: [5] }, [91]);
    expect(await conversationDirs(disks.get("moi")!, "999/")).toEqual(new Map([["g_1", "g_1__ten-cu-cua-nhom"]]));
    expect(await run({ do: "main", to: "moi", old })).toMatchObject({ outcome: "done", failed: [] });
    const moi = disks.get("moi")!; expect(await conversationDirs(moi, "999/")).toEqual(new Map([["g_1", "g_1__nhom"]])); expect([ids(moi, "2026-11-30"), ids(moi, D2)]).toEqual(["90,91", "3,5"]);
    expect(read<ConversationInfo>(moi, INFO).totals).toMatchObject({ messages: 7, days: 4 }); expect(read<ConversationInfo>(moi, "999/conversations/g_1__ten-cu-cua-nhom/info.json").joined).toBe("g_1__nhom");
    const a = await library(); expect(a.convs.length).toBe(1); expect(a.broken).toEqual([]); expect(a.convs[0]!.days.size).toBe(4);
    expect(await daily()).toMatchObject({ outcome: "done", failed: [], left: 0 }); expect(ids(disks.get("cu")!, "2026-11-30")).toBe("90,91"); expect(ids(disks.get("cu")!, D2)).toBe("3,5");
  });

  it("đang có bản sao khác: nó vẫn là bản sao, kho chính cũ ở lại danh sách; lượt chép sau không đọc lại từ đầu", async () => {
    add("sao"); h.copy = at("sao"); await daily();
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "done", second: "S3 sao" }); expect(roles()).toEqual(["moi", "sao"]); expect(h.list.map((c) => c.id)).toContain("cu");
    const sao = disks.get("sao")!; sao.writes = []; sao.reads = []; expect(await daily()).toMatchObject({ outcome: "done", failed: [] }); expect(sao.writes).toEqual([]); expect(sao.reads.length).toBeLessThanOrEqual(3);
  });

  it("đang có bản sao khác, để nguyên tin cũ: chép nốt phần mới sang bản sao rồi đọc tin cũ từ đó", async () => {
    add("sao"); h.copy = at("sao");
    expect(await run({ do: "main", to: "moi", old: "leave" })).toMatchObject({ outcome: "done", second: "S3 sao" });
    expect(plain(disks.get("sao")!)).toEqual(plain(disks.get("cu")!)); expect((await loadBeyond(disks.get("moi")!)).where!.id).toBe(place("sao")); expect(roles()).toEqual(["moi", "sao"]);
  });

  it("kho chính chỉ giữ phần mới: chép hết thì lấy từ bản sao cho đủ; để nguyên thì phần cũ vẫn ở bản sao", async () => {
    await run({ do: "main", to: "moi", old: "leave" }); add("ba"); // moi: phần mới, cu: bản sao giữ phần cũ
    w.store = new Reach(disks.get("moi")!, { id: place("cu"), label: "", open: () => disks.get("cu")! }) as never; w.now = ts(NEXT, "12:00"); w.convs[0]!.last = null; w.local.g1!.push(say(7, ts(NEXT)));
    expect(await w.run("today", {})).toMatchObject({ outcome: "done", errors: [] });
    expect(await asMain(h, at("ba"), open)).toMatchObject({ way: "ask", from: { id: "cu" }, leave: { id: "cu" } });
    expect(await run({ do: "main", to: "ba", old: "leave" })).toMatchObject({ outcome: "done" }); expect(roles()).toEqual(["ba", "cu"]); expect((await loadBeyond(disks.get("ba")!)).where!.id).toBe(place("cu"));
    expect(ids(disks.get("cu")!, NEXT)).toBe("7"); expect(read<ConversationInfo>(disks.get("ba")!, INFO).totals.messages).toBe(5);
    h.main = at("moi"); add("tu");
    expect(await run({ do: "main", to: "tu", old: "all" })).toMatchObject({ outcome: "done", failed: [] });
    const tu = disks.get("tu")!; expect([D1, D2, D3, NEXT].map((d) => ids(tu, d))).toEqual(["1,2", "3", "4", "7"]); expect((await loadBeyond(tu)).where).toBeNull();
  });

  it("đổi đi rồi đổi lại: nơi từng để phần cũ lại vẫn dùng được, chọn chép hết thì thôi phải đọc nhờ", async () => {
    await run({ do: "main", to: "moi", old: "leave" }); // moi mỏng, cu đủ
    expect(await asMain(h, at("cu"), open)).toEqual({ way: "swap", thin: true });
    expect(await run({ do: "swap", to: "cu" })).toMatchObject({ outcome: "done", changed: "main" }); expect(roles()).toEqual(["cu", null]);
    expect(await asMain(h, at("moi"), open)).toMatchObject({ way: "ask", same: true, leave: { id: "cu" } });
    expect(await run({ do: "main", to: "moi", old: "leave" })).toMatchObject({ outcome: "done" }); expect(roles()).toEqual(["moi", "cu"]); expect(disks.get("moi")!.get(dayOf(D1))).toBeUndefined();
    await run({ do: "swap", to: "cu" });
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "done", whole: true }); expect((await loadBeyond(disks.get("moi")!)).where).toBeNull(); expect(ids(disks.get("moi")!, D1)).toBe("1,2");
  });

  it("dừng giữa chừng thì vai trò vẫn như cũ; chạy lại chỉ chép phần còn thiếu", async () => {
    const moi = disks.get("moi")!; let n = 0; moi.before = () => { if (++n === 4) stop.abort(); };
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "stopped" }); expect(roles()).toEqual(["cu", null]);
    const had = moi.all_.size; moi.before = () => {}; moi.writes = []; stop = new AbortController();
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "done" }); expect(roles()).toEqual(["moi", "cu"]); expect(moi.writes.length).toBeLessThanOrEqual(Object.keys(plain(disks.get("cu")!)).length - had + 6);
  });

  it("một file không chép được: chưa đổi, nói tên file; người dùng bảo cứ đổi thì mới đổi", async () => {
    const pic = [...disks.get("cu")!.all_.keys()].find((p) => p.includes("/media/"))!; disks.get("moi")!.before = (p) => { if (p === pic) throw new StoreError("blocked", "Chrome chặn file này."); };
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "done", failed: [{ path: pic }], stage: "send" }); expect(roles()).toEqual(["cu", null]);
    expect(await run({ do: "main", to: "moi", old: "all" }, { anyway: true })).toMatchObject({ outcome: "done", changed: "main" }); expect(roles()).toEqual(["moi", "cu"]);
    expect(logs.join()).not.toMatch(/__nhom__|Nhóm/);
  });

  it("mất mạng giữa chừng: nói rõ là nơi nào, vai trò vẫn như cũ", async () => {
    disks.get("moi")!.before = () => { throw new StoreError("network", "Mất mạng."); };
    expect(await run({ do: "main", to: "moi", old: "all" })).toMatchObject({ outcome: "failed", error: { code: "network", message: "S3 moi: Mất mạng." } }); expect(roles()).toEqual(["cu", null]);
    expect(await run({ do: "main", to: "moi", old: "leave" })).toMatchObject({ outcome: "failed" }); expect(roles()).toEqual(["cu", null]);
  });

  it("không vào được kho chính cũ thì chỉ có thể dùng luôn; phần cũ nằm ở nơi thứ ba thì bắt lấy về trước", async () => {
    disks.get("cu")!.onRead = () => { throw new StoreError("network", "Mất mạng."); }; disks.get("cu")!.list = async () => { throw new StoreError("network", "Mất mạng."); };
    expect(await asMain(h, at("moi"), open)).toEqual({ way: "only", lost: "Mất mạng." });
    disks.get("cu")!.onRead = () => {}; delete (disks.get("cu") as Partial<Disk>).list;
    disks.get("moi")!.set(AWAY, JSON.stringify({ ready: true, where: { id: place("xa"), label: "S3 xa" }, accounts: {} }));
    expect(await asMain(h, at("moi"), open)).toMatchObject({ way: "no", why: expect.stringContaining("S3 xa") }); expect(await asCopy(h, at("moi"), open)).toMatchObject({ way: "no", why: expect.stringContaining("S3 xa") });
  });

  it("nơi mới nằm lọt trong dữ liệu của kho kia thì không cho; nằm cạnh trong cùng bucket thì được, nhưng không làm bản sao của nhau", async () => {
    add("trong", new Disk(), conn("trong", "999/", "cu")); expect(await asMain(h, at("trong"), open)).toMatchObject({ way: "no" });
    add("canh", new Disk(), conn("canh", "ma-hoa/", "cu")); expect(await asMain(h, at("canh"), open)).toMatchObject({ way: "ask", leave: null, second: null });
    expect(await asCopy(h, at("canh"), open)).toMatchObject({ way: "no" }); expect((await sendTo(h, at("cu"))).map((c) => c.id)).toEqual(["moi", "canh"]);
  });
});

describe("Đổi vai với bản sao", () => {
  it("chép nốt phần mới rồi đổi chỗ, hai bên giống hệt, lượt sau không ghi lại gì", async () => {
    h.copy = at("moi"); await daily(); disks.get("cu")!.set(dayOf(D3), disks.get("cu")!.get(dayOf(D3))!.replace("tin 4", "tin bốn sửa"));
    expect(await asMain(h, at("moi"), open)).toEqual({ way: "swap", thin: false });
    expect(await run({ do: "swap", to: "moi" })).toMatchObject({ outcome: "done", changed: "main", second: "S3 cu" }); expect(roles()).toEqual(["moi", "cu"]); expect(plain(disks.get("moi")!)).toEqual(plain(disks.get("cu")!));
    const cu = disks.get("cu")!; cu.writes = []; cu.reads = []; expect(await daily()).toMatchObject({ outcome: "done", failed: [] }); expect(cu.writes).toEqual([]); expect(cu.reads.length).toBeLessThanOrEqual(3);
  });

  it("bản sao từng là một bản backup riêng với tên nhóm khác: đổi vai xong vẫn thấy đủ", async () => {
    await fill(disks.get("moi")!, "Tên cũ", { "2026-11-30": [90] }); h.copy = at("moi"); await daily();
    await run({ do: "swap", to: "moi" }); expect(await seen()).toEqual([`2026-11-30:1,${D1}:2,${D2}:1,${D3}:1`]);
  });

  it("không đọc được kho chính cũ thì dùng luôn bản sao", async () => {
    h.copy = at("moi"); await daily(); disks.get("cu")!.list = async () => { throw new StoreError("missing", "Không thấy thư mục."); };
    expect(await asMain(h, at("moi"), open)).toEqual({ way: "only", lost: "Không thấy thư mục." });
  });
});

describe("Đặt làm bản sao", () => {
  it("chưa có thì đặt luôn; đang có nơi khác thì hỏi thay", async () => {
    expect(await asCopy(h, at("moi"), open)).toEqual({ way: "now", point: false });
    add("sao"); h.copy = at("sao"); expect(await asCopy(h, at("moi"), open)).toEqual({ way: "replace", point: false }); expect(await mustKeep(h, at("sao"), open)).toBeNull(); expect(await mustKeep(h, at("cu"), open)).toContain("kho chính");
  });

  it("bản sao đang giữ phần cũ: không gỡ được, thay thì chép phần đó sang nơi mới trước", async () => {
    await run({ do: "main", to: "moi", old: "leave" }); add("ba");
    expect(await mustKeep(h, at("cu"), open)).toContain("kho chính không có"); expect(await asCopy(h, at("ba"), open)).toMatchObject({ way: "chain", from: { id: "cu" } });
    expect(await run({ do: "copy", from: "cu", to: "ba" })).toMatchObject({ outcome: "done", changed: "copy", failed: [] }); expect(roles()).toEqual(["moi", "ba"]);
    expect((await loadBeyond(disks.get("moi")!)).where).toEqual({ id: place("ba"), label: "S3 ba" }); expect(plain(disks.get("ba")!)).toEqual(plain(disks.get("cu")!));
    const a = await library(); expect(await (await a.store.read(dayOf(D1)))!.text()).toBe(disks.get("cu")!.get(dayOf(D1))); expect(await daily()).toMatchObject({ outcome: "done", failed: [] });
  });

  it("nơi mới từng được chép từ lâu, thiếu ngày sau cùng và ảnh: không nhận luôn mà chép nốt từ nơi đang giữ trước", async () => {
    const cu = disks.get("cu")!, stale = new Disk(cu.dump()); stale.all_.delete(dayOf(D3)); for (const p of [...stale.all_.keys()].filter((p) => p.includes("/media/images/"))) stale.all_.delete(p);
    const d2 = read<DayFile>(stale, dayOf(D2)); stale.set(dayOf(D2), JSON.stringify({ ...d2, messages: [] })); add("xua", stale);
    await run({ do: "main", to: "moi", old: "leave" }); expect(await asCopy(h, at("xua"), open)).toMatchObject({ way: "chain", from: { id: "cu" }, some: true });
    expect(await run({ do: "copy", from: "cu", to: "xua" })).toMatchObject({ outcome: "done", changed: "copy", failed: [] }); expect(roles()).toEqual(["moi", "xua"]);
    expect((await loadBeyond(disks.get("moi")!)).where!.id).toBe(place("xua")); expect(plain(stale)).toEqual(plain(cu));
  });

  it("nơi đang giữ không còn ở chỗ cũ: nhận nơi mới nếu nó đủ tới ngày sau cùng, thiếu thì không", async () => {
    const whole = new Disk(disks.get("cu")!.dump()), stale = new Disk(whole.dump()); stale.all_.delete(dayOf(D3)); await run({ do: "main", to: "moi", old: "leave" });
    disks.set("cu", new Disk()); add("du", whole); add("thieu", stale); // thư mục cũ đã được dời đi nên chỗ đó trống
    expect(await asCopy(h, at("du"), open)).toEqual({ way: "replace", point: true }); expect(await asCopy(h, at("thieu"), open)).toMatchObject({ way: "chain", some: true });
    h.list = h.list.filter((c) => c.id !== "cu"); h.copy = null; expect(await asCopy(h, at("thieu"), open)).toMatchObject({ way: "no", why: expect.stringContaining("S3 cu") });
  });

  it("đúng nơi giữ phần cũ nhưng đã đổi địa chỉ thì nhận ra", async () => {
    await run({ do: "main", to: "moi", old: "leave" }); add("nha", disks.get("cu")!); h.list = h.list.filter((c) => c.id !== "cu"); h.copy = null;
    expect(await asCopy(h, at("nha"), open)).toEqual({ way: "now", point: true }); add("la"); expect(await asCopy(h, at("la"), open)).toMatchObject({ way: "no", why: expect.stringContaining("S3 cu") });
  });
});

describe("Chép sang", () => {
  it("nơi nhận giữ nguyên thứ đang có, nơi chép ra không đổi, vai trò không đổi", async () => {
    await fill(disks.get("moi")!, "Nhóm", { "2026-11-30": [90], [D2]: [3, 5] }); const before = disks.get("cu")!.dump();
    expect(await run({ do: "send", from: "cu", to: "moi" })).toMatchObject({ outcome: "done", failed: [] }); expect(roles()).toEqual(["cu", null]); expect(disks.get("cu")!.dump()).toEqual(before);
    const moi = disks.get("moi")!; expect([ids(moi, "2026-11-30"), ids(moi, D1), ids(moi, D2)]).toEqual(["90", "1,2", "3,5"]);
    moi.writes = []; expect(await run({ do: "send", from: "cu", to: "moi" })).toMatchObject({ outcome: "done" }); expect(moi.writes).toEqual([]);
  });

  it("từ kho chính chỉ giữ phần mới: ra đủ cả phần cũ, và không trỏ đi đâu", async () => {
    await run({ do: "main", to: "moi", old: "leave" }); add("ra");
    expect(await run({ do: "send", from: "moi", to: "ra" })).toMatchObject({ outcome: "done", failed: [] }); expect(plain(disks.get("ra")!)).toEqual(plain(disks.get("cu")!)); expect([...disks.get("ra")!.all_.keys()].filter((p) => p.startsWith("_"))).toEqual([]);
  });

  it("từ bản sao về kho chính: lấy lại ảnh đã dọn và tin đã mất, kho chính thôi phải đọc nhờ", async () => {
    h.copy = at("moi"); await daily(); const cu = disks.get("cu")!, pics = [...cu.all_.keys()].filter((p) => p.includes("/media/")), full = plain(cu);
    for (const p of pics) cu.all_.delete(p); cu.all_.delete(dayOf(D1));
    cu.set(CLEANED, JSON.stringify({ schema: "khochat/cleaned@1", where: { id: place("moi"), label: "S3 moi" }, before: D3, accounts: { 999: { files: 1, bytes: 3 } } }));
    expect(await run({ do: "send", from: "moi", to: "cu" })).toMatchObject({ outcome: "done", failed: [], whole: true }); expect(plain(cu)).toEqual(full); expect((await loadBeyond(cu)).where).toBeNull();
    expect(await mustKeep(h, at("moi"), open)).toBeNull();
  });

  it("ảnh đại diện và nhãn dán của hai bên gộp vào nhau", async () => {
    const face = (...l: string[]) => JSON.stringify({ people: Object.fromEntries(l.map((x) => [x, { src: x, path: `media/avatars/${x}.jpg` }])), groups: {} }), mark = (...l: string[]) => JSON.stringify({ stickers: Object.fromEntries(l.map((x) => [x, { path: `media/stickers/${x}.webp` }])) });
    const cu = disks.get("cu")!, moi = disks.get("moi")!; await run({ do: "send", from: "cu", to: "moi" });
    for (const [s, l] of [[cu, ["a", "b"]], [moi, ["b", "c"]]] as const) { s.set("999/avatars.json", face(...l)); s.set("999/stickers.json", mark(...l)); for (const x of l) { s.set(`999/media/avatars/${x}.jpg`, x); s.set(`999/media/stickers/${x}.webp`, x); } }
    h.copy = at("moi"); expect(await daily()).toMatchObject({ outcome: "done", failed: [], left: 0 });
    for (const s of [cu, moi]) { expect(Object.keys(read<{ people: object }>(s, "999/avatars.json").people).sort()).toEqual(["a", "b", "c"]); expect(Object.keys(read<{ stickers: object }>(s, "999/stickers.json").stickers).sort()).toEqual(["a", "b", "c"]); expect(s.get("999/media/avatars/c.jpg")).toBe("c"); }
    expect(plain(moi)).toEqual(plain(cu));
  });
});
