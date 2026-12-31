/** Zalo ẩn trong trang ngầm: phần nối trong trang Zalo tự nhận ra mình nằm ở đâu, và đường dây hỏi đáp với nó */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT } from "../../src/app/consent.ts";
import { STAY_PORT } from "../../src/app/live.ts";
import { HIDDEN, PANEL_PORT, type Reply } from "../../src/zalo/protocol.ts";

vi.mock("../../src/zalo/beyond.ts", () => ({ beyond: () => {} }));
class Hub<T extends unknown[]> { list = new Set<(...a: T) => void>(); addListener = (f: (...a: T) => void) => void this.list.add(f); removeListener = (f: (...a: T) => void) => void this.list.delete(f); fire(...a: T) { for (const f of [...this.list]) f(...a); } }
const port = (name: string) => ({ name, sent: [] as { id: number; cmd: string }[], onMessage: new Hub<[unknown]>(), onDisconnect: new Hub<[]>(), postMessage(m: { id: number; cmd: string }) { this.sent.push(m); } });
let told: unknown[], joined: string[], hear: number, onConnect: Hub<[ReturnType<typeof port>]>;
beforeEach(() => {
  told = []; joined = []; hear = 0; onConnect = new Hub(); vi.resetModules();
  // Đã đồng ý và đã bật tự động: nơi nào được giữ đường nối tự lưu thì sẽ nối
  const stored: Record<string, unknown> = { agreed: { v: CONSENT }, settings: { daily: { on: true } } };
  vi.stubGlobal("chrome", { storage: { local: { get: async (k: string) => ({ [k]: stored[k] }), onChanged: { addListener: () => {} } } }, runtime: { id: "abc", getURL: (p: string) => `chrome-extension://abc/${p}`, sendMessage: async (m: unknown) => { told.push(m); }, connect: ({ name }: { name: string }) => { joined.push(name); return port(name); }, onConnect, onMessage: { addListener: () => { hear++; } } } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const at = async (parents: string[], name = "") => { vi.stubGlobal("location", { ancestorOrigins: parents }); vi.stubGlobal("window", { name }); await import("../../src/zalo/bridge.ts"); await new Promise((ok) => setTimeout(ok, 5)); return { told, joined, hear }; };

describe("Trang Zalo tự nhận ra mình nằm ở đâu", () => {
  const ME = "chrome-extension://abc", HERE = { to: "bg", type: "here" };
  it("ở tab: nghe câu hỏi, báo là vừa mở", async () => expect(await at([])).toEqual({ told: [HERE], joined: [STAY_PORT], hear: 1 }));
  it("trong side panel: nối ra, báo là vừa mở", async () => expect(await at([ME])).toEqual({ told: [HERE], joined: [PANEL_PORT, STAY_PORT], hear: 0 }));
  it("khung ẩn: nối ra đường riêng, không báo, để không tự bảo mình nhường chỗ", async () => expect(await at([ME], HIDDEN)).toEqual({ told: [], joined: [HIDDEN], hear: 0 }));
  it("nằm trong trang đăng nhập ở khung của ta: báo là chưa đăng nhập", async () => expect(await at(["https://id.zalo.me", ME])).toEqual({ told: [{ to: "offscreen", type: "zalo-out" }], joined: [], hear: 0 }));
  it("ở mọi chỗ khác thì im lặng", async () => { for (const p of [["https://id.zalo.me"], ["https://xau.example"], ["chrome-extension://khac"], ["https://xau.example", ME], [ME, ME]]) { vi.resetModules(); expect(await at(p, HIDDEN)).toEqual({ told: [], joined: [], hear: 0 }); } });
});

describe("Khung ẩn", () => {
  let frame: { src?: string; name?: string; removed?: true; load?: () => void };
  const make = async () => {
    frame = {}; vi.useFakeTimers({ now: 1_000_000 });
    vi.stubGlobal("document", { createElement: () => Object.assign(frame, { addEventListener: (_: string, f: () => void) => { frame.load = f; }, remove: () => { frame.removed = true; } }), body: { append: () => {} } });
    return new (await import("../../src/app/hidden.ts")).HiddenZalo();
  };
  it("hỏi đúng đường của mình, đóng thì câu đang hỏi được trả lời ngay", async () => {
    const h = await make(), panel = port(PANEL_PORT), p = port(HIDDEN); expect([frame.src, frame.name, h.state]).toEqual(["https://chat.zalo.me/", HIDDEN, "loading"]);
    expect(await h.ask("account", {})).toMatchObject({ ok: false, code: "no-zalo" }); onConnect.fire(panel); expect(h.state).toBe("loading"); onConnect.fire(p); expect(h.state).toBe("on");
    const a = h.ask("account", {}), b = h.ask("last", {}); expect(p.sent.map((m) => m.cmd)).toEqual(["account", "last"]); expect(panel.sent).toEqual([]);
    p.onMessage.fire({ id: p.sent[1]!.id, reply: { ok: true, value: [] } satisfies Reply }); expect(await b).toEqual({ ok: true, value: [] });
    h.close(); expect(await a).toMatchObject({ ok: false, code: "no-zalo" }); expect([frame.removed, onConnect.list.size]).toEqual([true, 0]);
  });
  it("Zalo không trả lời thì không đợi mãi", async () => { const h = await make(); onConnect.fire(port(HIDDEN)); const a = h.ask("account", {}); await vi.advanceTimersByTimeAsync(25_000); expect(await a).toMatchObject({ ok: false, code: "silent" }); });
  it("trang đăng nhập hiện thoáng qua thì chưa phải là đăng xuất", async () => {
    const h = await make(), p = port(HIDDEN); onConnect.fire(p); p.onDisconnect.fire(); h.signedOut(); expect(h.state).toBe("loading"); vi.advanceTimersByTime(1000); onConnect.fire(port(HIDDEN)); vi.advanceTimersByTime(9000); expect(h.state).toBe("on");
  });
  it("ở lại trang đăng nhập là chưa đăng nhập", async () => { const h = await make(); h.signedOut(); frame.load!(); vi.advanceTimersByTime(3001); expect(h.state).toBe("out"); expect(await h.ask("account", {})).toMatchObject({ ok: false, code: "login" }); });
  it("tải xong mà không phải Zalo, như lúc mất mạng, thì thôi đợi", async () => { const h = await make(); vi.advanceTimersByTime(30_000); expect(h.state).toBe("loading"); frame.load!(); vi.advanceTimersByTime(7999); expect(h.state).toBe("loading"); vi.advanceTimersByTime(2); expect(h.state).toBe("dead"); });
});
