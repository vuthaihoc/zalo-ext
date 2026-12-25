/** Ổ đĩa gần đầy: blob() của Chrome hỏng y như lúc mất mạng, nên phải đọc lại bằng cách khác */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DriveStore, newKnown } from "../../src/storage/drive.ts";
import { renew } from "../../src/storage/google.ts";
import { cleanConfig, S3Store } from "../../src/storage/s3.ts";
import { FakeDrive } from "./fake-drive.ts";

const lost = () => Promise.reject(new TypeError("Failed to fetch")), quick = async () => {};
/** Câu trả lời mà blob() hỏng; cut: mạng đứt nên cách nào cũng hỏng */
const low = (r: Response, cut = false) => { if (r.ok) { r.blob = lost; if (cut) r.arrayBuffer = lost; } return r; };
const s3 = (stop?: AbortSignal) => new S3Store(cleanConfig({ endpoint: "http://127.0.0.1:9", region: "", bucket: "kho", prefix: "zalo", accessKeyId: "a", secretAccessKey: "b" }), stop, quick);
const token = async () => (await renew({ clientId: "123-abc.apps.googleusercontent.com", clientSecret: "bi-mat", refreshToken: "r1" })).token;
const drive = () => new DriveStore("goc", token, undefined, quick, newKnown());
const fake = () => { const g = new FakeDrive(); g.put("goc", { name: "ZaloKeep", mimeType: "application/vnd.google-apps.folder" }); return g; };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Đọc file lớn khi ổ đĩa gần đầy", () => {
  it("S3: xin lại một lần rồi đọc vào bộ nhớ, đủ nội dung", async () => {
    let n = 0; vi.stubGlobal("fetch", async () => { n++; return low(new Response("nội dung", { headers: { etag: '"e"' } })); });
    const b = await s3().read("999/media/videos/v.mp4"); expect(await b!.text()).toBe("nội dung"); expect(b!.type).toBe("video/mp4"); expect(n).toBe(2);
  });
  it("S3: ổ còn chỗ thì chỉ xin một lần", async () => {
    let n = 0; vi.stubGlobal("fetch", async () => { n++; return new Response("x"); }); expect(await (await s3().read("a.json"))!.text()).toBe("x"); expect(n).toBe(1);
  });
  it("S3: mạng đứt thật thì vẫn báo mất kết nối, không xin mãi", async () => {
    let n = 0; vi.stubGlobal("fetch", async () => { n++; return low(new Response("x"), true); });
    await expect(s3().read("a.json")).rejects.toMatchObject({ code: "network", message: "Mất kết nối khi đang đọc từ kho." }); expect(n).toBe(2);
  });
  it("S3: file vừa bị xoá giữa hai lần xin thì coi như không có", async () => {
    let n = 0; vi.stubGlobal("fetch", async () => (n++ ? new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 }) : low(new Response("x")))); expect(await s3().read("a.json")).toBeNull();
  });
  it("bấm dừng giữa chừng thì không xin lại", async () => {
    const stop = new AbortController(); let n = 0; vi.stubGlobal("fetch", async () => { n++; const r = new Response("x"); r.blob = () => { stop.abort(); return lost(); }; return r; });
    await expect(s3(stop.signal).read("a.json")).rejects.toMatchObject({ name: "AbortError" }); expect(n).toBe(1);
  });
  it("hết cả chỗ trong bộ nhớ thì báo ổ gần đầy, không báo mất mạng", async () => {
    vi.stubGlobal("fetch", async () => low(new Response("x"))); vi.spyOn(Blob.prototype, "slice").mockImplementation(() => ({ arrayBuffer: () => Promise.reject(new DOMException("", "NotReadableError")) }) as unknown as Blob);
    await expect(s3().read("a.json")).rejects.toMatchObject({ code: "full", message: expect.stringContaining("Ổ đĩa máy này gần đầy") });
  });
  it("Google Drive: cũng xin lại rồi đọc được; mạng đứt thật thì báo mất kết nối", async () => {
    const g = fake(); vi.stubGlobal("fetch", g.fetch); await drive().write("999/media/videos/v.mp4", "phim");
    const via = (cut: boolean) => vi.stubGlobal("fetch", async (u: string | URL, o?: RequestInit) => { const r = await g.fetch(u as string, o); return String(u).includes("alt=media") ? low(r, cut) : r; });
    via(false); expect(await (await drive().read("999/media/videos/v.mp4"))!.text()).toBe("phim");
    via(true); await expect(drive().read("999/media/videos/v.mp4")).rejects.toMatchObject({ code: "network", message: "Mất kết nối khi đang đọc từ Google Drive." });
  });
});
