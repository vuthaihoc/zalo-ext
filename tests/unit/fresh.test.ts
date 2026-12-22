import { describe, expect, it } from "vitest";
import { Fresh } from "../../src/zalo/fresh.ts";

const m = (id: number, ts: number, from = "máy chủ") => ({ msgId: String(id), sendDttm: String(ts), from });
const ids = (l: { msgId: string }[]) => l.map((x) => Number(x.msgId));

describe("tin Zalo vừa đưa nhưng chưa ghi xuống máy", () => {
  it("vẫn đọc được, đúng thứ tự, không trùng, bản trên máy được ưu tiên", () => {
    const f = new Fresh<ReturnType<typeof m>>();
    f.add("g1", [m(3, 30), m(2, 20), m(1, 10)]);
    const got = f.merge("g1", [m(2, 20, "máy"), m(4, 40, "máy")], 0, 100);
    expect(ids(got)).toEqual([1, 2, 3, 4]);
    expect(got[1]!.from).toBe("máy");
    expect(ids(f.merge("g1", [], 10, 30))).toEqual([1, 2]);
  });

  it("đọc bao nhiêu lần cũng còn, chỉ bỏ khi đã lưu xong đúng khoảng đó", () => {
    const f = new Fresh<ReturnType<typeof m>>();
    f.add("g1", [m(3, 30), m(2, 20), m(1, 10)]);
    f.merge("g1", [], 0, 100); f.add("g1", []); f.add("g2", [m(5, 50)]);
    expect(ids(f.merge("g1", [], 0, 100))).toEqual([1, 2, 3]);
    f.drop("g1", 20, 100);
    expect(ids(f.of("g1"))).toEqual([1]);
    f.drop("g1", 0, 100); f.drop("g9", 0, 100);
    expect(f.of("g1")).toEqual([]);
    expect(ids(f.of("g2"))).toEqual([5]);
  });
});
