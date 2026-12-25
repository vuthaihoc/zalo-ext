import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT, isAgreed } from "../../src/app/consent.ts";
import type { Reply } from "../../src/zalo/protocol.ts";

vi.mock("../../src/zalo/beyond.ts", () => ({ beyond: (ask: Ask) => { inPage = ask; } }));
type Ask = (cmd: string, args: unknown) => Promise<Reply>;
let inPage: Ask, fromTab: Ask, stored: Record<string, unknown>, broken: boolean, asked: string[], told: unknown[];

beforeEach(async () => {
  stored = {}; asked = []; told = []; broken = false;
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
    runtime: { getURL: (p: string) => `chrome-extension://abc/${p}`, sendMessage: async (m: unknown) => { told.push(m); }, onMessage: { addListener: (hear: (m: unknown, s: unknown, reply: (r: Reply) => void) => void) => { fromTab = (cmd, args) => new Promise((r) => hear({ to: "zalo", cmd, args }, {}, r)); } } },
    storage: { local: { get: async (key: string) => { if (broken) throw new Error("Extension context invalidated."); return { [key]: stored[key] }; } } },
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
