import { describe, expect, it } from "vitest";
import { readiness, type Facts } from "../../src/core/ready.ts";

const full: Facts = { place: { kind: "local", allowed: true }, always: true, zalo: true, nothing: false, on: true, skip: false };
const look = (x: Partial<Facts>) => { const r = readiness({ ...full, ...x }); return { left: r.steps.filter((s) => !s.ok).map((s) => (s.why ? `${s.key}:${s.why}` : s.key)), dot: r.dot, ok: r.ok, set: r.set }; };

describe("Tự động backup đã sẵn sàng chưa", () => {
  it("đủ hết thì xanh, không có chấm đỏ", () => {
    expect(look({})).toEqual({ left: [], dot: false, ok: true, set: true });
    expect(look({ place: { kind: "s3", allowed: true }, always: null })).toMatchObject({ ok: true, dot: false }); // S3 không cần quyền thư mục
  });
  it("vừa cài: liệt kê đủ việc, việc phụ thuộc thì ghi là làm sau", () => {
    expect(look({ place: null, always: null, zalo: false, on: false })).toEqual({ left: ["place", "write:later", "zalo", "on"], dot: true, ok: false, set: false });
  });
  it("quyền ghi thư mục: nói đúng từng tình huống", () => {
    expect(look({ always: null }).left).toEqual(["write:open-only"]);
    expect(look({ always: false }).left).toEqual(["write:open-only"]);
    expect(look({ always: "maybe" }).left).toEqual(["write:check"]);
    expect(look({ place: { kind: "local", allowed: false } }).left).toEqual(["write:lost"]); // từng được mỗi lần, giờ Chrome thu lại
    expect(look({ place: { kind: "local", allowed: false }, always: "maybe" }).left).toEqual(["write:lost"]);
    expect(look({ place: { kind: "s3", allowed: false } }).left).toEqual(["write:connect"]);
    expect(look({ place: { kind: "drive", allowed: true }, always: null })).toMatchObject({ ok: true, dot: false });
    expect(look({ place: { kind: "drive", allowed: false } }).left).toEqual(["write:connect"]); // Google thu quyền, phải đăng nhập lại
  });
  it("tắt hết cuộc trò chuyện hay bị đăng xuất thì cũng chưa sẵn sàng", () => {
    expect(look({ nothing: true }).left).toEqual(["choose"]);
    expect(look({ zalo: false })).toMatchObject({ left: ["zalo"], dot: true });
  });
  it("lượt gần nhất hỏng: có chấm đỏ nhưng cài đặt vẫn tính là đủ; đang thiếu việc khác thì chưa nhắc tới", () => {
    expect(look({ problem: "Mất mạng" })).toEqual({ left: ["last"], dot: true, ok: false, set: true });
    expect(look({ problem: "Zalo chưa đăng nhập.", zalo: false }).left).toEqual(["zalo"]);
  });
  it("đã nói không cần tự động backup thì thôi nhắc, trừ khi chưa chọn nơi lưu", () => {
    expect(look({ on: false }).dot).toBe(true);
    expect(look({ on: false, skip: true }).dot).toBe(false);
    expect(look({ on: false, skip: true, place: null }).dot).toBe(true);
    expect(look({ on: true, skip: true, always: false }).dot).toBe(true); // bật lại thì xét như thường
  });
});
