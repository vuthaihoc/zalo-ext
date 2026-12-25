/** Chuỗi xác thực: chép ở máy này, dán ở máy khác */
import { describe, expect, it } from "vitest";
import { readTicket, writeTicket, type Ticket } from "../../src/storage/ticket.ts";

const S3: Ticket = { seal: true, kind: "s3", config: { endpoint: "https://s3.example.com", region: "auto", bucket: "kho", prefix: "ảnh nhà/zalo/", accessKeyId: "khoa-thu", secretAccessKey: "bi/mat+thu==" } };
const OWN: Ticket = { seal: false, kind: "drive", path: "ZaloKeep/máy bàn", email: "ai-do@example.com", own: { clientId: "123-abc.apps.googleusercontent.com", clientSecret: "bi-mat", refreshToken: "1//thu" } };
const CHROME: Ticket = { seal: false, kind: "drive", path: "ZaloKeep", email: "ai-do@example.com" };
const raw = (x: unknown) => `zalokeep1_${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(x))))}`;

describe("Chuỗi xác thực", () => {
  it("chép rồi dán ra đúng như cũ, cả chữ có dấu", () => { for (const t of [S3, OWN, CHROME]) { const s = writeTicket(t); expect(s).toMatch(/^zalokeep1_[\w-]+$/); expect(readTicket(s)).toEqual(t); } });
  it("bỏ qua ngắt dòng, khoảng trắng và dấu nháy do ứng dụng khác thêm vào", () => {
    const s = writeTicket(S3), cut = s.match(/.{1,20}/g)!.join("\n  "); for (const x of [` ${s}\n`, `"${s}"`, `“${s}”`, cut, `\u200b${s}\ufeff`]) expect(readTicket(x)).toEqual(S3);
  });
  it("chép thiếu hoặc sai thì báo, không điền bừa", () => {
    const s = writeTicket(S3); for (let n = 11; n < s.length; n += 7) expect(() => readTicket(s.slice(0, n))).toThrow("Hãy chép lại cả chuỗi");
    for (const x of [raw(null), raw([]), raw("x"), raw({ kind: "local" }), raw({ kind: "s3" }), raw({ kind: "s3", config: { ...(S3 as { config: object }).config, bucket: 5 } }), raw({ kind: "drive", path: "a" }), raw({ ...OWN, own: { clientId: "a" } }), raw({ ...OWN, own: null }), "zalokeep1_", "zalokeep1_@@@"]) expect(() => readTicket(x)).toThrow("Hãy chép lại cả chuỗi");
    for (const x of ["", "abc", "s3://kho/zalo", "ABCD-EFGH-1234"]) expect(() => readTicket(x)).toThrow("Đây không phải chuỗi xác thực"); expect(() => readTicket("zalokeep2_abc")).toThrow("cập nhật extension");
  });
  it("chỉ lấy những ô đã biết", () => {
    const t = readTicket(raw({ ...S3, config: { ...(S3 as { config: object }).config, prefix: "x", la: "y" }, them: 1, seal: "true" })); expect(Object.keys(t).sort()).toEqual(["config", "kind", "seal"]); expect(t.seal).toBe(false); expect(Object.keys((t as { config: object }).config)).toHaveLength(6);
  });
});
