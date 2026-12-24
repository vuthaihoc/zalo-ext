/** Bật, mở và đổi mật khẩu kho mã hoá, chạy trên Google Drive giả qua đúng đường mà giao diện dùng */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DayFile } from "../../src/core/types.ts";
import { mirror } from "../../src/engine/mirror.ts";
import type { KeyFile, Seal } from "../../src/seal/key.ts";
import { KEY_FILE, lockCode, newSeal, unlockCode } from "../../src/seal/key.ts";
import { keysFrom, keysOf } from "../../src/seal/rclone.ts";
import { DriveStore, newKnown } from "../../src/storage/drive.ts";
import { plainPaths, SealedStore } from "../../src/storage/sealed.ts";
import { fakeDb } from "./fake-db.ts";
import { FakeDrive } from "./fake-drive.ts";
import { Book, Disk, say, ts, World } from "./kit.ts";
import { CODE, LIGHT, OTHER } from "./seal-kit.ts";

const FOLDER = "application/vnd.google-apps.folder", PASSWORD = "mèo vàng uống trà đá";
let g: FakeDrive, seal: Seal, other: Seal, said: unknown[];
beforeAll(async () => { [seal, other] = await Promise.all([newSeal(CODE, PASSWORD, undefined, LIGHT), newSeal(OTHER, "sông núi biển trời", undefined, LIGHT)]); });
beforeEach(() => { g = new FakeDrive(); g.live.add("c1"); said = []; vi.stubGlobal("fetch", g.fetch); vi.stubGlobal("__DRIVE__", true); });
afterEach(() => { vi.unstubAllGlobals(); });

/** Một máy có bộ nhớ riêng, cùng dùng một Drive */
async function machine(kv = new Map<string, unknown>()) {
  const world = () => {
    vi.stubGlobal("indexedDB", fakeDb(kv));
    vi.stubGlobal("chrome", { identity: { getAuthToken: async () => ({ token: "c1" }), removeCachedAuthToken: async () => {}, getProfileUserInfo: async () => ({ email: "thu@example.com" }) }, runtime: { id: "abcdef", getManifest: () => ({ oauth2: { client_id: "x" } }) }, storage: { local: { set: async (x: unknown) => void said.push(x) } } });
  };
  world(); vi.resetModules();
  return { kv, on: world, ...(await import("../../src/storage/place.ts")) };
}
const connect = async (m: Awaited<ReturnType<typeof machine>>, path: string, on: boolean) => { const { config, found } = await m.connectDrive({ by: "chrome" }, path, on); return { spot: { kind: "drive" as const, config }, found }; };
const names = () => [...g.items.values()].map((f) => f.name);
const inside = (path: string) => g.inside(g.get(path)!.id).map((f) => f.name);

describe("Bật mã hoá cho một nơi lưu", () => {
  it("chỗ mới: tên và nội dung trên Drive không đọc được; khoá chỉ nằm trong IndexedDB", async () => {
    const m = await machine(), { spot, found } = await connect(m, "ZaloKeep", true);
    expect(found).toEqual({ accounts: 0, lock: null, strange: [], sub: false }); expect(spot.config.path).toBe("ZaloKeep"); expect(await m.keyFor(found)).toBeNull();
    const ready = await m.sealSpot(spot, seal); expect(ready.accounts).toBe(0);
    await m.useSpot(ready.spot);
    const place = (await m.loadPlace())!;
    expect(place).toMatchObject({ sealed: true, id: `drive:${spot.config.rootId}#${seal.file.id}` });
    await place.open().write("999/conversations/g_1__nhom/info.json", '{"name":"Nhóm"}');
    expect(inside("ZaloKeep").filter((n) => n.startsWith("_")).sort()).toEqual(["_khochat.json", KEY_FILE].sort());
    expect(names().join()).not.toMatch(/999|conversations|nhom|info/);
    expect(JSON.parse(g.text(`ZaloKeep/${KEY_FILE}`)!)).toEqual(seal.file);
    // Mã chạy trong trang Zalo đọc được chrome.storage, nên khoá không bao giờ được nằm ở đó hay trên Drive
    const outside = JSON.stringify(said) + [...g.items.values()].map((f) => new TextDecoder().decode(f.data)).join();
    for (const secret of [CODE, CODE.match(/.{4}/g)!.join("-"), PASSWORD]) expect(outside).not.toContain(secret);
    expect(await m.loadOld()).toBeNull();
  });

  it("chỗ đang có bản thường: bản mã hoá nằm trong thư mục con, kể cả khi thư mục đã bị kéo đi; nhắc bản cũ tới khi quay về", async () => {
    const m = await machine(), plain = await connect(m, "ZaloKeep", false);
    await m.useSpot(plain.spot); await (await m.loadPlace())!.open().write("999/backup.json", "{}");
    g.put("rieng", { name: "Riêng", mimeType: FOLDER }); g.put(plain.spot.config.rootId, { parents: ["rieng"] });
    const { spot, found } = await connect(m, "ZaloKeep", true);
    expect(spot.config.path).toBe("ZaloKeep/ma-hoa"); expect(found.accounts).toBe(0); expect(g.get("Riêng/ZaloKeep/ma-hoa")!.id).toBe(spot.config.rootId);
    await m.useSpot((await m.sealSpot(spot, seal)).spot);
    expect(await m.loadOld()).toEqual(plain.spot);
    expect((await m.loadPlace())!.sealed).toBe(true);
    // Lần sau điền chỗ cũ, có tích hay không, đều biết còn bản thường ở đó
    expect((await connect(m, "ZaloKeep", false)).found).toMatchObject({ accounts: 1, sub: true });
    await m.useSpot(plain.spot);
    expect(await m.loadOld()).toBeNull(); expect(await m.loadSpot()).toEqual(plain.spot); expect((await m.loadPlace())!.sealed).toBe(false);
    expect((await m.loadKept()).map((k) => k.code)).toEqual([CODE]); // vẫn giữ khoá, vì bản mã hoá còn đó
  });
});

describe("Mở kho mã hoá có sẵn", () => {
  const filled = async () => { const m = await machine(), { spot } = await connect(m, "ZaloKeep", true), r = await m.sealSpot(spot, seal); await m.useSpot(r.spot); await (await m.loadPlace())!.open().write("999/backup.json", '{"a":1}'); return m; };

  it("máy khác: không tích ô mã hoá vẫn nhận ra, mở bằng mật khẩu hay mã khôi phục, lần sau không hỏi", async () => {
    await filled();
    const b = await machine(), { spot, found } = await connect(b, "ZaloKeep", false);
    expect(found).toMatchObject({ accounts: 0, lock: seal.file }); expect(await b.keyFor(found)).toBeNull();
    await expect(unlockCode(found.lock!, "sai mật khẩu rồi nhé")).rejects.toMatchObject({ code: "key" });
    for (const typed of [PASSWORD, "k7mf-2q9x-t4wb-8n3h-rc6v-j5yp-dg3j"]) {
      const { code, keys } = await unlockCode(found.lock!, typed), r = await b.sealSpot(spot, { code, raw: keys.raw, file: found.lock! });
      expect(r.accounts).toBe(1); await b.useSpot(r.spot);
    }
    expect(await (await (await b.loadPlace())!.open().read("999/backup.json"))!.text()).toBe('{"a":1}');
    const again = await machine(b.kv);
    expect((await again.keyFor((await connect(again, "ZaloKeep", false)).found))?.code).toBe(CODE);
  });

  it("bản thường đã xoá, chỉ còn thư mục con: máy khác điền chỗ cũ vẫn tìm ra", async () => {
    const a = await machine(), plain = await connect(a, "ZaloKeep", false);
    await a.useSpot(plain.spot); await (await a.loadPlace())!.open().write("999/backup.json", "{}");
    const { spot } = await connect(a, "ZaloKeep", true); await a.sealSpot(spot, seal);
    g.put(g.get("ZaloKeep/999")!.id, { trashed: true });
    const b = await connect(await machine(), "ZaloKeep", false);
    expect(b.spot.config.rootId).toBe(spot.config.rootId); expect(b.found.lock).toEqual(seal.file);
  });

  it("mất file khoá: máy đang giữ khoá tự nhận ra và ghi lại; khoá khác thì không", async () => {
    const m = await filled(), id = g.get(`ZaloKeep/${KEY_FILE}`)!.id;
    g.put(id, { trashed: true });
    const { spot, found } = await connect(m, "ZaloKeep", true);
    expect(found.lock).toBeNull(); expect(found.strange).toHaveLength(1);
    const b = await machine(); expect(await b.keyFor(found)).toBeNull(); await expect(b.sealSpot(spot, other)).rejects.toMatchObject({ code: "key" });
    expect(g.get(`ZaloKeep/${KEY_FILE}`)).toBeUndefined();
    m.on(); expect((await m.sealSpot(spot, (await m.keyFor(found))!)).accounts).toBe(1);
    expect(JSON.parse(g.text(`ZaloKeep/${KEY_FILE}`)!)).toEqual(seal.file);
  });

  it("đổi mật khẩu: chỉ file khoá đổi, mật khẩu cũ hết tác dụng, mã khôi phục vẫn dùng được, máy kia tự biết", async () => {
    const m = await filled(), b = await machine(), there = await connect(b, "ZaloKeep", false);
    await b.useSpot((await b.sealSpot(there.spot, { ...seal, file: there.found.lock! })).spot);
    const before = new Map([...g.items].map(([id, f]) => [id, f.data]));
    m.on(); await m.changePassword("bốn mùa hoa nở quanh năm", seal.file.id);
    expect([...g.items].filter(([id, f]) => f.data !== before.get(id)).map(([, f]) => f.name)).toEqual([KEY_FILE]);
    const now = JSON.parse(g.text(`ZaloKeep/${KEY_FILE}`)!) as KeyFile;
    await expect(unlockCode(now, PASSWORD)).rejects.toMatchObject({ code: "key" });
    expect((await unlockCode(now, "bốn mùa hoa nở quanh năm")).code).toBe(CODE); expect((await unlockCode(now, CODE)).code).toBe(CODE);
    expect((await m.loadSpot())!.seal!.file).toEqual(now); expect((await m.loadKept())[0]!.file).toEqual(now);
    b.on(); expect(await (await b.loadPlace())!.open().list("")).toEqual(["999"]);
    await vi.waitFor(async () => { expect((await b.loadSpot())!.seal!.file).toEqual(now); expect((await b.loadKept())[0]!.file).toEqual(now); });
    await expect(m.changePassword("123456789012", seal.file.id)).rejects.toMatchObject({ code: "key" });
  }, 40_000);

  it("file khoá mới phải của đúng kho này", async () => {
    const store = new SealedStore(new DriveStore("root", async () => "c1"), keysFrom(seal.raw), seal.file);
    await expect(store.relock(other.file)).rejects.toMatchObject({ code: "key" });
    await expect(store.relock(await lockCode(CODE, PASSWORD, 63, LIGHT))).rejects.toMatchObject({ code: "key" });
  });
});

describe("Kho chính và bản sao", () => {
  /** Kho chính để thường ở Chinh, bản sao mã hoá ở Sao */
  const pair = async (sealMain = false) => {
    const m = await machine(), a = await connect(m, "Chinh", sealMain), main = sealMain ? (await m.sealSpot(a.spot, seal)).spot : a.spot;
    await m.useSpot(main);
    const copy = (await m.sealSpot((await connect(m, "Sao", true)).spot, seal)).spot;
    await m.useCopy(copy);
    return { m, main, copy };
  };

  it("bản sao mã hoá, kho chính vẫn để thường; nơi lưu và khoá không lọt ra chrome.storage", async () => {
    const { m, main, copy } = await pair();
    expect(await m.loadSpot()).toEqual(main); expect((await m.loadPlace())!.sealed).toBe(false);
    expect(await m.loadCopy()).toEqual(copy); expect(m.placeOf(copy)).toMatchObject({ sealed: true, account: "thu@example.com" });
    expect(JSON.stringify(said)).not.toMatch(new RegExp(`${CODE}|thu@example.com|${g.get("Sao")!.id}`));
    expect(await m.tooClose(main, copy)).toBe(false); expect(await m.tooClose(copy, { ...copy, seal: undefined })).toBe(true);
    await m.dropCopy(); expect(await m.loadCopy()).toBeNull(); expect(await m.loadSpot()).toEqual(main); expect((await m.loadKept()).map((k) => k.code)).toEqual([CODE]);
  });

  it("chỗ bản sao đang có bản thường: bản mã hoá vào thư mục con, và nhắc xoá bản thường đó", async () => {
    const m = await machine(), old = await connect(m, "Sao", false);
    await m.placeOf(old.spot).open().write("999/backup.json", "{}");
    await m.useSpot((await connect(m, "Chinh", false)).spot);
    const got = await m.connectDrive({ by: "chrome" }, "Sao", true);
    expect(got.config.path).toBe("Sao/ma-hoa"); expect(got.above).toEqual(old.spot.config);
    await m.useCopy((await m.sealSpot({ kind: "drive", config: got.config, above: { kind: "drive", config: got.above! } }, seal)).spot);
    expect(await m.loadCopy()).not.toHaveProperty("above");
    expect(await m.loadOld()).toEqual(old.spot);
    expect((await m.connectDrive({ by: "chrome" }, "Khac", true)).above).toBeUndefined();
  });

  it("dùng bản sao làm kho chính thì nó thôi là bản sao; đổi một trong hai nơi thì bỏ sổ chép cũ", async () => {
    const { m, main, copy } = await pair();
    await m.savePair("cặp cũ"); await m.useSpot(main); await m.useCopy(copy); expect(await m.loadPair()).toBe("cặp cũ");
    await m.useCopy((await connect(m, "Sao khác", false)).spot); expect(await m.loadPair()).toBeUndefined();
    await m.useCopy(copy); await m.savePair("cặp cũ"); await m.useSpot(copy);
    expect(await m.loadCopy()).toBeNull(); expect(await m.loadPair()).toBeUndefined(); expect(await m.loadSpot()).toEqual(copy);
  });

  it("đổi kho chính mà giữ nơi cũ làm bản sao: một lần là xong; đang có bản sao khác thì không thay", async () => {
    const m = await machine(), old = (await connect(m, "Chinh", false)).spot, next = (await connect(m, "Moi", false)).spot;
    await m.useSpot(old); await m.saveNext({ ...next, stay: true }); await m.useSpot((await m.loadNext())!);
    expect(await m.loadSpot()).toEqual(next); expect(await m.loadCopy()).toEqual(old); expect(await m.loadNext()).toBeNull();
    await m.useSpot({ ...(await connect(m, "Khac", false)).spot, stay: true }); expect(await m.loadCopy()).toEqual(old);
    await m.dropCopy(); await m.useSpot({ ...next, stay: undefined }); expect(await m.loadCopy()).toBeNull();
  });

  it("kho chính ở Google Drive mất tin: bù lại được, hai bên giống hệt", async () => {
    const m = await machine(), { spot } = await connect(m, "Chinh", false), w = new World(), copy = new Disk(), ledger = new Book(), day = "2026-12-22", fresh = () => m.placeOf(spot).open();
    w.store = fresh() as never; w.now = ts(day, "20:00"); w.convs = [w.group("1", ts(day))]; w.local = { g1: [say(1, ts(day)), say(2, ts(day, "11:00"))] };
    await w.run("today", {});
    const go = () => mirror({ from: fresh(), to: copy, back: { store: fresh(), alone: (fn) => fn() }, ledger, log: () => {}, signal: new AbortController().signal, onProgress: () => {} });
    expect(await go()).toMatchObject({ outcome: "done", failed: [] });
    const path = [...copy.all_.keys()].find((p) => p.endsWith(`${day}.json`))!, s = fresh(), f = JSON.parse(await (await s.read(path))!.text()) as DayFile; await s.write(path, JSON.stringify({ ...f, messages: f.messages.slice(1) }));
    expect(await go()).toMatchObject({ outcome: "done", failed: [], mended: 1, held: 0 });
    const main = fresh(), all = (await main.files("999")).map((x) => x.path); expect(all.length).toBe(copy.all_.size); for (const p of all) expect(await (await main.read(p))!.text(), p).toBe(copy.get(p));
    expect((JSON.parse(copy.get(path)!) as DayFile).messages.length).toBe(2);
  });

  it("đổi mật khẩu: ghi lại file khoá ở cả hai nơi; một nơi không tới được thì nói rõ và không nhớ nhầm", async () => {
    const { m } = await pair(true), id = seal.file.id, at = (p: string) => JSON.parse(g.text(`${p}/${KEY_FILE}`)!) as KeyFile;
    await m.changePassword("bốn mùa hoa nở quanh năm", id);
    expect(at("Chinh")).toEqual(at("Sao")); expect(at("Sao")).not.toEqual(seal.file); expect((await unlockCode(at("Sao"), "bốn mùa hoa nở quanh năm")).code).toBe(CODE);
    expect((await m.loadSpot())!.seal!.file).toEqual(at("Sao")); expect((await m.loadCopy())!.seal!.file).toEqual(at("Sao"));
    const was = at("Sao"); g.put(g.get("Sao")!.id, { trashed: true });
    await expect(m.changePassword("sông dài cá lội biệt tăm", id)).rejects.toThrow(/Đã đổi mật khẩu ở Google Drive \(Chinh\), nhưng chưa đổi được ở Google Drive \(Sao\)/);
    expect((await m.loadSpot())!.seal!.file).toEqual(at("Chinh")); expect((await m.loadCopy())!.seal!.file).toEqual(was);
  }, 40_000);

  it("máy khác đổi mật khẩu của bản sao: chỉ file khoá của bản sao được nhớ lại", async () => {
    const { m, copy } = await pair(true), b = await machine(), there = await connect(b, "Sao", false);
    await b.useSpot((await b.sealSpot(there.spot, { ...seal, file: there.found.lock! })).spot); await b.changePassword("bốn mùa hoa nở quanh năm", seal.file.id);
    m.on(); await m.placeOf((await m.loadCopy())!).open().list("");
    await vi.waitFor(async () => expect((await m.loadCopy())!.seal!.file).not.toEqual(copy.seal!.file));
    expect((await m.loadSpot())!.seal!.file).toEqual(seal.file);
  }, 40_000);
});

describe("Kho Drive mã hoá vẫn giữ các cách phòng của kho thường", () => {
  const open = async (known = newKnown(), sure = false) => { const k = await keysOf(CODE); return new SealedStore(new DriveStore("goc", async () => "c1", undefined, async () => {}, known, sure, plainPaths(k)), k, seal.file); };
  beforeEach(() => g.put("goc", { name: "ZaloKeep", mimeType: FOLDER }));

  it("hai máy cùng ghi một file ngày: bản cũ không đè bản mới; ảnh thì không phải hỏi trước", async () => {
    const a = await open(), b = await open(), path = "999/conversations/g_1__nhom/2026/2026-12-22.json";
    await a.write(path, "0"); await a.read(path); await b.read(path); await b.write(path, "của b");
    await expect(a.write(path, "của a")).rejects.toMatchObject({ code: "conflict" });
    expect(await (await a.read(path))!.text()).toBe("của b"); await a.write(path, "gộp"); expect(await (await b.read(path))!.text()).toBe("gộp");
    await a.write("999/media/images/a.jpg", "x"); await a.read("999/media/images/a.jpg");
    g.calls = []; await a.write("999/media/images/a.jpg", "y"); expect(g.calls.filter((c) => c.startsWith("GET"))).toEqual([]);
  });

  it("kho mất file khoá, hai kết nối của cùng một lượt cùng ghi: cả hai đều ghi được, chỉ có một file khoá", async () => {
    const a = await open(), b = await open();
    expect([await a.list(""), await b.list("")]).toEqual([[], []]); // cả hai đều vừa thấy là chưa có file khoá
    await a.write("999/a.json", "a"); await b.write("999/b.json", "b");
    expect((await (await open()).list("999")).sort()).toEqual(["a.json", "b.json"]); expect(g.inside("goc").filter((f) => f.name === KEY_FILE)).toHaveLength(1);
    const wrong = new SealedStore(new DriveStore("goc", async () => "c1", undefined, async () => {}), keysFrom(other.raw), other.file);
    await expect(wrong.write("999/c.json", "c")).rejects.toMatchObject({ code: "key" });
  });

  it("làm bản sao: chép đủ, bù phần kho chính đã mất, mở ra thì hai bên giống hệt; chạy lại không ghi thừa", async () => {
    const w = new World(), main = new Disk(), day = "2026-12-22", ledger = new Book();
    w.store = main as never; w.now = ts(day, "20:00"); w.convs = [w.group("1", ts(day))]; w.local = { g1: [say(1, ts(day)), say(2, ts(day, "11:00"))] };
    await w.run("today", {});
    const go = async () => mirror({ from: main, to: await open(), back: { store: main, alone: (fn) => fn() }, ledger, log: () => {}, signal: new AbortController().signal, onProgress: () => {}, random: () => 0 });
    const path = [...main.all_.keys()].find((p) => p.endsWith(`${day}.json`))!, level = async () => { const s = await open(); for (const [p, text] of Object.entries(main.dump())) expect(await (await s.read(p))?.text(), p).toBe(text); };
    expect(await go()).toMatchObject({ outcome: "done", failed: [], held: 0, opened: 3 }); await level();
    const f = JSON.parse(main.get(path)!) as DayFile, two = f.messages[1]!;
    main.set(path, JSON.stringify({ ...f, messages: [two, { ...two, id: "9000000000000009", cliMsgId: "9", ts: two.ts + 1000 }] }, null, 2));
    expect(await go()).toMatchObject({ outcome: "done", failed: [], left: 0, mended: 1 }); await level();
    expect((JSON.parse(main.get(path)!) as DayFile).messages.map((m) => m.cliMsgId)).toEqual(["1", "2", "9"]);
    const before = new Map([...g.items].map(([id, x]) => [id, x.data])); main.writes = []; expect(await go()).toMatchObject({ outcome: "done", failed: [], mended: 0 });
    expect([...g.items].filter(([id, x]) => x.data !== before.get(id))).toEqual([]); expect(main.writes).toEqual([]);
  });

  it("không liệt kê thư mục ảnh", async () => {
    const a = await open();
    for (let i = 1; i <= 9; i++) await a.write(`999/media/images/${i}.jpg`, "x");
    const folder = [...g.items.values()].find((f) => f.mimeType !== FOLDER && f.name !== KEY_FILE)!.parents[0]!, seen: string[] = [], s = await open();
    g.meddle = (_c, u) => { seen.push(u.searchParams.get("q") ?? ""); return undefined; };
    for (let i = 1; i <= 9; i++) expect(await s.has!(`999/media/images/${i}.jpg`)).toBe(true);
    const asked = seen.filter((q) => q.includes(folder)); expect(asked).toHaveLength(9); expect(asked.every((q) => q.startsWith("name = "))).toBe(true);
  });

  it("chạy cả lượt backup, lần hai không ghi lại file ngày; số lần gọi Google như kho thường", async () => {
    const w = new World(), day = "2026-12-22";
    w.now = ts(day, "20:00"); w.convs = [w.group("1", ts(day)), w.group("2", ts(day))]; w.local = { g1: [say(1, ts(day)), say(2, ts(day, "11:00"))], g2: [say(3, ts(day))] };
    const plain = async (known = newKnown()) => new DriveStore("thuong", async () => "c1", undefined, async () => {}, known, true);
    const calls = async (make: typeof plain | typeof open) => { const out: number[] = []; for (let i = 0; i < 2; i++) { const known = newKnown(); g.calls = []; const r = await w.run("today", {}, { store: await make(known, true), closing: await make(known, true) }); expect(r).toMatchObject({ outcome: "done", errors: [] }); out.push(g.calls.length); } return out; };
    g.put("thuong", { name: "Thường", mimeType: FOLDER });
    const usual = await calls(plain), sealed = await calls(open);
    // Chỉ thêm vài lần để xem và ghi file khoá
    for (const i of [0, 1]) expect(sealed[i]! - usual[i]!).toBeLessThanOrEqual(6);
    const s = await open(), at = `999/conversations/g_1__nhom/2026/${day}.json`;
    expect(JSON.parse(await (await s.read(at))!.text()).messages).toHaveLength(2);
    const mark = async () => (await (await open()).files("999")).find((f) => f.path === at)!.mark, was = await mark(); await w.run("today", {}, { store: await open(), closing: await open() }); expect(await mark()).toBe(was);
  });
});
