/** Đọc một đoạn của file: mọi kho phải cho ra đúng những byte như khi đọc cả file rồi cắt. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Bytes } from "../../src/core/types.ts";
import { lockCode, type KeyFile } from "../../src/seal/key.ts";
import { keysOf, sealedSize, type Keys } from "../../src/seal/rclone.ts";
import { DriveStore } from "../../src/storage/drive.ts";
import { Reach } from "../../src/storage/reach.ts";
import { S3Store } from "../../src/storage/s3.ts";
import { SealedStore } from "../../src/storage/sealed.ts";
import { partOf, type ListedStore } from "../../src/storage/store.ts";
import { FakeDrive } from "./fake-drive.ts";
import { Disk } from "./kit.ts";
import { CODE, LIGHT, noise, same } from "./seal-kit.ts";

const K64 = 65536, PATH = "999/media/videos/a.mp4", SIZES = [1, 100, K64 - 1, K64, K64 + 1, 3 * K64, 3 * K64 + 777];
const CUTS = (n: number): [number, number][] => [[0, 1], [0, 16], [0, K64], [0, 10 * K64], [K64 - 3, K64 + 3], [K64, 2 * K64], [2 * K64 + 5, 2 * K64 + 6], [n - 1, n], [Math.max(0, n - 9), n + 50], [n, n + 5], [n + 100 * K64, n + 100 * K64 + 5]];
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
async function check(s: ListedStore, path: string, data: Uint8Array) {
  for (const [from, to] of CUTS(data.length)) {
    const p = await partOf(s, path, from, to), want = data.subarray(from, to);
    if (!p) { expect(want.length, `${from}-${to}/${data.length}`).toBe(0); continue; }
    expect(p.size).toBe(data.length); expect(same(await bytes(p.data), want), `${from}-${to}/${data.length}`).toBe(true);
  }
}
let keys: Keys, file: KeyFile;
beforeAll(async () => { [keys, file] = await Promise.all([keysOf(CODE), lockCode(CODE, "mèo vàng uống trà đá", 175, LIGHT)]); });
afterEach(() => vi.unstubAllGlobals());

/** S3 nhỏ có hiểu Range. deaf: máy chủ không hiểu, trả về cả file */
function s3(files: Map<string, Uint8Array>, deaf = false) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string, o: RequestInit) => {
    const f = files.get(decodeURIComponent(new URL(url).pathname).replace(/^\/kho\//, "")), range = (o.headers as Record<string, string>).range, m = /^bytes=(\d+)-(\d+)$/.exec(range ?? "");
    asked.push(range ?? "cả file");
    if (!f) return new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
    if (!m || deaf) return new Response(f.slice() as Bytes);
    const from = Number(m[1]), part = f.slice(from, Number(m[2]) + 1) as Bytes;
    return part.length ? new Response(part, { status: 206, headers: { "content-range": `bytes ${from}-${from + part.length - 1}/${f.length}` } }) : new Response("<Error><Code>InvalidRange</Code></Error>", { status: 416 });
  });
  return { asked, store: new S3Store({ endpoint: "https://s3.test", region: "us-east-1", bucket: "kho", prefix: "", accessKeyId: "a", secretAccessKey: "b" }, undefined, async () => {}) };
}

describe("Đọc một đoạn của file", () => {
  it("S3: đúng byte, chỉ xin đúng đoạn; máy chủ không hiểu thì tự cắt", async () => {
    for (const deaf of [false, true]) for (const n of SIZES) { const d = noise(n), { store } = s3(new Map([[PATH, d]]), deaf); await check(store, PATH, d); }
    const { store, asked } = s3(new Map([[PATH, noise(500_000)]]));
    await store.part(PATH, 1000, 3000); expect(asked).toEqual(["bytes=1000-2999"]);
    expect(await store.part("999/khong-co", 0, 9)).toBeNull();
  });

  it("Google Drive: đúng byte; file bị xoá sau khi liệt kê thì coi như không có", async () => {
    const g = new FakeDrive(), open = () => new DriveStore("goc", async () => "t", undefined, async () => {});
    g.put("goc", { name: "ZaloKeep", mimeType: "application/vnd.google-apps.folder" }); g.live.add("t"); vi.stubGlobal("fetch", g.fetch);
    const s = open();
    for (const n of SIZES) { await s.write(`999/media/videos/${n}.mp4`, noise(n) as Bytes); await check(s, `999/media/videos/${n}.mp4`, noise(n)); }
    expect(await s.part("999/khong-co", 0, 9)).toBeNull();
    g.items.delete(g.get("ZaloKeep/999/media/videos/100.mp4")!.id); expect(await s.part("999/media/videos/100.mp4", 0, 9)).toBeNull();
  });

  it("kho mã hoá: đúng byte ở mọi ranh giới khối, và không tải cả file", async () => {
    for (const n of SIZES) { const raw = new Disk(), s = new SealedStore(raw, keys, file); await s.write(PATH, noise(n) as Bytes); await check(s, PATH, noise(n)); for (const [a, b] of [[n - 1, n], [0, 5]] as const) { const fresh = new SealedStore(raw, keys, file); expect(same(await bytes((await fresh.part(PATH, a, b))!.data), noise(n).subarray(a, b))).toBe(true); } }
    const raw = new Disk(), n = 40 * K64; await new SealedStore(raw, keys, file).write(PATH, noise(n) as Bytes);
    const cuts: [number, number][] = [], far = Object.assign(Object.create(raw) as Disk, { part: async (p: string, a: number, b: number) => { cuts.push([a, b]); const f = await raw.read(p); return f && { data: f.slice(a, b), size: f.size }; } });
    const s = new SealedStore(far, keys, file);
    await s.part(PATH, 0, 4096); await s.part(PATH, 30 * K64 + 5, 30 * K64 + 90); expect(cuts).toEqual([[0, sealedSize(K64)], [32 + 30 * (K64 + 16), 32 + 31 * (K64 + 16)]]);
  });

  it("kho mã hoá: bị sửa, bị tráo hoặc sai khoá thì báo hỏng; máy khác vừa ghi lại thì đọc bản mới", async () => {
    const raw = new Disk(), s = new SealedStore(raw, keys, file), n = 3 * K64; await s.write(PATH, noise(n) as Bytes); await s.write("999/media/videos/b.mp4", noise(n).reverse() as Bytes);
    const [a, b] = [...raw.all_].filter(([, f]) => f.data.length > 1000).map(([p]) => p) as [string, string], was = raw.all_.get(a)!.data, turned = noise(n).map((x) => x ^ 1);
    const fresh = () => new SealedStore(raw, keys, file), spoilt = was.slice(); spoilt[32 + K64 + 16 + 40]! ^= 1; raw.set(a, spoilt);
    expect((await fresh().part(PATH, 0, K64))!.size).toBe(n); // khối đầu còn nguyên
    await expect(fresh().part(PATH, K64, K64 + 5)).rejects.toMatchObject({ code: "other" });
    raw.set(a, raw.all_.get(b)!.data); await expect(fresh().part(PATH, 0, 5)).rejects.toMatchObject({ code: "other" });
    raw.set(a, was); await s.part(PATH, 0, 5); await fresh().write(PATH, turned as Bytes);
    expect(same(await bytes((await s.part(PATH, K64, K64 + 9))!.data), turned.subarray(K64, K64 + 9))).toBe(true);
    await fresh().write(PATH, noise(500) as Bytes); expect(await s.part(PATH, 100, 200)).toMatchObject({ size: 500 });
  });

  it("kho chính đã dọn ảnh cũ: đọc đoạn đó từ bản sao", async () => {
    const main = new Disk(), old = new Disk(), path = "999/media/videos/20261201-100000__a.mp4";
    main.set("_index/da-don.json", JSON.stringify({ schema: "khochat/cleaned@1", note: "", where: { id: "x", label: "Kho x" }, before: "2026-12-20", at: "", accounts: { 999: { files: 1, bytes: 1 } } }));
    old.set(path, "0123456789");
    const r = new Reach(main, { id: "x", label: "Kho x", open: () => old }); expect(await (await r.part(path, 2, 5))!.data.text()).toBe("234"); main.set(path, "abcdefghij"); expect(await (await r.part(path, 2, 5))!.data.text()).toBe("cde");
  });
});
