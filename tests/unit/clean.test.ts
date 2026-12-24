/** Dọn máy: xoá ảnh, video, tệp cũ khỏi thư mục trên máy sau khi so với bản sao */
import { md5 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { monthsAgo } from "../../src/core/day.ts";
import { olderThan, tally } from "../../src/core/usage.ts";
import { clean, signMain, type CleanDeps } from "../../src/engine/clean.ts";
import { holdsOld } from "../../src/engine/leave.ts";
import { mirror, type MirrorDeps, type MirrorReport } from "../../src/engine/mirror.ts";
import { keysOf, type Keys } from "../../src/seal/rclone.ts";
import { lockCode, type KeyFile } from "../../src/seal/key.ts";
import { CLEANED, isAway, loadBeyond, Reach, type Cleaned } from "../../src/storage/reach.ts";
import { removable, removeMedia } from "../../src/storage/remove.ts";
import { SealedStore } from "../../src/storage/sealed.ts";
import { exists, StoreError, type FileEntry, type ListedStore } from "../../src/storage/store.ts";
import { Book, Disk } from "./kit.ts";
import { CODE, LIGHT } from "./seal-kit.ts";

const WHERE = { id: "ban-sao", label: "ổ khác" }, DIR = "999/conversations/g_1__nhom", BEFORE = "2026-10-01";
const OLD = ["2024-03-05", "2025-12-31", "2026-09-30"], NEW = ["2026-10-01", "2026-12-20"], dayPath = (d: string) => `${DIR}/${d.slice(0, 4)}/${d}.json`;
const pic = (d: string, kind = "images", ext = "jpg") => `media/${kind}/${d.replaceAll("-", "")}-080000__nhom__b__x__${d.slice(-2)}.${ext}`;
const filesOf = (d: string) => [pic(d), pic(d, "videos", "mp4"), pic(d, "files", "pdf")];
const day = (d: string) => JSON.stringify({ date: d, messages: filesOf(d).map((path, i) => ({ id: `${i}`, text: "tin", media: [{ kind: "image", status: "saved", path }] })) });
const oldMedia = () => OLD.flatMap(filesOf).map((p) => `999/${p}`).sort(), mediaAt = (s: Disk) => [...s.all_.keys()].filter((p) => p.includes("/media/")).sort();

let main: Disk, copy: Disk, ledger: Book, logs: string[], gone: string[], clock: number;
const log = (e: string, d?: unknown) => void logs.push(JSON.stringify([e, d])), quiet = new AbortController().signal;
const remove = async (f: FileEntry) => { const now = await main.stat(f.path); if (now?.mark !== f.mark || now.size !== f.size) return false; gone.push(f.path); main.all_.delete(f.path); return true; };
const back = { store: undefined as never as Disk, alone: <T,>(fn: () => Promise<T>) => fn() };
const sync = (over: Partial<MirrorDeps> = {}): Promise<MirrorReport> => mirror({ from: main, to: copy, ledger, log, signal: quiet, onProgress: () => {}, random: () => 0, back: { ...back, store: main }, ...over });
const tidy = (over: Partial<CleanDeps> = {}) => clean({ main, copy, where: WHERE, before: BEFORE, ledger, log, signal: quiet, onProgress: () => {}, remove, ...over });
const reach = (open: () => ListedStore = () => copy) => new Reach(main, { id: WHERE.id, label: WHERE.label, open }, () => clock);
const index = () => JSON.parse(main.get(CLEANED)!) as Cleaned;

beforeEach(async () => {
  const days = [...OLD, ...NEW];
  main = new Disk({ "999/backup.json": JSON.stringify({ createdAt: "x" }), [`${DIR}/info.json`]: JSON.stringify({ days: Object.fromEntries(days.map((d) => [d, { messages: 3, images: 1, files: 1, at: `${d}T20:00:00+07:00` }])) }), "999/avatars.json": JSON.stringify({ people: { 1: { path: "media/avatars/u_1__x.jpg" } } }), "999/media/avatars/u_1__x.jpg": "MẶT", "999/media/images/khong-ro-ngay.jpg": "LẠ" });
  for (const d of days) { main.set(dayPath(d), day(d)); for (const p of filesOf(d)) main.set(`999/${p}`, `nội dung ${p}`); }
  copy = new Disk(); ledger = new Book(); logs = []; gone = []; clock = 1e6;
  await signMain(main, true); expect(await sync()).toMatchObject({ outcome: "done", failed: [] });
});

describe("Dọn máy", () => {
  it("chỉ dọn ảnh, video, tệp gửi trước ngày đã chọn; tin nhắn và mọi thứ khác còn nguyên; bản sao không đổi", async () => {
    const before = main.dump(), there = copy.dump(), r = await tidy();
    expect(r).toMatchObject({ outcome: "done", files: 9, kept: 0, bytes: oldMedia().reduce((n, p) => n + new TextEncoder().encode(before[p]).length, 0) });
    expect(gone.sort()).toEqual(oldMedia()); expect(copy.dump()).toEqual(there);
    const { [CLEANED]: _, ...after } = main.dump(); expect(after).toEqual(Object.fromEntries(Object.entries(before).filter(([p]) => !gone.includes(p))));
    expect(index()).toMatchObject({ where: WHERE, before: BEFORE, accounts: { 999: { files: 9, bytes: r.bytes } } });
  });
  it("dọn rồi vẫn xem được, lấy từ bản sao; mất mạng thì nói rõ, còn ảnh mới thì không hỏi bản sao", async () => {
    await tidy(); const s = reach(), p = `999/${pic(OLD[0]!)}`; copy.reads = [];
    expect(await (await s.read(p))!.text()).toBe(`nội dung ${pic(OLD[0]!)}`); expect(await exists(s, p)).toBe(true); expect((await s.stat(p))!.size).toBeGreaterThan(0);
    expect(new Set((await s.files("999")).map((f) => f.path)).size).toBe(copy.all_.size); expect(await s.oldDays(DIR, [...OLD, ...NEW])).toEqual(new Set());
    copy.reads = []; expect(await s.read(`999/${pic("2026-11-11")}`)).toBeNull(); expect(copy.reads).toEqual([]);
    const off = reach(() => ({ ...copy, read: async () => { throw new StoreError("network", "Mất mạng."); } }) as unknown as ListedStore);
    expect(isAway(await off.read(p).catch((e: unknown) => e))).toBe(true);
  });
  it("Thư viện đang mở lúc dọn: vài giây sau là tìm thấy ở bản sao", async () => {
    const s = reach(), p = `999/${pic(OLD[0]!)}`; expect(await s.read("999/media/images/khong-co.jpg")).toBeNull(); await tidy();
    clock += 11_000; expect(await s.read(p)).not.toBeNull();
  });
  it("lượt chép sau không coi là mất, không chép ngược về máy; bản sao mất đúng những file đó thì báo", async () => {
    await tidy(); copy.writes = []; copy.reads = []; main.writes = [];
    for (let i = 0; i < 2; i++) { const r = await sync(); expect(r).toMatchObject({ outcome: "done", failed: [], held: 9 }); expect(r.lost).toBeUndefined(); } expect(copy.writes).toEqual([]); expect(mediaAt(main)).toHaveLength(8);
    expect(await sync({ near: { since: Date.parse("2020-01-01"), last: await sync() } })).toMatchObject({ outcome: "done", near: true }); expect(copy.reads.filter((p) => gone.includes(p))).toEqual([]);
    for (const p of oldMedia().slice(0, 2)) copy.all_.delete(p);
    expect((await sync()).lost).toMatchObject({ files: 2, days: 0 });
  });
  it("bản sao cùng cỡ mà khác nội dung, thiếu, hoặc file trên máy vừa đổi: để lại, rồi chép lại", async () => {
    const [a, b, c, d] = oldMedia() as [string, string, string, string], text = main.get(a)!;
    copy.set(a, text.replace("nội", "NỘI")); copy.all_.delete(b); main.set(c, "vừa sửa trên máy");
    const r = await tidy({ remove: async (f) => (f.path === d ? false : remove(f)) });
    expect(r).toMatchObject({ outcome: "done", files: 5, kept: 4 }); for (const p of [a, b, c, d]) expect(main.all_.has(p)).toBe(true);
    expect(ledger.rows.get(d)).toMatchObject({ ok: true }); expect(ledger.rows.get(d)!.far).toBeUndefined();
    main.set(c, copy.get(c)!); await sync(); expect(copy.get(a)).toBe(text); expect(copy.all_.has(b)).toBe(true);
  });
  it("file ở bản sao hỏng không đọc được: để lại, đánh dấu để chép lại", async () => {
    const [a] = oldMedia() as [string]; copy.onRead = (p) => { if (p === a) throw new StoreError("other", "File hỏng."); };
    expect(await tidy()).toMatchObject({ outcome: "done", files: 8, kept: 1 }); expect(main.all_.has(a)).toBe(true); expect(ledger.rows.get(a)).toMatchObject({ ok: false });
  });
  it("kho tự tính mã băm thì khỏi tải về; MD5 không khớp thì đọc lại chứ không kết luận vội", async () => {
    const hashed = (kind: "sha256" | "md5", spoil = false) => Object.assign(Object.create(copy) as Disk, { files: async (d: string) => (await copy.files(d)).map((f) => ({ ...f, [kind]: spoil ? "0".repeat(32) : bytesToHex((kind === "md5" ? md5 : sha256)(copy.all_.get(f.path)!.data)) })) });
    copy.reads = []; expect(await tidy({ copy: hashed("sha256"), before: "2025-01-01" })).toMatchObject({ files: 3, kept: 0 }); expect(copy.reads.filter((p) => p.includes("/media/"))).toEqual([]);
    expect(await tidy({ copy: hashed("md5"), before: "2026-01-01" })).toMatchObject({ files: 3, kept: 0 }); expect(copy.reads.filter((p) => p.includes("/media/"))).toEqual([]);
    expect(await tidy({ copy: hashed("sha256", true) })).toMatchObject({ files: 0, kept: 3 }); await sync();
    expect(await tidy({ copy: hashed("md5", true) })).toMatchObject({ files: 3, kept: 0 }); expect(copy.reads.filter((p) => p.includes("/media/")).length).toBeGreaterThanOrEqual(3);
    expect(index()).toMatchObject({ before: BEFORE, accounts: { 999: { files: 9 } } });
  });
  it("dừng hoặc mất mạng giữa chừng: chỗ chưa dọn còn nguyên, số đếm đúng, chạy lại thì dọn nốt", async () => {
    const stop = new AbortController(); let n = 0;
    const r = await tidy({ signal: stop.signal, remove: async (f) => { if (++n === 3) stop.abort(); return remove(f); } });
    expect(r.outcome).toBe("stopped"); expect(r.files).toBe(gone.length); expect(gone.length).toBeLessThan(9); expect(index().accounts["999"]!.files).toBe(gone.length);
    const had = gone.length; copy.onRead = (p) => { if (p.includes("/media/")) throw new StoreError("network", "Mất mạng."); };
    expect(await tidy()).toMatchObject({ outcome: "failed", files: 0, error: { code: "network" } }); expect(gone).toHaveLength(had); copy.onRead = () => {};
    const again = await sync(); expect(again.outcome).toBe("done"); expect(again.lost).toBeUndefined(); expect(await tidy()).toMatchObject({ outcome: "done", files: 9 - had, kept: 0 }); expect(index().accounts["999"]!.files).toBe(9);
    for (const p of oldMedia()) expect(copy.all_.has(p)).toBe(true);
  });
  it("đứt sau khi ghi sổ mà chưa kịp xoá: file còn ở cả hai nơi, lượt chép sau nhận lại như thường", async () => {
    const [a] = oldMedia() as [string]; await tidy({ remove: async () => { throw new Error("tắt máy"); } }); expect(main.all_.has(a)).toBe(true);
    await sync(); expect(ledger.rows.get(a)).toMatchObject({ ok: true }); expect(ledger.rows.get(a)!.far).toBeUndefined(); expect(await tidy()).toMatchObject({ files: 9 });
  });
  it("kho chính và bản sao thật ra là một chỗ: không dọn gì", async () => {
    ledger = new Book(); for (const f of await main.files("999")) await ledger.put(f.path, { mark: f.mark, size: f.size, ok: true });
    expect(await tidy({ copy: main })).toMatchObject({ outcome: "failed", files: 0, error: { code: "conflict" } }); expect(gone).toEqual([]);
  });
  it("phần cũ đang ghi là nằm ở nơi khác: không dọn", async () => {
    await tidy({ before: "2025-01-01" }); gone = [];
    expect(await tidy({ where: { id: "khac", label: "nơi khác" } })).toMatchObject({ outcome: "failed", files: 0 }); expect(gone).toEqual([]);
  });
  it("đổi địa chỉ bản sao: phải đúng là nơi còn giữ những ảnh đã dọn", async () => {
    await tidy(); const beyond = await loadBeyond(main); expect(beyond.where).toEqual(WHERE);
    const moved = new Disk(copy.dump()); expect(await holdsOld(main, moved, beyond)).toBe(true); for (const p of oldMedia()) moved.all_.delete(p); expect(await holdsOld(main, moved, beyond)).toBe(false);
  });
});

describe("Dọn máy khi bản sao mã hoá", () => {
  let k: Keys, file: KeyFile;
  beforeAll(async () => { [k, file] = await Promise.all([keysOf(CODE), lockCode(CODE, "mèo vàng uống trà đá", 175, LIGHT)]); });
  it("giải mã rồi so, kể cả file có tên quá dài", async () => {
    const long = `media/images/20240305-090000__${"nhóm-tên-rất-dài-".repeat(9)}__b__anh__7.jpg`; main.set(`999/${long}`, "ẢNH TÊN DÀI"); const d = JSON.parse(day(OLD[0]!)) as { messages: unknown[] };
    d.messages.push({ id: "7", media: [{ kind: "image", status: "saved", path: long }] }); main.set(dayPath(OLD[0]!), JSON.stringify(d));
    const raw = new Disk(), s = new SealedStore(raw, k, file); ledger = new Book(); expect(await sync({ to: s })).toMatchObject({ outcome: "done", failed: [] });
    expect(await tidy({ copy: s })).toMatchObject({ outcome: "done", files: 10, kept: 0 }); const again = await sync({ to: s }); expect(again).toMatchObject({ outcome: "done", held: 10 }); expect(again.lost).toBeUndefined();
    expect(await (await reach(() => s).read(`999/${long}`))!.text()).toBe("ẢNH TÊN DÀI");
  });
});

describe("Hàm xoá", () => {
  /** Thư mục giả, đủ cho removeMedia */
  const folder = (tree: Record<string, { size: number; lastModified: number }>, removed: string[], at = ""): FileSystemDirectoryHandle => ({
    getDirectoryHandle: async (n: string) => { if (!Object.keys(tree).some((k) => k.startsWith(`${at}${n}/`))) throw new DOMException("", "NotFoundError"); return folder(tree, removed, `${at}${n}/`); },
    getFileHandle: async (n: string) => { const f = tree[at + n]; if (!f) throw new DOMException("", "NotFoundError"); return { getFile: async () => f }; },
    removeEntry: async (n: string) => { if (n === "khoa.jpg") throw new DOMException("", "NoModificationAllowedError"); removed.push(at + n); delete tree[at + n]; },
  }) as unknown as FileSystemDirectoryHandle;
  it("chỉ nhận ảnh, video, tin thoại, tệp; file vừa đổi hay đang bị giữ thì để yên", async () => {
    expect(["9/media/images/a.jpg", "9/media/videos/a.mp4", "9/media/voices/a.m4a", "9/media/files/a.pdf"].every(removable)).toBe(true);
    const no = ["9/conversations/g_1__x/2026/2026-01-01.json", "9/backup.json", "_index/da-don.json", "_logs/a.jsonl", "9/media/avatars/a.jpg", "9/media/images", "9/media/images/a/b.jpg", "9/media/images/../../backup.json", "x/9/media/images/a.jpg", ""];
    const removed: string[] = [], root = folder({ "9/media/images/a.jpg": { size: 3, lastModified: 5 }, "9/media/images/khoa.jpg": { size: 3, lastModified: 5 } }, removed);
    for (const path of no) { expect(removable(path)).toBe(false); await expect(removeMedia(root, { path, size: 3, mark: "5" })).rejects.toThrow(); }
    for (const f of [{ size: 4, mark: "5" }, { size: 3, mark: "6" }]) expect(await removeMedia(root, { path: "9/media/images/a.jpg", ...f })).toBe(false);
    expect(await removeMedia(root, { path: "9/media/images/khoa.jpg", size: 3, mark: "5" })).toBe(false); expect(await removeMedia(root, { path: "9/media/images/mat.jpg", size: 3, mark: "5" })).toBe(false); expect(removed).toEqual([]);
    expect(await removeMedia(root, { path: "9/media/images/a.jpg", size: 3, mark: "5" })).toBe(true); expect(removed).toEqual(["9/media/images/a.jpg"]);
  });
  it("xem trước đúng bằng số sẽ dọn", async () => {
    expect([monthsAgo("2026-12-24", 3), monthsAgo("2026-12-24", 12), monthsAgo("2026-01-05", 1), monthsAgo("2026-02-05", 24)]).toEqual(["2026-09-01", "2025-12-01", "2025-12-01", "2024-02-01"]);
    const used = tally(await main.files("999")), said = olderThan(used.months, BEFORE.slice(0, 7)); expect(said.files).toBe(9); expect(await tidy()).toMatchObject(said);
  });
});
