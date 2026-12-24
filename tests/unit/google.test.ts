import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerToken, chromeToken, hasChromeLogin, LostLogin, quietToken } from "../../src/storage/google.ts";
import { FakeDrive } from "./fake-drive.ts";

const own = { by: "own" as const, clientId: "123-abc.apps.googleusercontent.com", clientSecret: "bi-mat", refreshToken: "" };
const SCOPE = "https://www.googleapis.com/auth/drive.file";
let g: FakeDrive, kv: Map<string, unknown>, windows: string[];
/** Chrome giả: đang đăng nhập hay chưa, và những gì đã được gọi */
let me: { on: boolean; error?: string; asked: boolean[]; removed: string[]; token: string; said: unknown[] };

/** IndexedDB vừa đủ cho place.ts: một kho kv, đọc và ghi */
const fakeDb = () => ({
  open: () => {
    const r: Record<string, unknown> = {}, done = (o: Record<string, unknown>, k: string) => setTimeout(() => (o[k] as (() => void) | undefined)?.());
    r.result = {
      close: () => {},
      transaction: () => {
        const t: Record<string, unknown> = { objectStore: () => ({ get: (k: string) => ({ result: structuredClone(kv.get(k)) }), put: (v: unknown, k: string) => { kv.set(k, structuredClone(v)); return { result: k }; }, delete: (k: string) => { kv.delete(k); return {}; } }) };
        done(t, "oncomplete");
        return t;
      },
    };
    done(r, "onsuccess");
    return r;
  },
});
const place = async () => { vi.resetModules(); return import("../../src/storage/place.ts"); };

beforeEach(() => {
  g = new FakeDrive(); kv = new Map(); windows = [];
  me = { on: true, asked: [], removed: [], token: "c1", said: [] };
  g.live.add("c1");
  const identity = {
    getAuthToken: async ({ interactive }: { interactive: boolean }) => {
      me.asked.push(interactive);
      if (me.error) throw new Error(me.error);
      if (!me.on && !interactive) throw new Error("OAuth2 not granted or revoked.");
      me.on = true;
      return { token: me.token, grantedScopes: [SCOPE] };
    },
    removeCachedAuthToken: async ({ token }: { token: string }) => { me.removed.push(token); if (token === me.token) { me.token = `${token}+`; g.live.add(me.token); } },
    getRedirectURL: () => "https://abc.chromiumapp.org/",
    launchWebAuthFlow: async ({ url }: { url: string }) => { windows.push(url); return `https://abc.chromiumapp.org/?state=${new URL(url).searchParams.get("state")}&code=ma-1`; },
  };
  vi.stubGlobal("fetch", g.fetch);
  vi.stubGlobal("__DRIVE__", true);
  vi.stubGlobal("indexedDB", fakeDb());
  vi.stubGlobal("chrome", { identity, runtime: { id: "abcdef", getManifest: () => ({ oauth2: { client_id: "x" } }) }, storage: { local: { set: async (x: unknown) => void me.said.push(x) } } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Đăng nhập bằng tài khoản Google của Chrome", () => {
  it("chỉ mở cửa sổ khi người dùng bấm; quyền bị từ chối thì bảo Chrome quên trước khi xin cái mới", async () => {
    expect(await chromeToken()).toMatchObject({ token: "c1" });
    expect(await chromeToken(undefined, true)).toMatchObject({ token: "c1" });
    expect(await chromeToken("c1")).toMatchObject({ token: "c1+" });
    expect([me.asked, me.removed]).toEqual([[false, true, false], ["c1"]]);
  });

  it("câu báo lỗi của Chrome thành lời dễ hiểu, và biết lỗi nào phải đăng nhập lại", async () => {
    const say = async (error: string) => { me.error = error; return chromeToken(undefined, true).catch((e) => e); };
    const lost = async (error: string, text: string) => { const e = await say(error); expect(e).toBeInstanceOf(LostLogin); expect(e.message).toContain(text); };
    await lost("OAuth2 request failed: Service responded with error: 'bad client id: 1-a.apps.googleusercontent.com'", "Item ID là abcdef");
    await lost("The user turned off browser signin", "chrome://settings/syncSetup");
    for (const m of ["OAuth2 not granted or revoked.", "The user is not signed in.", "OAuth2 request failed: Invalid credentials (1)."]) await lost(m, "đăng nhập lại");
    const plain = async (error: string, code: string, text: string) => { const e = await say(error); expect(e).not.toBeInstanceOf(LostLogin); expect(e).toMatchObject({ code, message: expect.stringContaining(text) }); };
    await plain("OAuth2 request failed: Connection failed (-106).", "network", "Kiểm tra mạng");
    await plain("Authorization page could not be loaded.", "network", "Kiểm tra mạng");
    await plain("The user did not approve access.", "key", "chưa cho phép");
    await plain("Function unsupported.", "key", "Hãy dùng Client ID riêng");
  });

  it("Chrome im lặng quá lâu thì coi như mất mạng, không treo lượt backup", async () => {
    vi.useFakeTimers();
    chrome.identity.getAuthToken = (() => new Promise(() => {})) as never;
    const e = chromeToken().catch((x) => x);
    await vi.advanceTimersByTimeAsync(30_001);
    expect(await e).toMatchObject({ code: "network" });
  });

  it("trang chạy ngầm nhờ service worker lấy quyền hộ, giữ nguyên loại lỗi", async () => {
    const sent: unknown[] = [], worker = chrome.identity;
    const ask = async (m: { old?: string }) => { sent.push(m); const c = chrome as unknown as { identity?: unknown }; c.identity = worker; try { return structuredClone(await answerToken(m.old)); } finally { c.identity = undefined; } };
    Object.assign(chrome, { identity: undefined }); Object.assign(chrome.runtime, { sendMessage: ask });
    expect(hasChromeLogin()).toBe(false);
    expect(await quietToken("c1")).toMatchObject({ token: "c1+" });
    expect(sent).toEqual([{ to: "bg", type: "google", old: "c1" }]);
    me.on = false;
    await expect(quietToken()).rejects.toBeInstanceOf(LostLogin);
    me.error = "Connection failed (-106).";
    const e = await quietToken().catch((x) => x);
    expect(e).toMatchObject({ code: "network" }); expect(e).not.toBeInstanceOf(LostLogin);
    Object.assign(chrome.runtime, { sendMessage: async () => null });
    await expect(quietToken()).rejects.toMatchObject({ code: "network" });
  });

  it("nối một lần là dùng được; không cất quyền nào của Google; hết quyền giữa chừng thì tự xin lại", async () => {
    const p = await place(), { config, accounts } = await p.connectDrive({ by: "chrome" }, "Backup/Zalo");
    expect(config).toMatchObject({ clientId: "chrome", email: "thu@example.com", path: "Backup/Zalo" }); expect(accounts).toBe(0);
    expect(g.get("Backup/Zalo")!.id).toBe(config.rootId);
    await p.useSpot({ kind: "drive", config });
    expect(JSON.stringify([...kv])).not.toContain("c1");
    expect(await p.loadDrive()).toMatchObject({ clientSecret: "", refreshToken: "" });
    const now = (await p.loadPlace())!;
    expect(await now.allowed()).toBe("granted");
    g.live.delete("c1");
    await now.open().write("a.md", "1");
    expect(g.text("Backup/Zalo/a.md")).toBe("1"); expect(me.removed).toEqual(["c1"]); expect(me.asked.filter(Boolean)).toHaveLength(1);
  });

  it("mất đăng nhập thì báo; Chrome đăng nhập lại rồi thì tự nhận ra, không bắt bấm", async () => {
    const p = await place(), { config } = await p.connectDrive({ by: "chrome" }, "");
    await p.useSpot({ kind: "drive", config });
    g.live.clear(); me.on = false;
    const now = (await p.loadPlace())!;
    await expect(now.open().list("")).rejects.toMatchObject({ code: "key" });
    vi.useFakeTimers({ toFake: ["Date"] });
    expect(await now.allowed()).toBe("prompt");
    const n = me.asked.length;
    expect(await now.allowed()).toBe("prompt"); expect(me.asked).toHaveLength(n); // vừa hỏi xong thì thôi
    me.on = true; g.live.add(me.token);
    vi.setSystemTime(Date.now() + 61_000);
    expect(await now.allowed()).toBe("granted");
    expect(await now.allowed()).toBe("granted"); expect(me.asked).toHaveLength(n + 1); // đã xoá dấu mất quyền
    expect(await now.open().list("")).toEqual(["_khochat.json"]);
  });

  it("đăng nhập lại nhầm tài khoản khác thì nói rõ, không nhận", async () => {
    const p = await place(), { config } = await p.connectDrive({ by: "chrome" }, "");
    await expect(p.signInAgain({ ...config, email: "cu@example.com" })).rejects.toThrow("cu@example.com");
    await p.signInAgain(config);
    expect(me.said).toHaveLength(1);
  });
});

describe("Client ID của riêng người dùng", () => {
  it("có refresh token thì nối luôn, không mở cửa sổ nào; mở lại mẫu vẫn thấy đủ", async () => {
    const p = await place(), { config } = await p.connectDrive({ ...own, refreshToken: " r1\n" }, "");
    await p.useSpot({ kind: "drive", config });
    expect(windows).toEqual([]); expect(me.asked).toEqual([]);
    expect(config).toMatchObject({ clientId: own.clientId, email: "thu@example.com", path: "ZaloKeep" });
    expect(await p.loadDrive()).toMatchObject({ clientSecret: "bi-mat", refreshToken: "r1" });
    await (await p.loadPlace())!.open().write("a.md", "1"); expect(g.text("ZaloKeep/a.md")).toBe("1");
  });

  it("không có refresh token thì mở cửa sổ đăng nhập như cũ, và không khoe token ra mẫu", async () => {
    const p = await place(), { config } = await p.connectDrive(own, "");
    await p.useSpot({ kind: "drive", config });
    expect(windows).toHaveLength(1);
    expect(await p.loadDrive()).toMatchObject({ clientSecret: "bi-mat", refreshToken: "" });
  });

  it("refresh token sai, của Client khác, hay thiếu quyền Drive: nói đúng vì sao và không nối", async () => {
    const p = await place(), no = (refreshToken: string) => p.connectDrive({ ...own, refreshToken }, "");
    await expect(no("sai")).rejects.toThrow("không nhận refresh token này");
    const answer = (status: number, body: object) => { g.meddle = (c) => (c === "POST /token" ? new Response(JSON.stringify(body), { status }) : undefined); };
    answer(401, { error: "unauthorized_client" }); await expect(no("r1")).rejects.toThrow("không phải của Client ID");
    answer(200, { access_token: "t9", scope: "https://www.googleapis.com/auth/calendar" }); await expect(no("r1")).rejects.toThrow("drive.file");
    expect(kv.size).toBe(0);
    g.live.add("t9");
    answer(200, { access_token: "t9", scope: "https://www.googleapis.com/auth/drive openid" }); expect((await no("r1")).config.email).toBe("thu@example.com");
  });

  it("refresh token đã dán bị thu quyền: báo phải dán lại, không tự mở cửa sổ", async () => {
    const p = await place(), { config } = await p.connectDrive({ ...own, refreshToken: "r1" }, "");
    await p.useSpot({ kind: "drive", config });
    g.refresh.clear(); g.live.clear();
    const now = (await p.loadPlace())!;
    await expect(now.open().list("")).rejects.toMatchObject({ code: "key" });
    expect(await now.allowed()).toBe("prompt"); expect(await now.allow()).toBe("denied");
    await expect(p.signInAgain(config)).rejects.toThrow("dán refresh token mới");
    expect(windows).toEqual([]);
    g.refresh.add("r2");
    await p.connectDrive({ ...own, refreshToken: "r2" }, "");
    expect(await now.allowed()).toBe("granted");
  });
});
