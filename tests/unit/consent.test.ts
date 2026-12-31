import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT, isAgreed } from "../../src/app/consent.ts";
import type { Reply } from "../../src/zalo/protocol.ts";

vi.mock("../../src/zalo/beyond.ts", () => ({ beyond: (ask: Ask) => { inPage = ask; } }));
type Ask = (cmd: string, args: unknown) => Promise<Reply>;
let inPage: Ask, fromTab: Ask, stored: Record<string, unknown>, broken: boolean, asked: string[], told: unknown[], links: { name: string; open: boolean; cut: () => void }[], changed: (c: object) => void;

beforeEach(async () => {
  stored = {}; asked = []; told = []; broken = false; links = [];
  const page = new EventTarget();
  // Bộ đọc trong trang Zalo: ghi lại mọi câu hỏi tới được nó
  page.addEventListener("khochat-backup:ask", (e) => {
    const { id, cmd } = JSON.parse((e as CustomEvent<string>).detail) as { id: string; cmd: string };
    asked.push(cmd);
    page.dispatchEvent(new CustomEvent("khochat-backup:answer", { detail: JSON.stringify({ id, reply: { ok: true, value: cmd } }) }));
  });
  vi.stubGlobal("document", page);
  vi.stubGlobal("location", { ancestorOrigins: [] });
  vi.stubGlobal("chrome", {
    runtime: { id: "abc", connect: ({ name }: { name: string }) => { let hear = () => {}; const l = { name, open: true, cut: () => { l.open = false; hear(); } }; links.push(l); return { disconnect: () => { l.open = false; }, onDisconnect: { addListener: (f: () => void) => { hear = f; } } }; }, getURL: (p: string) => `chrome-extension://abc/${p}`, sendMessage: async (m: unknown) => { told.push(m); }, onMessage: { addListener: (hear: (m: unknown, s: unknown, reply: (r: Reply) => void) => void) => { fromTab = (cmd, args) => new Promise((r) => hear({ to: "zalo", cmd, args }, {}, r)); } } },
    storage: { local: { get: async (key: string) => { if (broken) throw new Error("Extension context invalidated."); return { [key]: stored[key] }; }, onChanged: { addListener: (f: (c: object) => void) => { changed = f; } } } },
  });
  vi.resetModules();
  await import("../../src/zalo/bridge.ts");
});
afterEach(() => vi.unstubAllGlobals());

describe("Đồng ý trước khi đọc", () => {
  it("chưa đồng ý thì không câu hỏi nào tới được Zalo, dù từ service worker hay từ trang Zalo", async () => {
    for (const ask of [fromTab, inPage]) for (const cmd of ["account", "conversations", "messages", "current", "open"]) expect(await ask(cmd, {})).toMatchObject({ ok: false, code: "consent" });
    expect(asked).toEqual([]);
  });
  it("trang Zalo chỉ tự báo là vừa mở, không kèm gì khác", () => expect(told).toEqual([{ to: "bg", type: "here" }]));
  it("đồng ý xong thì đọc được ngay, không phải tải lại trang", async () => {
    await fromTab("account", {});
    stored.agreed = { v: CONSENT, at: "2026-12-24T00:00:00.000Z" };
    expect(await fromTab("account", {})).toEqual({ ok: true, value: "account" });
    expect(await inPage("current", {})).toEqual({ ok: true, value: "current" });
    expect(asked).toEqual(["account", "current"]);
  });
  it("không đọc được câu trả lời đã lưu thì coi như chưa đồng ý", async () => {
    stored.agreed = { v: CONSENT, at: "" };
    broken = true;
    expect(await fromTab("account", {})).toMatchObject({ code: "consent" });
    expect(asked).toEqual([]);
  });
  it("đồng ý với nội dung cũ thì phải hỏi lại", () => {
    expect([null, undefined, true, {}, { v: CONSENT - 1 }, { v: "x" }].map(isAgreed)).toEqual([false, false, false, false, false, false]);
    expect([{ v: CONSENT }, { v: CONSENT + 1 }].map(isAgreed)).toEqual([true, true]);
  });
});

describe("Trang Zalo giữ đường nối để tự lưu tin mới", () => {
  const YES = () => ({ v: CONSENT, at: "" }), tick = () => new Promise((r) => setTimeout(r, 5)), set = async (x: object) => { Object.assign(stored, x); changed(x); await tick(); }, open = () => links.filter((l) => l.open).map((l) => l.name);
  it("chưa đồng ý, hoặc chưa bật gì, thì không nối: service worker được ngủ", async () => {
    await tick(); expect(links).toEqual([]); await set({ settings: { daily: { on: true } } }); expect(links).toEqual([]); // bật mà chưa đồng ý
    await set({ settings: {}, agreed: YES() }); expect(links).toEqual([]);
  });
  it("bật, tắt có tác dụng ngay, đổi cài đặt khác thì không nối thêm; service worker bị tắt thì nối lại", async () => {
    await set({ agreed: YES(), settings: { daily: { on: true } } }); expect(open()).toEqual(["stay"]); await set({ settings: { daily: { on: true, time: "10:00" } } }); expect(links).toHaveLength(1);
    await set({ settings: { daily: { on: true, live: false } } }); expect(open()).toEqual([]); await set({ settings: { daily: { on: false, live: true } } }); expect(open()).toEqual(["stay"]);
    vi.useFakeTimers(); links.at(-1)!.cut(); expect(open()).toEqual([]); await vi.advanceTimersByTimeAsync(5100); vi.useRealTimers(); expect(open()).toEqual(["stay"]);
  });
  it("extension vừa được tải lại thì thôi, không ném lỗi ra trang Zalo", async () => { await set({ agreed: YES(), settings: { daily: { on: true } } }); broken = true; const n = links.length; await set({}); (chrome.runtime as { id?: string }).id = undefined; await set({}); expect(links.length).toBe(n); });
});
