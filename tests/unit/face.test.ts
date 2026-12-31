/** Icon trên thanh công cụ: dấu xanh 5 phút sau khi backup xong, rồi đếm ngược tới lượt sau */
import { describe, expect, it } from "vitest";
import { countdown, faceOf, type FaceFacts } from "../../src/core/face.ts";

const M = 60_000, now = 1_800_000_000_000, left = (min: number) => countdown(now, now + min * M)?.text;
describe("Đếm ngược trên icon", () => {
  it("viết theo giờ, rồi mỗi 5 phút, 10 phút cuối thì từng phút", () => {
    expect([1440, 720, 150, 149, 120, 90, 89, 60, 56].map(left)).toEqual(["24h", "12h", "3h", "2h", "2h", "2h", "1h", "1h", "1h"]);
    expect([55, 51, 50, 20, 16, 15, 11].map(left)).toEqual(["55p", "55p", "50p", "20p", "20p", "15p", "15p"]);
    expect([10, 9.5, 9, 1, 0.1].map(left)).toEqual(["10p", "10p", "9p", "1p", "1p"]); expect([0, -5].map(left)).toEqual([undefined, undefined]);
  });
  it("hẹn vẽ lại đúng lúc chữ đổi, và lúc nào cũng tiến tới", () => {
    const next = now + 1440 * M, seen: string[] = []; let at = now, wakes = 0;
    for (let c = countdown(at, next); c; c = countdown(at, next)) {
      expect(countdown(c.until - 1, next)!.text).toBe(c.text); expect(countdown(c.until, next)?.text).not.toBe(c.text); expect(c.until).toBeGreaterThan(at); seen.push(c.text); at = c.until; wakes++;
    }
    expect(at).toBe(next); expect(seen.slice(-14)).toEqual(["30p", "25p", "20p", "15p", "10p", "9p", "8p", "7p", "6p", "5p", "4p", "3p", "2p", "1p"]); expect(wakes).toBeLessThan(45);
  });
});
describe("Icon hiện gì", () => {
  const f = (x: Partial<FaceFacts>) => { const r = faceOf({ now, job: false, dot: false, trouble: false, auto: true, watching: false, missed: false, next: now + 120 * M, okAt: now - M, ...x }); return [r.icon, r.badge]; };
  it("vừa xong thì dấu xanh, qua 5 phút thì đếm ngược", () => {
    expect(f({})).toEqual(["-ok", ""]); expect(f({ okAt: now - 5 * M + 1 })).toEqual(["-ok", ""]); expect(f({ okAt: now - 5 * M })).toEqual(["", "2h"]); expect(f({ okAt: undefined })).toEqual(["", "2h"]);
    expect(faceOf({ now, job: false, dot: false, trouble: false, auto: true, watching: false, missed: false, okAt: now - M }).until).toBe(now + 4 * M);
  });
  it("tắt tự động backup thì icon để trơn", () => expect(f({ auto: false })).toEqual(["", ""]));
  it("đang chạy, có lỗi hay chưa sẵn sàng thì những điều đó hiện trước", () => {
    expect(f({ job: true })).toEqual(["", "…"]); expect(f({ trouble: true })).toEqual(["", "!"]); expect(f({ dot: true })).toEqual(["-dot", ""]); expect(f({ dot: true, job: true })).toEqual(["-dot", "…"]); expect(f({ dot: true, trouble: true })).toEqual(["-dot", ""]);
  });
  it("lỡ lượt vì Zalo chưa mở thì hiện dấu ! thay cho đếm ngược, nhưng không phải là lỗi", () => {
    const g = (x: Partial<FaceFacts>) => faceOf({ now, job: false, dot: false, trouble: false, auto: true, watching: false, missed: true, next: now + 60 * M, okAt: now - M, ...x });
    expect(g({})).toEqual({ icon: "", badge: "!", waiting: true, until: null }); expect(g({ okAt: now - 60 * M }).badge).toBe("!");
    expect(g({ trouble: true })).toEqual({ icon: "", badge: "!", until: null }); expect(g({ job: true }).badge).toBe("…"); expect(g({ dot: true }).icon).toBe("-dot"); expect(g({ auto: false }).badge).toBe("");
  });
  it("đang theo dõi Zalo thì con mắt thay cho dấu xanh và đếm ngược, kể cả khi không bật lịch; có lượt chạy hay có lỗi thì những điều đó hiện trước", () => {
    expect(f({ watching: true })).toEqual(["-eye", ""]); expect(f({ watching: true, okAt: undefined })).toEqual(["-eye", ""]); expect(f({ watching: true, auto: false })).toEqual(["-eye", ""]);
    expect(f({ watching: true, job: true })).toEqual(["", "…"]); expect(f({ watching: true, trouble: true })).toEqual(["", "!"]); expect(f({ watching: true, dot: true })).toEqual(["-dot", ""]);
  });
  it("chưa có hẹn, hoặc giờ hẹn đã qua thì không hiện số", () => { expect(f({ okAt: undefined, next: undefined })).toEqual(["", ""]); expect(f({ okAt: undefined, next: now - M })).toEqual(["", ""]); });
  it("đồng hồ máy bị chỉnh lùi thì không kẹt ở dấu xanh", () => expect(f({ okAt: now + 60 * M })).toEqual(["", "2h"]));
});
