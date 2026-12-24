import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { mirror } from "../../src/engine/mirror.ts";
import { checkDrive, cleanPath, DriveStore, newKnown } from "../../src/storage/drive.ts";
import { cleanClient, LostLogin, renew, signIn, type Login } from "../../src/storage/google.ts";
import type { Row } from "../../src/storage/ledger.ts";
import { sha256 } from "../../src/storage/sigv4.ts";
import { failure, FakeDrive } from "./fake-drive.ts";
import { say, ts, World } from "./kit.ts";

let g: FakeDrive, waits: number[];
const client = { clientId: "123-abc.apps.googleusercontent.com", clientSecret: "bi-mat" };
const wait = async (ms: number) => void waits.push(ms);
const token = () => { let t = ""; return async (fresh: boolean) => (t && !fresh ? t : (t = (await renew({ ...client, refreshToken: "r1" })).token)); };
const open = (known = newKnown(), stop?: AbortSignal) => new DriveStore("goc", token(), stop, wait, known);
const text = async (b: Blob | null) => b && b.text();
const count = (call: RegExp) => g.calls.filter((c) => call.test(c)).length;

beforeEach(() => {
  g = new FakeDrive(); waits = [];
  g.put("goc", { name: "ZaloKeep", mimeType: "application/vnd.google-apps.folder" });
  vi.stubGlobal("fetch", g.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe("Kho Google Drive", () => {
  it("hỏi tài khoản còn bao nhiêu chỗ; không giới hạn thì không có số", async () => {
    g.quota = { limit: "16106127360", usage: "13958643712" }; expect(await open().room()).toEqual({ limit: 16106127360, used: 13958643712 });
    g.quota = { usage: "5" }; expect(await open().room()).toBeNull();
    expect(count(/about$/)).toBe(2); expect(count(/files/)).toBe(0); // không đụng gì tới kho
  });
  it("ghi, đọc, hỏi có hay chưa, liệt kê; tên có dấu và ký tự lạ", async () => {
    const s = open(), name = "999/conversations/g_1__nhom/2026/ảnh (1) & 'b'\\c%20=~.json";
    expect(await s.read("999/a.json")).toBeNull(); expect(await s.has("999/a.json")).toBe(false); expect(await s.list("")).toEqual([]); expect(await s.files("999")).toEqual([]);
    await s.write("999/a.json", "một"); await s.write(name, "hai"); await s.write("999/rong", "");
    for (const x of [s, open()]) {
      expect(await text(await x.read("999/a.json"))).toBe("một"); expect(await text(await x.read(name))).toBe("hai"); expect(await x.read("999/rong")).toBeNull();
      expect(await x.has("999/a.json")).toBe(true); expect(await x.has("999/rong")).toBe(false); expect(await x.has("999/conversations")).toBe(false);
      expect((await x.list("999")).sort()).toEqual(["a.json", "conversations", "rong"]); expect(await x.list("999/khong-co")).toEqual([]);
      expect((await x.files("999")).map((f) => [f.path, f.size]).sort()).toEqual([["999/a.json", 5], [name, 3], ["999/rong", 0]].sort());
    }
    expect((await s.read("999/a.json"))!.type).toBe("application/json; charset=utf-8");
    await s.write("999/a.json", "một nữa");
    expect(g.text("ZaloKeep/999/a.json")).toBe("một nữa");
    expect(g.inside(g.get("ZaloKeep/999")!.id)).toHaveLength(3);
  });

  it("nhiều file cùng ghi vào thư mục chưa có: chỉ tạo một thư mục", async () => {
    const s = open();
    await Promise.all(Array.from({ length: 12 }, (_, i) => s.write(`999/media/images/${i}.jpg`, `ảnh ${i}`)));
    expect(g.inside("goc").map((f) => f.name)).toEqual(["999"]);
    expect(g.inside(g.get("ZaloKeep/999/media")!.id)).toHaveLength(1);
    expect(g.inside(g.get("ZaloKeep/999/media/images")!.id)).toHaveLength(12);
  });

  it("sắp đọc nhiều thư mục: hỏi gộp hai chục thư mục một lần, sau đó đọc không phải hỏi lại", async () => {
    const a = open(), dirs = Array.from({ length: 45 }, (_, i) => `999/conversations/g_${i}__x`);
    for (const [i, d] of dirs.entries()) await a.write(`${d}/info.json`, String(i));
    const s = open(); await s.list("999/conversations"); g.calls = [];
    await s.peek([...dirs, "999/conversations/g_la__x"]);
    expect(g.calls).toEqual(Array(3).fill("GET /drive/v3/files"));
    for (const [i, d] of dirs.entries()) expect(await text(await s.read(`${d}/info.json`))).toBe(String(i));
    expect(count(/^GET \/drive\/v3\/files$/)).toBe(3);
    await s.peek(dirs); expect(count(/^GET \/drive\/v3\/files$/)).toBe(3);
  });

  it("lượt đang ghi tin vào lần liệt kê vừa rồi; máy khác chen vào thì báo trùng, làm lại là thấy bản của máy kia", async () => {
    const path = "999/conversations/g_1__x/2026/2026-12-22.json", sure = () => new DriveStore("goc", token(), undefined, wait, newKnown(), true);
    await open().write("999/conversations/g_1__x/2026/2026-12-21.json", "hôm qua");
    const s = sure(); await s.list("999/conversations/g_1__x/2026"); g.calls = [];
    expect(await s.read(path)).toBeNull(); expect(g.calls).toEqual([]);
    await open().write(path, "máy kia");
    await expect(s.write(path, "máy này")).rejects.toMatchObject({ code: "conflict" });
    expect(await text(await s.read(path))).toBe("máy kia");
    await s.write(path, "gộp"); expect(g.text(`ZaloKeep/${path}`)).toBe("gộp");
    expect(g.inside(g.get("ZaloKeep/999/conversations/g_1__x/2026")!.id)).toHaveLength(2);
  });

  it("thư mục ảnh không bị liệt kê cả nghìn file; thư mục ngày chỉ liệt kê một lần", async () => {
    const a = open();
    for (let i = 1; i <= 9; i++) { await a.write(`999/conversations/g_1__x/2026/2026-12-0${i}.json`, `${i}`); await a.write(`999/media/images/${i}.jpg`, "x"); }
    const s = open(), folder = g.get("ZaloKeep/999/media/images")!.id, seen: string[] = [];
    g.meddle = (_c, u) => { seen.push(u.searchParams.get("q") ?? ""); return undefined; };
    g.calls = [];
    for (let i = 1; i <= 9; i++) { expect(await s.has(`999/media/images/${i}.jpg`)).toBe(true); expect(await text(await s.read(`999/conversations/g_1__x/2026/2026-12-0${i}.json`))).toBe(String(i)); }
    expect(seen.filter((q) => q.includes(folder)).every((q) => q.startsWith("name = "))).toBe(true);
    // gốc, 999, conversations, g_1__x, 2026: mỗi thư mục một lần. media: một lần. Chín ảnh: chín lần
    expect(count(/^GET \/drive\/v3\/files$/)).toBeLessThanOrEqual(15);
  });

  it("hai máy cùng ghi: máy đọc bản cũ không đè được bản mới", async () => {
    const a = open(), b = open();
    await a.write("x.json", "0"); await a.read("x.json"); await b.read("x.json");
    await b.write("x.json", "của b");
    await expect(a.write("x.json", "của a")).rejects.toMatchObject({ code: "conflict" });
    expect(await text(await a.read("x.json"))).toBe("của b");
    await a.write("x.json", "gộp"); await a.write("x.json", "gộp 2"); expect(await text(await b.read("x.json"))).toBe("gộp 2");
    await a.read("moi.json"); await b.read("moi.json"); await b.write("moi.json", "b");
    await expect(a.write("moi.json", "a")).rejects.toMatchObject({ code: "conflict" });
    expect(await text(await a.read("moi.json"))).toBe("b");
  });

  it("hai máy cùng tạo một lúc: cái tạo trước thắng, cái thừa vào thùng rác", async () => {
    const a = open();
    await a.read("999/d.json");
    // Máy kia tạo xong ngay trước lúc ta tạo, mà lần liệt kê của ta chưa thấy
    g.meddle = (c) => { if (c === "POST /upload/drive/v3/files") { g.meddle = () => undefined; g.put("kia", { name: "d.json", parents: [g.get("ZaloKeep/999")!.id], data: new TextEncoder().encode("máy kia") }); } return undefined; };
    await expect(a.write("999/d.json", "ta")).rejects.toMatchObject({ code: "conflict" });
    expect(g.inside(g.get("ZaloKeep/999")!.id).map((f) => f.id)).toEqual(["kia"]);
    expect(await text(await a.read("999/d.json"))).toBe("máy kia");
    g.meddle = (c) => { if (c === "POST /drive/v3/files") { g.meddle = () => undefined; g.put("tm-kia", { name: "moi", mimeType: "application/vnd.google-apps.folder", parents: ["goc"] }); } return undefined; };
    await a.write("moi/x.md", "chữ");
    expect(g.inside("tm-kia").map((f) => f.name)).toEqual(["x.md"]);
    expect(g.inside("goc").filter((f) => f.name === "moi")).toHaveLength(1);
  });

  it("gửi xong mới rớt mạng: gửi lại không thành hai file", async () => {
    const s = open(), lost = new Set(["POST /drive/v3/files", "POST /upload/drive/v3/files"]);
    g.meddle = (c) => (lost.delete(c) ? "lost" : undefined);
    await s.write("999/a.jpg", "ảnh");
    expect(g.inside("goc")).toHaveLength(1); expect(g.inside(g.get("ZaloKeep/999")!.id)).toHaveLength(1);
    expect(g.text("ZaloKeep/999/a.jpg")).toBe("ảnh"); expect(await s.has("999/a.jpg")).toBe(true);
  });

  it("file lớn chia phần, rớt giữa chừng thì gửi tiếp chỗ dở; ghi đè cũng vậy", async () => {
    const s = open(), big = new Uint8Array(21 * 1024 * 1024 + 7).map((_, i) => i % 251);
    let n = 0;
    g.meddle = (_c, u) => (u.searchParams.has("upload_id") ? ([undefined, "drop", undefined, "lost", undefined, failure(503, "backendError")] as const)[n++] : undefined);
    await s.write("999/v.mp4", big);
    expect(await sha256(g.get("ZaloKeep/999/v.mp4")!.data as Uint8Array<ArrayBuffer>)).toBe(await sha256(big));
    g.meddle = () => undefined;
    await s.write("999/v.mp4", big.slice(0, 6 * 1024 * 1024));
    expect(g.get("ZaloKeep/999/v.mp4")!.data.length).toBe(6 * 1024 * 1024);
    expect(g.inside(g.get("ZaloKeep/999")!.id)).toHaveLength(1);
  });

  it("Google giới hạn tốc độ thì chờ lâu dần; hết quyền giữa chừng thì tự xin lại", async () => {
    const s = open();
    let n = 0;
    g.meddle = (c) => (c.startsWith("POST /upload") && n++ < 4 ? failure(403, "userRateLimitExceeded") : undefined);
    await s.write("a.jpg", "1");
    expect(waits.map((w) => Math.round(Math.log2(w / 1000)))).toHaveLength(4); expect(waits[3]!).toBeGreaterThan(waits[0]! * 3);
    g.live.clear();
    await s.write("b.jpg", "2");
    expect(g.text("ZaloKeep/b.jpg")).toBe("2"); expect(g.issued).toBe(2);
  });

  it("vừa liệt kê thì ghi không hỏi lại từng tên, mà đọc vẫn thấy file trang khác vừa tạo", async () => {
    const s = open(), other = open();
    await s.write("999/a.md", "1"); await s.list("999");
    await other.write("999/b.md", "của trang khác");
    expect(await text(await s.read("999/b.md"))).toBe("của trang khác");
    g.calls = [];
    for (let i = 0; i < 10; i++) await s.write(`999/moi/${i}.md`, "x");
    expect(count(/^GET \/drive\/v3\/files$/)).toBeLessThanOrEqual(1); // xem lại một lần sau khi tạo thư mục
    expect(count(/^POST/)).toBe(11);
  });

  it("bấm Dừng lúc đang chờ thì dừng ngay", async () => {
    const stop = new AbortController(), s = new DriveStore("goc", token(), stop.signal, () => new Promise(() => {}));
    g.meddle = (c) => (c.startsWith("GET /drive/v3/files/goc") ? (setTimeout(() => stop.abort(), 5), failure(429, "rateLimitExceeded")) : undefined);
    await expect(s.list("")).rejects.toMatchObject({ name: "AbortError" });
  });

  it("báo lỗi dễ hiểu, và không ghi vào thư mục đang ở thùng rác", async () => {
    const fail = async (r: Response, m: object) => { g.meddle = (c) => (c.startsWith("POST /upload") ? r.clone() : undefined); await expect(open().write("x.jpg", "1")).rejects.toMatchObject(m); g.meddle = () => undefined; };
    await fail(failure(403, "storageQuotaExceeded"), { code: "full" });
    await fail(failure(403, "accessNotConfigured"), { code: "key", message: expect.stringContaining("chưa bật") });
    await fail(failure(403, "rateLimitExceeded"), { code: "network", message: expect.stringContaining("tốc độ") });
    await fail(failure(500, "backendError"), { code: "network" });
    await fail(failure(403, "domainPolicy"), { code: "key" });
    g.meddle = () => "drop";
    await expect(open().list("")).rejects.toMatchObject({ code: "network" });
    g.meddle = () => undefined;
    g.items.get("goc")!.trashed = true;
    const s = open();
    await expect(s.write("x.jpg", "1")).rejects.toMatchObject({ code: "missing", message: expect.stringContaining("thùng rác") });
    g.items.get("goc")!.trashed = false;
    await s.write("x.jpg", "1"); // khôi phục xong là dùng tiếp được
    g.items.clear();
    await expect(open().list("")).rejects.toMatchObject({ code: "missing" });
  });

  it("hơn một trang kết quả, và file bị xoá sau khi liệt kê", async () => {
    g.page = 3;
    const s = open();
    for (let i = 0; i < 8; i++) await s.write(`nhieu/${i}.md`, "1");
    expect(await open().list("nhieu")).toHaveLength(8); expect(await open().files("nhieu")).toHaveLength(8);
    g.items.delete(g.get("ZaloKeep/nhieu/3.md")!.id);
    expect(await s.read("nhieu/3.md")).toBeNull();
    await s.write("nhieu/3.md", "lại"); expect(g.text("ZaloKeep/nhieu/3.md")).toBe("lại");
  });

  it("chép kho sang một thư mục Drive khác: đủ file", async () => {
    const rows = new Map<string, Row>(), s = open();
    const files = { "999/backup.json": "{}", "999/conversations/g_1__a/2026/2026-12-22.json": "[1]", "999/media/images/a.jpg": "ảnh" };
    const from = open(newKnown());
    g.put("goc2", { name: "Moi", mimeType: "application/vnd.google-apps.folder" });
    for (const [p, d] of Object.entries(files)) await from.write(p, d);
    const to = new DriveStore("goc2", token(), undefined, wait), ledger = { all: async () => new Map(rows), put: async (p: string, r: Row) => { rows.set(p, r); }, putAll: async (l: Iterable<[string, Row]>) => { for (const [p, r] of l) rows.set(p, r); }, clear: async () => rows.clear() };
    expect(await mirror({ from: s, to, ledger, log: () => {}, signal: new AbortController().signal, onProgress: () => {} })).toMatchObject({ outcome: "done", failed: [], files: 3 });
    for (const [p, d] of Object.entries(files)) expect(g.text(`Moi/${p}`)).toBe(d);
  });

  it("chạy cả lượt backup, lần hai không ghi gì thêm", async () => {
    const w = new World(), day = "2026-12-22";
    w.now = ts(day, "20:00"); w.convs = [w.group("1", ts(day))]; w.local.g1 = [say(1, ts(day)), say(2, ts(day, "11:00"))];
    const place = newKnown();
    expect(await w.run("today", {}, { store: open(place), closing: open(place) })).toMatchObject({ outcome: "done", errors: [] });
    expect(JSON.parse(g.text(`ZaloKeep/999/conversations/g_1__nhom/2026/${day}.json`)!).messages).toHaveLength(2);
    const twice = [...g.items.values()].filter((f, i, all) => all.findIndex((x) => x.name === f.name && x.parents[0] === f.parents[0]) !== i);
    expect(twice).toEqual([]);
    const days = () => g.get(`ZaloKeep/999/conversations/g_1__nhom/2026/${day}.json`)!, was = days();
    expect(await w.run("today", {}, { store: open(), closing: open() })).toMatchObject({ outcome: "done", errors: [] });
    expect(days()).toBe(was);
  });
});

describe("Nối với Google", () => {
  it("tạo thư mục một lần; máy khác, hay đã kéo thư mục đi chỗ khác và đổi tên, vẫn tìm lại đúng", async () => {
    const a = await checkDrive(token(), "Backup/Zalo", new Date(0), wait as () => Promise<void>);
    expect(g.get("Backup/Zalo")!.id).toBe(a.rootId); expect(a.found.accounts).toBe(0); expect(g.get("Backup/Zalo/_khochat.json")).toBeTruthy();
    g.put("rieng", { name: "Riêng", mimeType: "application/vnd.google-apps.folder" });
    g.put("tk", { name: "111222333", mimeType: "application/vnd.google-apps.folder", parents: [a.rootId] });
    g.put(a.rootId, { parents: ["rieng"], name: "Tên mới" });
    expect(await checkDrive(token(), "Backup/Zalo", new Date(1), wait as () => Promise<void>)).toMatchObject({ rootId: a.rootId, found: { accounts: 1, lock: null } });
    expect((await checkDrive(token(), "Khác", new Date(1), wait as () => Promise<void>)).rootId).not.toBe(a.rootId);
    expect([cleanPath(" /a//b\\c/ "), cleanPath(""), cleanPath("../x")]).toEqual(["a/b/c", "ZaloKeep", "x"]);
  });

  const flow = (answer: (u: URL) => string | undefined) => {
    const asked: URL[] = [];
    vi.stubGlobal("chrome", { identity: { getRedirectURL: () => "https://abc.chromiumapp.org/", launchWebAuthFlow: async ({ url }: { url: string }) => { asked.push(new URL(url)); return answer(new URL(url)); } } });
    return asked;
  };
  it("đăng nhập: chỉ xin quyền drive.file, có mã chống giả mạo, đổi được quyền dài hạn", async () => {
    const asked = flow((u) => `https://abc.chromiumapp.org/?state=${u.searchParams.get("state")}&code=ma-1&scope=x`);
    const r = await signIn(client);
    expect(r).toMatchObject({ login: { ...client, refreshToken: "r1" }, email: "thu@example.com", access: { token: "t1" } });
    const p = asked[0]!.searchParams;
    expect([p.get("scope"), p.get("access_type"), p.get("response_type"), p.get("code_challenge_method"), p.get("redirect_uri")]).toEqual(["https://www.googleapis.com/auth/drive.file", "offline", "code", "S256", "https://abc.chromiumapp.org/"]);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(g.asked[0]!.get("code_verifier")!));
    expect(p.get("code_challenge")).toBe(btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
    // Đăng nhập lại sau khi bị thu quyền: không được mang theo dấu "đã mất quyền"
    expect((await signIn({ ...client, refreshToken: "cu", lost: true } as Login, "thu@example.com")).login).toEqual({ ...client, refreshToken: "r1" });
    expect([asked[1]!.searchParams.get("login_hint"), asked[1]!.searchParams.get("prompt")]).toEqual(["thu@example.com", "consent"]);
  });
  it("đăng nhập hỏng thì nói rõ vì sao", async () => {
    flow(() => undefined); await expect(signIn(client)).rejects.toThrow("redirect_uri_mismatch");
    flow(() => "https://abc.chromiumapp.org/?error=access_denied"); await expect(signIn(client)).rejects.toThrow("chưa cho phép");
    flow(() => "https://abc.chromiumapp.org/?state=gia&code=ma-1"); await expect(signIn(client)).rejects.toThrow("Hãy thử lại");
    flow((u) => `https://abc.chromiumapp.org/?state=${u.searchParams.get("state")}&code=ma-1`); await expect(signIn({ ...client, clientSecret: "sai" })).rejects.toThrow("Client secret không đúng");
    expect(() => cleanClient({ clientId: "abc", clientSecret: "x" })).toThrow("không đúng dạng"); expect(() => cleanClient({ ...client, clientSecret: " " })).toThrow("Chưa điền");
    expect(cleanClient({ clientId: ` ${client.clientId}\n`, clientSecret: " bi-mat " })).toEqual(client);
  });
  it("quyền bị thu thì báo phải đăng nhập lại; rớt mạng thì không", async () => {
    g.refresh.clear();
    await expect(renew({ ...client, refreshToken: "r1" })).rejects.toBeInstanceOf(LostLogin);
    g.meddle = () => "drop";
    const e = await renew({ ...client, refreshToken: "r1" }).catch((x) => x);
    expect(e).toMatchObject({ code: "network" }); expect(e).not.toBeInstanceOf(LostLogin);
  });
});
