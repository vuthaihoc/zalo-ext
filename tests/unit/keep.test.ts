import { afterEach, describe, expect, it } from "vitest";
import { KEEP, readKept } from "../../src/library/keep.ts";
import type { Store } from "../../src/storage/store.ts";

const size = { ...KEEP };
afterEach(() => void Object.assign(KEEP, size));
const shop = (make: (p: string) => Blob | null) => { const asked: string[] = []; return { asked, store: { read: async (p: string) => { asked.push(p); return make(p); } } as unknown as Store }; };

describe("Nhớ tạm ảnh vừa xem", () => {
  it("lần hai không đọc lại; kho khác thì đọc riêng", async () => {
    const a = shop(() => new Blob(["ảnh"])), b = shop(() => new Blob(["khác"]));
    await readKept(a.store, "x"); await readKept(a.store, "x"); await readKept(b.store, "x");
    expect([a.asked, b.asked]).toEqual([["x"], ["x"]]);
  });
  it("quá chỗ thì bỏ ảnh lâu không xem nhất", async () => {
    KEEP.all = 20;
    const a = shop(() => new Blob(["0123456789"]));
    for (const p of ["1", "2", "1", "3", "1", "2"]) await readKept(a.store, p);
    expect(a.asked).toEqual(["1", "2", "3", "2"]);
  });
  it("không nhớ file trên máy, file quá lớn và file không có", async () => {
    KEEP.one = 5;
    const a = shop((p) => (p === "máy" ? new File(["a"], "a") : p === "lớn" ? new Blob(["0123456789"]) : null));
    for (const p of ["máy", "máy", "lớn", "lớn", "thiếu", "thiếu"]) await readKept(a.store, p);
    expect(a.asked).toHaveLength(6);
  });
});
