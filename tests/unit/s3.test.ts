import { describe, expect, it } from "vitest";
import { mirror } from "../../src/engine/mirror.ts";
import type { Row } from "../../src/storage/ledger.ts";
import { cleanConfig, S3Store, type S3Config } from "../../src/storage/s3.ts";
import { sha256, sign } from "../../src/storage/sigv4.ts";

describe("Chữ ký S3", () => {
  // Ví dụ mẫu trong tài liệu "Signature Calculations for the Authorization Header" của AWS
  const keys = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1" }, now = new Date("2013-05-24T00:00:00Z"), host = "examplebucket.s3.amazonaws.com";
  it("khớp ví dụ GET của AWS", async () => {
    const h = await sign(keys, { method: "GET", host, path: "/test.txt", query: {}, bodyHash: await sha256(""), now, headers: { range: "bytes=0-9" } });
    expect(h.authorization).toContain("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
  });
  it("khớp ví dụ liệt kê của AWS", async () => {
    const h = await sign(keys, { method: "GET", host, path: "/", query: { prefix: "J", "max-keys": "2" }, bodyHash: await sha256(""), now });
    expect(h.authorization).toContain("Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
  });
});

describe("Cấu hình S3", () => {
  const c = (x: Partial<S3Config>) => { const { endpoint, region, bucket, prefix } = cleanConfig({ endpoint: "", region: "", bucket: "kho", prefix: "", accessKeyId: "a", secretAccessKey: "b", ...x }); return [endpoint, region, bucket, prefix]; };
  it("tự sửa những gì hay gõ sai", () => {
    expect(c({ region: "ap-southeast-1", prefix: "/ca-nhan//zalo/" })).toEqual(["https://s3.ap-southeast-1.amazonaws.com", "ap-southeast-1", "kho", "ca-nhan/zalo/"]);
    expect(c({ endpoint: "abc.r2.cloudflarestorage.com/kho", bucket: " kho " })).toEqual(["https://abc.r2.cloudflarestorage.com", "auto", "kho", ""]);
    expect(c({ endpoint: "127.0.0.1:9000", prefix: "a\\b" })).toEqual(["http://127.0.0.1:9000", "us-east-1", "kho", "a/b/"]);
    expect(c({ endpoint: "https://kho.s3.eu-west-1.amazonaws.com", bucket: "s3://kho/x" })).toEqual(["https://s3.eu-west-1.amazonaws.com", "eu-west-1", "kho", ""]);
    expect(c({ prefix: "../../x" })[3]).toBe("x/");
    expect(() => c({ endpoint: "https://" })).toThrow();
  });
});

declare const process: { env: Record<string, string | undefined> };
/** Chạy với máy chủ thật: KHOCHAT_S3=http://127.0.0.1:19000 npx vitest run tests/unit/s3.test.ts */
const url = process.env.KHOCHAT_S3;
describe.runIf(url)("Với máy chủ S3 thật", () => {
  const config: S3Config = cleanConfig({ endpoint: url ?? "", region: "", bucket: process.env.KHOCHAT_S3_BUCKET ?? "kho-thu", prefix: `thu/${Date.now()}`, accessKeyId: process.env.KHOCHAT_S3_KEY ?? "", secretAccessKey: process.env.KHOCHAT_S3_SECRET ?? "" });
  const open = (x: Partial<S3Config> = {}) => new S3Store({ ...config, ...x }, undefined, async () => {});
  const text = async (b: Blob | null) => b && b.text();
  it("ghi, đọc, hỏi có hay chưa, liệt kê; tên có dấu và ký tự lạ", async () => {
    const s = open(), name = "999/conversations/g_1__nhom/2026/ảnh (1) & 'b'+c%20=~.json";
    expect(await s.read("999/a.json")).toBeNull(); expect(await s.has("999/a.json")).toBe(false); expect(await s.list("")).toEqual([]);
    await s.write("999/a.json", "một"); await s.write(name, "hai"); await s.write("999/rong", "");
    expect(await text(await s.read("999/a.json"))).toBe("một"); expect(await text(await s.read(name))).toBe("hai"); expect(await s.read("999/rong")).toBeNull();
    expect(await s.has("999/a.json")).toBe(true); expect(await s.has("999/rong")).toBe(false);
    expect((await s.list("999")).sort()).toEqual(["a.json", "conversations", "rong"]); expect(await s.list("999/conversations/g_1__nhom/2026")).toEqual([name.split("/").at(-1)]);
  });
  it("hai máy cùng ghi: máy đọc bản cũ không đè được bản mới", async () => {
    const a = open(), b = open();
    await a.write("x.json", "0"); await a.read("x.json"); await b.read("x.json");
    await b.write("x.json", "của b");
    await expect(a.write("x.json", "của a")).rejects.toMatchObject({ code: "conflict" });
    expect(await text(await a.read("x.json"))).toBe("của b");
    await a.write("x.json", "gộp"); await a.write("x.json", "gộp 2"); expect(await text(await b.read("x.json"))).toBe("gộp 2");
    await a.read("moi.json"); await b.read("moi.json"); await b.write("moi.json", "b"); await expect(a.write("moi.json", "a")).rejects.toMatchObject({ code: "conflict" });
  });
  it("chuyển kho giữa hai nơi trên S3: đủ file, tên lạ, dừng rồi chép tiếp không ghi lại", async () => {
    const a = open({ prefix: `${config.prefix}cu/` }), b = open({ prefix: `${config.prefix}moi/` }), rows = new Map<string, Row>(), big = new Uint8Array(9 * 1024 * 1024).fill(7);
    const ledger = { all: async () => new Map(rows), put: async (p: string, r: Row) => { rows.set(p, r); }, putAll: async (l: Iterable<[string, Row]>) => { for (const [p, r] of l) rows.set(p, r); }, clear: async () => rows.clear() };
    const name = "999/conversations/g_1__nhom/ảnh (1) & 'b'+c%20=~<x>.json", files: [string, string | Uint8Array<ArrayBuffer>][] = [["999/backup.json", "{}"], [name, "hai"], ["999/media/v.mp4", big], ["_logs/1.jsonl", "log"], ["rieng/x.txt", "không chép"], ...Array.from({ length: 1005 }, (_, i): [string, string] => [`999/conversations/g_1__nhom/2026/${i}.json`, `ngày ${i}`])];
    for (let i = 0; i < files.length; i += 100) await Promise.all(files.slice(i, i + 100).map(([p, d]) => a.write(p, d)));
    const go = (signal: AbortSignal, onProgress: (p: { files: number }) => void = () => {}) => mirror({ from: a, to: b, ledger, log: () => {}, signal, onProgress });
    const stop = new AbortController();
    expect((await go(stop.signal, (p) => { if (p.files > 300) stop.abort(); })).outcome).toBe("stopped");
    const done = [...rows.values()].filter((r) => r.ok).length; expect(done).toBeGreaterThan(299); expect(done).toBeLessThan(1000);
    const r = await go(new AbortController().signal);
    expect(r).toMatchObject({ outcome: "done", failed: [], files: files.length - 2, totalFiles: files.length - 2 });
    expect(await text(await b.read(name))).toBe("hai"); expect(await b.read("rieng/x.txt")).toBeNull(); expect((await b.read("999/media/v.mp4"))!.size).toBe(big.length);
    expect((await b.files("999")).map((f) => [f.path, f.size]).sort()).toEqual((await a.files("999")).map((f) => [f.path, f.size]).sort());
  }, 60_000);
  it("file lớn chia phần, liệt kê hơn 1.000 mục", async () => {
    const s = open(), big = new Uint8Array(41 * 1024 * 1024); for (let i = 0; i < big.length; i += 997) big[i] = i % 251;
    await s.write("video.mp4", big);
    const back = new Uint8Array(await (await s.read("video.mp4"))!.arrayBuffer());
    expect(await sha256(back)).toBe(await sha256(big));
    const names = Array.from({ length: 1100 }, (_, i) => `n${i}`);
    for (let i = 0; i < names.length; i += 100) await Promise.all(names.slice(i, i + 100).map((n) => s.write(`nhieu/${n}`, "1")));
    expect((await s.list("nhieu")).length).toBe(1100);
  }, 60_000);
  it("báo lỗi dễ hiểu", async () => {
    await expect(open({ accessKeyId: "sai" }).list("")).rejects.toMatchObject({ code: "key", message: "Access key không đúng hoặc đã bị xoá." });
    await expect(open({ secretAccessKey: "sai-bet-nhe" }).list("")).rejects.toMatchObject({ code: "key", message: "Secret key không đúng." });
    // Khoá đủ quyền thì biết là không có bucket, khoá tối thiểu thì chỉ biết là không được phép
    for (const s of [open({ bucket: "khong-co-that" }).list(""), open({ bucket: "khong-co-that" }).read("x")]) await expect(s).rejects.toMatchObject({ message: expect.stringContaining("khong-co-that") });
    await expect(open({ prefix: "ngoai-pham-vi/" }).write("x", "1")).rejects.toMatchObject({ code: "key", message: expect.stringContaining("ngoai-pham-vi/") });
    await expect(open({ endpoint: "http://127.0.0.1:1" }).list("")).rejects.toMatchObject({ code: "network" });
  });
});
