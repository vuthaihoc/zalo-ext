/** Lưới ảnh chỉ vẽ phần đang nhìn, và ảnh thu nhỏ */
import { afterEach, describe, expect, it } from "vitest";
import { firstBelow, heightOf, itemAt, topOf, windows, type Geo } from "../../src/library/grid.ts";
import { THUMB, Thumbs, type Shelf } from "../../src/library/thumbs.ts";
import type { Store } from "../../src/storage/store.ts";

const g: Geo = { cols: 3, size: 100, gap: 4, head: 30, between: 10 };

describe("Lưới ảnh", () => {
  /** Vị trí từng ảnh, tính từng cái một như trình duyệt xếp */
  const places = (counts: number[], geo: Geo) => { let y = 0; return counts.map((n) => { const l = Array.from({ length: n }, (_, i) => y + geo.head + Math.floor(i / geo.cols) * (geo.size + geo.gap)); y += geo.head + heightOf(n, geo) + geo.between; return l; }); };
  it("vẽ đủ mọi ảnh chạm khung nhìn, trọn hàng, và không vẽ thừa quá một hàng mỗi phía", () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let k = 0; k < 400; k++) {
      const geo = { ...g, cols: 1 + rnd(9), size: 60 + rnd(100) + 0.4 }, counts = Array.from({ length: 1 + rnd(6) }, () => rnd(80)), top = rnd(9000) - 500, bottom = top + 1 + rnd(1500), all = places(counts, geo);
      windows(counts, geo, top, bottom).forEach(([from, to], a) => {
        all[a]!.forEach((y, i) => { if (y < bottom && y + geo.size > top) expect(i >= from && i < to).toBe(true); });
        expect(from % geo.cols).toBe(0); expect(to % geo.cols === 0 || to === counts[a]).toBe(true);
        for (let i = from; i < to; i++) expect(all[a]![i]! < bottom && all[a]![i]! + geo.size + geo.gap > top).toBe(true);
      });
    }
  });
  it("một trăm nghìn ảnh vẫn chỉ vẽ vài chục", () => { const [[a, b]] = windows([100_000], g, 1_000_000, 1_001_000) as [[number, number]]; expect(b - a).toBeLessThan(40); expect(a).toBeGreaterThan(28_000); });
  it("đổi số cột thì tìm lại đúng ảnh đang xem", () => {
    const counts = [7, 50, 3, 900], wide = { ...g, cols: 8, size: 130 };
    for (const y of [0, 35, 180, 700, 9000, 15_000]) { const { item, past } = itemAt(counts, wide, y); expect(topOf(counts, wide, item) + past).toBeCloseTo(y); const there = topOf(counts, g, item), back = itemAt(counts, g, there + 1); expect(item - back.item).toBeLessThan(g.cols); expect(item).toBeGreaterThanOrEqual(back.item); }
    expect(itemAt([2], g, 9999)).toEqual({ item: 1, past: 0 }); expect(itemAt([], g, 5).item).toBe(0);
  });
  it("tìm dòng đầu tiên còn nhìn thấy mà chỉ hỏi vài dòng", () => {
    let asked = 0; const rows = Array.from({ length: 5000 }, (_, i) => ({ i, getBoundingClientRect: () => { asked++; return { bottom: (Math.floor(i / 3) + 1) * 10 - 700 }; } })) as unknown as Element[];
    expect((firstBelow(rows, 0) as unknown as { i: number }).i).toBe(210); expect(asked).toBeLessThan(15); expect(firstBelow(rows, 1e6)).toBeUndefined(); expect(firstBelow([], 0)).toBeUndefined();
  });
});

describe("Ảnh thu nhỏ", () => {
  const was = { ...THUMB }; afterEach(() => void Object.assign(THUMB, was));
  const big = () => new Blob([new Uint8Array(THUMB.plain + 1)]), small = new Uint8Array([1, 2, 3]).buffer;
  const setup = (read: (p: string) => Promise<Blob | null> = async () => big(), make: (b: Blob) => Promise<ArrayBuffer | null> = async () => small) => {
    const kept = new Map<string, ArrayBuffer>(), asked: string[] = [], shelf: Shelf = { get: async (p) => kept.get(p), put: async (p, d) => void kept.set(p, d), size: async () => 0, clear: async () => kept.clear() };
    return { kept, asked, shelf, store: { read: (p: string) => { asked.push(p); return read(p); } } as unknown as Store, thumbs: new Thumbs(make, async () => shelf) };
  };
  const on = () => new AbortController().signal, tick = () => new Promise((r) => setTimeout(r, 5));
  it("lần đầu tạo từ ảnh gốc rồi cất, lần sau không đụng tới kho", async () => {
    const s = setup(); expect(await s.thumbs.get(s.store, "a", on())).toMatchObject({ blob: { size: 3 } }); await tick(); expect([...s.kept.keys()]).toEqual(["a"]);
    expect(await s.thumbs.get(s.store, "a", on())).toMatchObject({ small: true }); expect(s.asked).toEqual(["a"]);
  });
  it("ảnh gốc đã nhỏ hoặc trình duyệt không giải mã được thì dùng ảnh gốc, không cất; kho không có thì nói không có", async () => {
    const tiny = setup(async () => new Blob(["nhỏ"])), odd = setup(undefined, async () => null), none = setup(async () => null);
    expect(await tiny.thumbs.get(tiny.store, "a", on())).toMatchObject({ small: true }); expect(await odd.thumbs.get(odd.store, "a", on())).toMatchObject({ small: false }); expect(await none.thumbs.get(none.store, "a", on())).toBeNull();
    await tick(); expect([tiny.kept.size, odd.kept.size, none.kept.size]).toEqual([0, 0, 0]);
  });
  it("trình duyệt không cho cất thì vẫn hiện được ảnh", async () => {
    const s = setup(), t = new Thumbs(async () => small, async () => { throw new Error("hết chỗ"); }); expect(await t.get(s.store, "a", on())).toMatchObject({ small: true });
  });
  it("mỗi lúc chỉ đọc vài ảnh, ảnh gần khung nhìn nhất trước, ảnh đã cuộn qua thì bỏ", async () => {
    const open: Record<string, () => void> = {}, s = setup((p) => new Promise((ok) => { open[p] = () => ok(big()); })), far: Record<string, number> = { e: 900, f: 0, g: 300, h: 100 }, stop = new AbortController();
    const got = [..."abcdefgh"].map((p) => s.thumbs.get(s.store, p, p === "h" ? stop.signal : on(), () => far[p] ?? 0).then(() => p, () => `bỏ ${p}`)); await tick();
    expect(s.asked.length).toBe(THUMB.lines); const first = [...s.asked]; far.e = 5; stop.abort(); await tick();
    for (let i = 0; i < 7; i++) { open[s.asked[i]!]!(); await tick(); expect(s.asked.length).toBeLessThanOrEqual(i + 1 + THUMB.lines); }
    expect(first.length).toBe(4); expect(s.asked).not.toContain("h"); expect(s.asked.slice(4)).toEqual(["f", "e", "g"].filter((x) => !first.includes(x)).concat([])); expect(await Promise.all(got)).toContain("bỏ h");
  });
  it("đọc hỏng một ảnh thì ảnh khác vẫn chạy tiếp", async () => {
    THUMB.lines = 1; const s = setup(async (p) => { if (p === "a") throw new Error("mất mạng"); return big(); });
    await expect(s.thumbs.get(s.store, "a", on())).rejects.toThrow("mất mạng"); expect(await s.thumbs.get(s.store, "b", on())).toMatchObject({ small: true });
  });
});
