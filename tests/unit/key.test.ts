import { beforeAll, describe, expect, it } from "vitest";
import { lockCode, newCode, readCode, readKeyFile, showCode, unlockCode, weakness, type KeyFile } from "../../src/seal/key.ts";
import { keysOf } from "../../src/seal/rclone.ts";
import { base64, CODE, LIGHT } from "./seal-kit.ts";

describe("Mã khôi phục", () => {
  it("tạo ra mã đọc lại được, mỗi lần một khác", () => {
    const made = new Set(Array.from({ length: 200 }, newCode));
    expect(made.size).toBe(200);
    for (const c of made) { expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{28}$/); expect(showCode(c)).toMatch(/^(\w{4}-){6}\w{4}$/); expect(readCode(showCode(c))).toBe(c); }
  });
  it("nhận chữ thường, thừa thiếu gạch nối, và O với 0, I hay L với 1", () => {
    expect(readCode(" k7mf 2q9x-t4wb8n3h\nrc6v-j5yp-dg3j ")).toBe(CODE);
    for (const code of Array.from({ length: 300 }, newCode).filter((x) => /[01]/.test(x))) expect(readCode(code.replaceAll("0", "o").replaceAll("1", "l"))).toBe(code);
  });
  it("gõ sai một ký tự bất kỳ thì biết ngay", () => {
    for (let i = 0; i < 28; i++) for (const c of "0123456789ABCDEFGHJKMNPQRSTVWXYZ") if (c !== CODE[i]) expect(readCode(CODE.slice(0, i) + c + CODE.slice(i + 1))).toBeNull();
    for (let i = 0; i < 25; i++) if (CODE[i] !== CODE[i + 1]) expect(readCode(CODE.slice(0, i) + CODE[i + 1] + CODE[i] + CODE.slice(i + 2))).toBeNull();
    for (const t of ["", "abc", CODE.slice(1), `${CODE}A`, CODE.replace("7", "U")]) expect(readCode(t)).toBeNull();
  });
});

describe("Mật khẩu và file khoá", () => {
  const PASS = "mèo vàng uống trà đá", wrong = /Không mở được/;
  let file: KeyFile;
  beforeAll(async () => { file = await lockCode(CODE, PASS, 175, LIGHT); });

  it("bản thật dùng mức OWASP khuyên", async () => {
    const real = await lockCode(CODE, PASS);
    expect(real.kdf).toMatchObject({ name: "scrypt", N: 131072, r: 8, p: 1 }); expect(real.maxName).toBe(175);
    expect((await unlockCode(readKeyFile(JSON.stringify(real)), PASS)).code).toBe(CODE);
  }, 30_000);

  it("mở được bằng mật khẩu, bằng mã khôi phục, không mở được bằng thứ khác", async () => {
    expect(readKeyFile(JSON.stringify(file))).toEqual(file);
    expect(await unlockCode(file, PASS)).toMatchObject({ code: CODE, keys: { id: file.id } });
    expect((await unlockCode(file, `${PASS.normalize("NFD")} `)).code).toBe(CODE); // macOS gõ dấu ra byte khác
    expect((await unlockCode(file, showCode(CODE).toLowerCase())).code).toBe(CODE);
    await expect(unlockCode(file, "mèo vàng uống trà nóng")).rejects.toThrow(wrong);
    await expect(unlockCode(file, newCode())).rejects.toThrow(wrong);
  });
  it("trong file không có mã, mật khẩu hay khoá", async () => {
    const text = JSON.stringify(file);
    for (const secret of [CODE, showCode(CODE), PASS, base64((await keysOf(CODE)).data), base64(CODE)]) expect(text).not.toContain(secret);
  });
  it("đổi mật khẩu: vẫn mã cũ, khoá cũ; mật khẩu cũ hết tác dụng", async () => {
    const next = await lockCode(CODE, "sông núi biển trời", 175, LIGHT);
    expect(next.id).toBe(file.id); expect(next.kdf.salt).not.toBe(file.kdf.salt);
    expect((await unlockCode(next, "sông núi biển trời")).code).toBe(CODE);
    await expect(unlockCode(next, PASS)).rejects.toThrow(wrong);
  });
  it("sửa phần không mã hoá của file thì mật khẩu không mở được nữa", async () => {
    await expect(unlockCode({ ...file, maxName: 63 }, PASS)).rejects.toThrow(wrong);
  });
  it("file hỏng, file của bản mới hơn, hay số đòi quá nhiều bộ nhớ đều bị từ chối", () => {
    const bad = (x: object) => () => readKeyFile(JSON.stringify({ ...file, ...x }));
    for (const t of ["", "{", "null", "[]", '"x"', "{}"]) expect(() => readKeyFile(t)).toThrow(/bị hỏng/);
    expect(bad({ schema: "khochat/key@2" })).toThrow(/mới hơn/); expect(bad({ format: "khác" })).toThrow(/mới hơn/);
    for (const kdf of [{ N: 2 ** 30 }, { N: 1000 }, { N: "131072" }, { r: 1000 }, { p: 99 }, { name: "md5" }, { salt: "<b>" }]) expect(bad({ kdf: { ...file.kdf, ...kdf } })).toThrow(/bị hỏng/);
    for (const x of [{ maxName: 5 }, { id: "../x" }, { sealed: 1 }, { sealed: "A".repeat(9999) }, { kdf: null }]) expect(bad(x)).toThrow(/bị hỏng/);
  });
  it("chặn mật khẩu dễ đoán", async () => {
    for (const p of ["", "ngắn quá", "            ", "123456789012", "0901 234 567 89", "aaaaaaaaaaaaaa", "matkhau123456", "Password2026!", "qwertyuiop12", "abababababab"]) expect(weakness(p), p).not.toBeNull();
    for (const p of [PASS, "sông núi biển trời", "correct horse battery", "k7mf-2q9x-t4wb"]) expect(weakness(p), p).toBeNull();
    await expect(lockCode(CODE, "matkhau123456")).rejects.toThrow(/dễ đoán/);
  });
});
