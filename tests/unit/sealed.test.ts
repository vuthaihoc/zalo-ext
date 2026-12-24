import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Bytes, DayFile } from "../../src/core/types.ts";
import { accountsOf } from "../../src/engine/move.ts";
import { mirror } from "../../src/engine/mirror.ts";
import { openArchive, search, type Cache, type Saved } from "../../src/library/library.ts";
import { parseQuery } from "../../src/library/query.ts";
import { KEY_FILE, lockCode, type KeyFile } from "../../src/seal/key.ts";
import { keysOf, openName, type Keys } from "../../src/seal/rclone.ts";
import type { Row } from "../../src/storage/ledger.ts";
import { SealedStore, shorten } from "../../src/storage/sealed.ts";
import { exists, readJson, StoreError, type ListedStore } from "../../src/storage/store.ts";
import { photo, say, ts, World } from "./kit.ts";
import { CODE, LIGHT, OTHER, same } from "./seal-kit.ts";

/** Kho thật giả: giữ đúng những byte được ghi */
class Raw implements ListedStore {
  map = new Map<string, { data: Blob; mark: string }>(); writes: string[] = []; reads: string[] = []; before: (what: string, path: string) => void = () => {};
  private n = 0;
  set(p: string, d: Bytes | string | Blob) { this.map.set(p, { data: new Blob([d]), mark: String(++this.n) }); }
  async read(p: string) { this.before("read", p); this.reads.push(p); const f = this.map.get(p); return f?.data.size ? f.data : null; }
  async write(p: string, d: Bytes | string | Blob) { this.before("write", p); await null; this.writes.push(p); this.set(p, d); }
  async has(p: string) { return !!this.map.get(p)?.data.size; }
  async list(dir: string) { this.before("list", dir); const at = dir && `${dir}/`; return [...new Set([...this.map.keys()].filter((k) => k.startsWith(at)).map((k) => k.slice(at.length).split("/")[0]!))]; }
  async files(dir: string) { const at = dir && `${dir}/`; return [...this.map].filter(([k]) => k.startsWith(at)).map(([path, f]) => ({ path, size: f.data.size, mark: f.mark })); }
  async stat(p: string) { const f = this.map.get(p); return f ? { path: p, size: f.data.size, mark: f.mark } : null; }
  peeked: string[][] = [];
  async peek(dirs: string[]) { this.peeked.push(dirs); }
}
let k: Keys, file: KeyFile, other: Keys, otherFile: KeyFile, raw: Raw, s: SealedStore;
beforeAll(async () => { [k, file, other, otherFile] = await Promise.all([keysOf(CODE), lockCode(CODE, "mèo vàng uống trà đá", 175, LIGHT), keysOf(OTHER), lockCode(OTHER, "sông núi biển trời", 175, LIGHT)]); });
beforeEach(() => { raw = new Raw(); s = new SealedStore(raw, k, file); });
/** Mọi file trong kho mã hoá, đã giải mã */
const all = async (store: ListedStore) => Object.fromEntries(await Promise.all((await store.files("")).map(async (f) => { const b = await store.read(f.path); expect(b?.size ?? 0).toBe(f.size); return [f.path, await b?.text()] as const; })));
const text = async (b: Blob | null) => b && b.text();

describe("Kho mã hoá", () => {
  it("ghi, đọc, liệt kê như kho thường; trong kho thật không còn chữ nào đọc được", async () => {
    const path = "999/conversations/g_1__nhom-gia-dinh/2026/2026-12-22.json";
    expect(await s.read(path)).toBeNull(); expect(await s.list("")).toEqual([]); expect(await s.has!(path)).toBe(false); expect(raw.map.size).toBe(0);
    await s.write(path, '{"text":"tiền điện"}'); await s.write("999/media/images/a.jpg", new Uint8Array([1, 2, 3])); await s.write("999/rong", ""); await s.write("_logs/1.jsonl", new Blob(["x"]));
    expect(await text(await s.read(path))).toBe('{"text":"tiền điện"}'); expect(await s.has!(path)).toBe(true); expect(await s.read("999/rong")).toBeNull();
    expect((await s.read("999/media/images/a.jpg"))!.type).toBe("image/jpeg");
    expect((await s.list("")).sort()).toEqual(["999", "_logs"]); expect((await s.list("999")).sort()).toEqual(["conversations", "media", "rong"]); expect(await s.list("999/conversations")).toEqual(["g_1__nhom-gia-dinh"]); expect(await s.list("khong-co")).toEqual([]);
    expect((await s.files("999")).map(({ path, size }) => [path, size]).sort()).toEqual([[path, 25], ["999/media/images/a.jpg", 3], ["999/rong", 0]]);
    for (const f of await s.files("999")) expect(await s.stat(f.path)).toEqual(f);
    expect(await s.stat("999/khong-co")).toBeNull();
    const seen = [...raw.map.keys()].filter((p) => p !== KEY_FILE).join("\n") + (await Promise.all([...raw.map].filter(([p]) => p !== KEY_FILE).map(([, f]) => f.data.text()))).join("\n");
    for (const word of ["999", "conversations", "nhom", "2026", "json", "tiền", "media", "logs"]) expect(seen).not.toContain(word);
  });

  it("bỏ qua file lạ trong kho: rác của hệ điều hành, file tạm của Chrome, file để thường", async () => {
    await s.write("999/a.json", "1");
    const [sealed] = [...raw.map.keys()].filter((p) => p !== KEY_FILE);
    for (const p of [`${sealed}.crswap`, `${sealed!.split("/")[0]}/.DS_Store`, "_khochat.json", "ghi-chu.txt", "anh/cuoi.jpg"]) raw.set(p, "lạ");
    expect(await s.list("")).toEqual(["999"]); expect(await s.list("999")).toEqual(["a.json"]); expect((await s.files("")).map((f) => f.path)).toEqual(["999/a.json"]);
  });

  it("nhiều nơi ghi cùng lúc: file khoá được ghi trước mọi thứ, đúng một lần", async () => {
    await Promise.all(Array.from({ length: 30 }, (_, i) => s.write(`999/media/images/${i}.jpg`, `ảnh ${i}`)));
    expect(raw.writes[0]).toBe(KEY_FILE); expect(raw.writes.filter((p) => p === KEY_FILE)).toHaveLength(1); expect(raw.writes).toHaveLength(31);
    expect(await all(s)).toEqual(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`999/media/images/${i}.jpg`, `ảnh ${i}`])));
    expect(raw.reads.filter((p) => p === KEY_FILE)).toHaveLength(1);
  });

  it("chuyển tiếp peek bằng tên đã mã hoá; kho không có has và peek thì lớp bọc cũng không có", async () => {
    await s.peek!(["999/conversations/g_1__nhom"]);
    expect(raw.peeked[0]![0]!.split("/").map((n) => openName(k, n))).toEqual(["999", "conversations", "g_1__nhom"]);
    const bare: ListedStore = { read: (p) => raw.read(p), write: (p, d) => raw.write(p, d), list: (d) => raw.list(d), files: (d) => raw.files(d), stat: (p) => raw.stat(p) }, over = new SealedStore(bare, k, file);
    expect([over.has, over.peek]).toEqual([undefined, undefined]);
    await over.write("999/a", "1"); expect(await exists(over, "999/a")).toBe(true); expect(await exists(over, "999/b")).toBe(false);
  });

  it("tên quá dài được rút ngắn, đọc lại bằng tên đầy đủ vẫn đúng file", async () => {
    const long = (x: string) => `999/media/files/20261222-140000__nhom-gia-dinh__tran-b__${"Thông báo lịch học ".repeat(5)}${x}__7000000000001.docx`, [a, b] = [long("một"), long("hai")];
    await s.write(a, "A"); await s.write(b, "B");
    expect([await text(await s.read(a)), await text(await s.read(b))]).toEqual(["A", "B"]);
    for (const p of raw.map.keys()) for (const part of p.split("/")) expect(part.length).toBeLessThanOrEqual(235); // còn chỗ cho đuôi .crswap trong mức 255
    for (const f of await s.files("999")) { expect(f.path).toMatch(/~[0-9a-f]{12}\.docx$/); expect(await s.read(f.path)).not.toBeNull(); }
    for (let n = 60; n < 90; n++) { const name = `${"ố👍".repeat(30)}.pdf`, cut = shorten(name, n); expect(new TextEncoder().encode(cut).length).toBeLessThanOrEqual(n); expect(cut).not.toContain("\ufffd"); expect(shorten(cut, n)).toBe(cut); }
    expect(shorten("ngan.json", 63)).toBe("ngan.json");
  });

  it("video lớn không chiếm máy một mạch", async () => {
    let turns = 0, on = true;
    const tick = () => { turns++; if (on) setTimeout(tick); };
    setTimeout(tick);
    const big = new Uint8Array(16 * 1048576).fill(7);
    await s.write("999/media/videos/a.mp4", big);
    const back = await s.read("999/media/videos/a.mp4"); on = false;
    expect(same(new Uint8Array(await back!.arrayBuffer()), big)).toBe(true); expect(turns).toBeGreaterThan(15);
  }, 20_000);
});

describe("Không bao giờ ghi chồng lên kho không mở được", () => {
  const refuses = async (store: SealedStore, why: RegExp) => {
    const before = [...raw.map].map(([p, f]) => [p, f.mark]);
    for (const task of [() => store.list(""), () => store.read("999/backup.json"), () => store.write("999/backup.json", "{}"), () => store.files("999"), () => store.has!("999/backup.json"), () => store.peek!(["999"])]) {
      const e = await task().then(() => null, (x: unknown) => x);
      expect(e).toBeInstanceOf(StoreError); expect(e).toMatchObject({ code: "key", message: expect.stringMatching(why) as string });
    }
    expect([...raw.map].map(([p, f]) => [p, f.mark])).toEqual(before);
  };
  it("cầm khoá khác", async () => { await s.write("999/backup.json", "{}"); await refuses(new SealedStore(raw, other, otherFile), /khoá mã hoá khác/); });
  it("mất file khoá mà kho là của khoá khác", async () => { await s.write("999/backup.json", "{}"); raw.map.delete(KEY_FILE); await refuses(new SealedStore(raw, other, otherFile), /đã mất file/); });
  it("nơi đang có bản backup thường", async () => { raw.set("999/backup.json", "{}"); await refuses(s, /không mã hoá/); });
  it("file khoá hỏng, bị sửa, hoặc của bản mới hơn", async () => {
    raw.set(KEY_FILE, "{"); await refuses(s, /bị hỏng/);
    raw.set(KEY_FILE, JSON.stringify({ ...file, maxName: 100 })); await refuses(s, /đã bị sửa/);
    raw.set(KEY_FILE, JSON.stringify({ ...file, schema: "khochat/key@9" })); await refuses(s, /mới hơn/);
  });
  it("mất file khoá mà vẫn là kho của mình: đọc được, lần ghi tới thì viết lại file", async () => {
    await s.write("999/a.json", "1"); raw.map.delete(KEY_FILE);
    const again = new SealedStore(raw, k, file);
    expect(await text(await again.read("999/a.json"))).toBe("1"); expect(raw.map.has(KEY_FILE)).toBe(false);
    await again.write("999/b.json", "2");
    expect(JSON.parse(await raw.map.get(KEY_FILE)!.data.text())).toEqual(file);
  });
  it("mất mạng lúc xem file khoá thì lần sau xem lại, không nhớ là hỏng", async () => {
    raw.before = () => { throw new StoreError("network", "mất mạng"); };
    await expect(s.write("999/a", "1")).rejects.toMatchObject({ code: "network" });
    let n = 0; raw.before = (what) => { if (what === "write" && ++n === 1) throw new StoreError("network", "mất mạng"); };
    await expect(s.write("999/a", "1")).rejects.toMatchObject({ code: "network" }); expect(raw.map.size).toBe(0);
    await s.write("999/a", "1"); expect(raw.writes[0]).toBe(KEY_FILE); expect(await text(await s.read("999/a"))).toBe("1");
  });
});

describe("Cả hệ thống chạy trên kho mã hoá", () => {
  const world = () => {
    const w = new World(); w.now = ts("2026-12-22", "15:00");
    w.convs = [w.group("1", ts("2026-12-22", "12:00"), "Nhóm gia đình"), w.group("2", ts("2026-12-22", "12:00"), "Lớp học")];
    w.local = { g1: [say(1, ts("2026-12-22", "08:00"), { message: "Hoá đơn tiền điện" }), photo(2, ts("2026-12-22", "09:00"))], g2: [say(3, ts("2026-12-22", "10:00"))] };
    return w;
  };
  const settled = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([p]) => !p.includes("/_runs/")));

  it("backup ra đúng những file như kho thường, chạy lại thì gộp tiếp", async () => {
    const w = world(), files = async () => settled(Object.fromEntries(await Promise.all([...w.store.files].map(async ([p, b]) => [p, await b.text()] as const))));
    for (const more of [[], [say(4, ts("2026-12-22", "14:00"), { message: "tin tới sau" })]]) {
      w.local.g1!.push(...more);
      expect(await w.run("today", {})).toMatchObject({ outcome: "done", errors: [] });
      // Mở lại như khi trang chạy ngầm vừa bật lên
      expect(await w.run("today", {}, { store: new SealedStore(raw, k, file) })).toMatchObject({ outcome: "done", errors: [] });
      expect(settled(await all(s))).toEqual(await files());
    }
    const names = [...raw.map.keys()].join("\n"); expect(names).not.toMatch(/nhom|lop|999|json$(?<!khoa\.json)/m);
  });

  it("Thư viện mở và tìm được", async () => {
    const w = world(); await w.run("today", {}, { store: s });
    const m = new Map<string, Saved>(), cache: Cache = { get: async (p) => m.get(p), put: async (p, v) => void m.set(p, v as Saved) };
    const book = await openArchive(new SealedStore(raw, k, file), "999", cache, () => {});
    expect(search(book, "messages", parseQuery("tien dien")).map((h) => h.row.id)).toEqual(["7000000000001"]);
  });

  it("file ngày bị sửa trong kho: báo lỗi cuộc đó, không ghi đè, cuộc khác vẫn chạy", async () => {
    const w = world(); await w.run("today", {}, { store: s });
    const path = "999/conversations/g_1__nhom-gia-dinh/2026/2026-12-22.json", at = path.split("/"), sealed = [...raw.map.keys()].find((p) => p.split("/").map((n) => openName(k, n)).join() === at.join())!;
    const bytes = new Uint8Array(await raw.map.get(sealed)!.data.arrayBuffer()); bytes[60]! ^= 1; raw.set(sealed, bytes); const { mark } = raw.map.get(sealed)!;
    await expect(readJson<DayFile>(s, path)).rejects.toMatchObject({ code: "other", message: expect.stringContaining("không còn nguyên vẹn") as string });
    for (const key of ["g1", "g2"]) w.local[key]!.push(say(key === "g1" ? 5 : 6, ts("2026-12-22", "14:30")));
    const r = await w.run("today", {}, { store: new SealedStore(raw, k, file) });
    expect(r.errors).toHaveLength(1); expect(raw.map.get(sealed)!.mark).toBe(mark);
    expect((await readJson<DayFile>(s, "999/conversations/g_2__lop-hoc/2026/2026-12-22.json"))!.messages).toHaveLength(2);
  });

  it("chuyển kho: thường sang mã hoá, mã hoá sang khoá khác, rồi ra lại thường, không sai một byte", async () => {
    const plain = new Raw(), w = world(); await w.run("today", {}, { store: plain }); plain.set("999/media/videos/v.mp4", new Uint8Array(200_000).fill(3));
    const second = new Raw(), out = new Raw(), steps: [ListedStore, ListedStore, Raw][] = [[plain, s, raw], [s, new SealedStore(second, other, otherFile), second], [new SealedStore(second, other, otherFile), out, out]];
    for (const [from, to, disk] of steps) {
      const rows = new Map<string, Row>(), ledger = { all: async () => new Map(rows), put: async (p: string, r: Row) => void rows.set(p, { ...r }), putAll: async (l: Iterable<[string, Row]>) => { for (const [p, r] of l) rows.set(p, { ...r }); }, clear: async () => rows.clear() };
      const go = (signal = new AbortController().signal) => mirror({ from, to, ledger, log: () => {}, signal, onProgress: () => {} });
      const stop = new AbortController(); let n = 0; disk.before = (what) => { if (what === "write" && ++n === 4) stop.abort(); };
      expect((await go(stop.signal)).outcome).toBe("stopped"); disk.before = () => {};
      expect(await go()).toMatchObject({ outcome: "done", failed: [] });
      disk.writes = []; expect(await go()).toMatchObject({ outcome: "done", failed: [] }); expect(disk.writes).toEqual([]);
      expect(await accountsOf(to)).toEqual(["999"]);
    }
    expect(await all(out)).toEqual(await all(plain)); expect(await accountsOf(raw)).toEqual([]);
  });

  it("chuyển kho có tên quá dài: không báo thiếu, và ra lại đúng tên mà file ngày đang trỏ tới", async () => {
    const plain = new Raw(), second = new Raw(), out = new Raw(), dir = "999/conversations/g_1__nhom/2026";
    const long = (x: string) => `media/files/20261222-140000__nhom-gia-dinh__tran-b__${"Thông báo lịch học ".repeat(5)}${x}__7000000000001.docx`, short = "media/images/a.jpg";
    plain.set("999/backup.json", "{}"); plain.set(`${dir}/2026-12-22.json`, JSON.stringify({ messages: [{ media: [{ path: long("một") }, { path: short }] }, { quote: { media: { path: long("hai") } } }] }));
    for (const p of [long("một"), long("hai"), short]) plain.set(`999/${p}`, p);
    // Khoá thứ hai rút ngắn hơn nữa, như thư mục trên Windows
    const tight = await lockCode(OTHER, "sông núi biển trời", 63, LIGHT), steps: [ListedStore, ListedStore, Raw][] = [[plain, s, raw], [s, new SealedStore(second, other, tight), second], [new SealedStore(second, other, tight), out, out]];
    for (const [from, to, disk] of steps) {
      const rows = new Map<string, Row>(), ledger = { all: async () => new Map(rows), put: async (p: string, r: Row) => void rows.set(p, { ...r }), putAll: async (l: Iterable<[string, Row]>) => { for (const [p, r] of l) rows.set(p, { ...r }); }, clear: async () => rows.clear() };
      const go = () => mirror({ from, to, ledger, log: () => {}, signal: new AbortController().signal, onProgress: () => {} });
      expect(await go()).toMatchObject({ outcome: "done", failed: [], totalFiles: 5 });
      disk.writes = []; expect(await go()).toMatchObject({ outcome: "done", failed: [] }); expect(disk.writes).toEqual([]);
    }
    expect(await all(out)).toEqual(await all(plain));
  });
});
