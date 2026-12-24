// Không viết bằng TypeScript vì dự án không cài kiểu dữ liệu của Node
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Damaged, keysOf, openBlob, plainSize, sealBlob, sealName } from "../../src/seal/rclone.ts";
import { recoveryText } from "../../src/seal/recovery.ts";
import { CODE, noise, OTHER } from "./seal-kit.ts";

const bytes = async (b) => new Uint8Array(await b.arrayBuffer());
/** Đối chiếu với rclone thật. Máy nào chưa cài thì bỏ qua, riêng trên CI thì bắt buộc phải có. */
const found = spawnSync("rclone", ["version"]).status === 0;
describe.skipIf(!found && !process.env.CI)("Đối chiếu với rclone thật", () => {
  let k;
  const root = mkdtempSync(join(tmpdir(), "zalokeep-rclone-")), dir = (n) => join(root, n);
  const rclone = (args, password = CODE, remote = dir("kho")) => execFileSync("rclone", [...args, "--config", dir("rclone.conf"), "--crypt-remote", remote, "--crypt-filename-encoding", "base64"], {
    env: { ...process.env, RCLONE_CRYPT_PASSWORD: execFileSync("rclone", ["obscure", password]).toString().trim() }, stdio: ["ignore", "pipe", "pipe"] });
  const put = (at, data) => { mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, data); };
  const sealed = (path) => path.split("/").map((p) => sealName(k, p)).join("/");
  const FILES = Object.fromEntries([
    ["999/backup.json", 20], ["999/conversations/g_1__nhom-gia-dinh/2026/2026-12-22.json", 65536], ["999/media/images/a.jpg", 65537], ["999/media/videos/b.mp4", 2 * 1048576 + 17], ["999/media/files/rong.txt", 0],
    ["999/media/files/Thông báo nghỉ lễ Tết của trường mầm non.pdf", 131072], [`999/media/files/${"n".repeat(171)}.pdf`, 9], ["999/media/files/bao-cao-v2026-12-22-140000-123.pdf", 5], ["_logs/1.jsonl", 7],
  ].map(([p, n]) => [p, noise(n)]));
  beforeAll(async () => {
    k = await keysOf(CODE);
    for (const [p, b] of Object.entries(FILES)) { put(dir(`kho/${sealed(p)}`), await bytes(await sealBlob(k, p, new Blob([b])))); put(dir(`thuong/${p}`), b); }
    put(dir("kho/_khochat-khoa.json"), "{}");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("rclone lấy lại được cả kho do extension ghi", () => {
    rclone(["copy", ":crypt:", dir("ra")]);
    for (const [p, b] of Object.entries(FILES)) expect(Buffer.compare(readFileSync(dir(`ra/${p}`)), b), p).toBe(0);
    expect(readdirSync(dir("ra")).sort()).toEqual(["999", "_logs"]); // file khoá ở dạng thường thì rclone bỏ qua
    rclone(["cryptcheck", dir("thuong"), ":crypt:"]);
  });
  it("extension đọc đúng tên và cỡ file do rclone ghi, nhưng không nhận nội dung vì thiếu dấu gắn đường dẫn", async () => {
    const at = dir("rclone-ghi"), p = "999/media/images/a.jpg";
    rclone(["copy", dir("thuong/999/media/images"), ":crypt:999/media/images"], CODE, at);
    expect(plainSize(statSync(join(at, sealed(p))).size)).toBe(65537);
    await expect(openBlob(k, p, new Blob([readFileSync(join(at, sealed(p)))]))).rejects.toBeInstanceOf(Damaged);
  });
  it("chạy đúng hai lệnh trong file mã khôi phục thì lấy lại được cả kho", () => {
    const at = dir("kho của tôi"), here = dir("noi-chay");
    execFileSync("cp", ["-r", dir("kho"), at]); mkdirSync(here);
    const lines = recoveryText(CODE, { path: "thử", remote: at, setup: "" }, "24/12/2026").split("\n").filter((l) => l.startsWith("rclone "));
    expect(lines).toHaveLength(2);
    for (const l of lines) execFileSync("sh", ["-c", l], { cwd: here, env: { ...process.env, RCLONE_CONFIG: join(here, "rclone.conf") }, stdio: ["ignore", "pipe", "pipe"] });
    for (const [p, b] of Object.entries(FILES)) expect(Buffer.compare(readFileSync(join(here, "ZaloKeep", p)), b), p).toBe(0);
  });
  it("sai mã thì rclone chỉ thấy kho trống, không báo lỗi: hướng dẫn phải nói trước điều này", () => {
    expect(rclone(["lsf", ":crypt:"], OTHER).toString()).toBe("");
  });
});
