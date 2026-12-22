import { beforeEach, describe, expect, it } from "vitest";
import type { Bytes, ConversationInfo, ZaloConversation, ZaloMessage } from "../../src/core/types.ts";
import { backup } from "../../src/engine/backup.ts";
import { DEFAULTS, type Deps, type Mark, type Older, type Reach } from "../../src/engine/types.ts";
import type { Store } from "../../src/storage/store.ts";

class Memory implements Store {
  files = new Map<string, Blob>(); writes: string[] = [];
  async read(p: string) { return this.files.get(p) ?? null; }
  async write(p: string, d: Bytes | string | Blob) { this.writes.push(p); this.files.set(p, new Blob([d])); }
  async list(dir: string) { return [...new Set([...this.files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1).split("/")[0]!))]; }
  async json<T>(p: string) { return JSON.parse(await this.files.get(p)!.text()) as T; }
  days() { return [...this.files.keys()].filter((k) => /\d{4}-\d\d-\d\d\.json$/.test(k)).map((k) => k.slice(-15, -5)).sort(); }
}

const ts = (day: string, hhmm = "10:00") => Date.parse(`${day}T${hhmm}:00+07:00`);
const say = (id: number, t: number): ZaloMessage => ({ id: String(7000000000000 + id), cliMsgId: String(id), from: "111", fromName: "B", ts: t, type: "MSG_TEXT", ttl: 0, e2ee: false, message: `tin ${id}` });
const NOW = ts("2026-12-22", "20:00");

/** Zalo giả: tin nằm trên máy chủ, tải về từng trang rồi mới đọc được, giống bộ tải thật. */
let cloud: Record<string, ZaloMessage[]>, local: Record<string, ZaloMessage[]>, convs: ZaloConversation[], store: Memory, asked: number, waits: number[], now: number, abort: AbortController, refuse: RegExp | null, page: number;
const mark = (m: ZaloMessage): Mark => ({ id: m.id, ts: m.ts });
async function older(key: string, before: Mark | null): Promise<Older> {
  if (!cloud[key]) return { state: "none", mark: null, got: 0, asked: false };
  asked++;
  if (refuse?.test(key)) return { state: "fail", mark: before, got: 0, asked: true };
  const rest = cloud[key]!.filter((m) => !before || m.ts < before.ts).sort((a, b) => b.ts - a.ts), got = rest.slice(0, page);
  local[key] = [...new Map([...(local[key] ?? []), ...got].map((m) => [m.id, m])).values()].sort((a, b) => a.ts - b.ts);
  return { state: rest.length > page ? "more" : "end", mark: got.length ? mark(got.at(-1)!) : before, got: got.length, asked: true };
}
const run = (reach: Reach = { since: null, scope: "all" }, over: Partial<Deps> = {}) => backup({
  zalo: {
    account: async () => ({ id: "999", name: "Tôi" }), conversations: async () => convs, older,
    messages: async (k, a, b) => (local[k] ?? []).filter((m) => m.ts >= a && m.ts < b), oldest: async (k) => (local[k]?.length ? mark(local[k]![0]!) : null),
  },
  store, settings: DEFAULTS, rules: {}, now: () => now, onProgress: () => {}, log: () => {}, signal: abort.signal,
  pause: async (ms) => { waits.push(ms); }, fetchMedia: async () => { throw new Error("không có ảnh"); }, ...over,
}, "all", { reach });
const info = () => store.json<ConversationInfo>("999/conversations/g_1__nhom/info.json");
const group = (id: string, name: string, last: number): ZaloConversation => ({ key: `g${id}`, id, type: "group", name, blocked: false, last: { id: "7000000000000", ts: last } });

beforeEach(() => {
  store = new Memory(); asked = 0; waits = []; now = NOW; abort = new AbortController(); refuse = null; page = 50;
  // 400 tin, mỗi ngày một tin, có một quãng trống 60 ngày
  cloud = { g1: Array.from({ length: 400 }, (_, i) => say(i, NOW - (i + (i > 200 ? 60 : 0)) * 864e5 - 36e5)) };
  local = { g1: cloud.g1!.slice(0, 5).reverse() };
  convs = [group("1", "Nhóm", NOW - 36e5)];
});

describe("Backup tất cả", () => {
  it("lùi tới tin đầu tiên, lưu đủ, coi cả quãng không ai nhắn là đã quét", async () => {
    const r = await run();
    expect(r).toMatchObject({ kind: "all", outcome: "done", totals: { conversations: 1, messages: 400, newMessages: 400 }, reached: [{ key: "g_1", end: "end", loaded: 400 }] });
    expect(store.days().length).toBe(400);
    const i = await info(), first = store.days()[0]!;
    expect(i).toMatchObject({ coverage: [{ from: first, to: "2026-12-21" }], history: { from: first, end: "end", at: "2026-12-22" }, totals: { messages: 400, days: 400 } });
    expect(r.since).toBe(first);
    expect(asked).toBe(8);
    expect(waits.every((w) => w >= 1500)).toBe(true);
  });

  it("chạy lại: không hỏi máy chủ nữa, không ghi lại file ngày nào", async () => {
    await run(); asked = 0; store.writes = [];
    expect(await run()).toMatchObject({ outcome: "done", totals: { newMessages: 0 }, reached: [{ end: "end", loaded: 0 }] });
    expect(asked).toBe(0);
    expect(store.writes.filter((w) => w.includes("/conversations/"))).toEqual([]);
  });

  it("chạy lại sau hai tháng: chỉ nối phần mới, và nhớ là đã tới tin đầu tiên", async () => {
    await run(); const first = (await info()).history!.from;
    now = NOW + 60 * 864e5; asked = 0;
    cloud.g1 = [...Array.from({ length: 60 }, (_, i) => say(1000 + i, now - i * 864e5 - 36e5)), ...cloud.g1!];
    expect(await run()).toMatchObject({ totals: { newMessages: 60 }, reached: [{ end: "end", from: first }] });
    expect(asked).toBeLessThan(4);
    expect(await info()).toMatchObject({ coverage: [{ from: first, to: "2027-02-19" }], history: { from: first, end: "end", at: "2027-02-20" } });
  });

  it("có mốc thì dừng ở mốc; sau đó đòi xa hơn thì đi tiếp", async () => {
    const r = await run({ since: "2026-10-01", scope: "all" });
    expect(r.reached).toMatchObject([{ end: "limit", from: "2026-10-01" }]);
    expect(store.days()[0]).toBe("2026-10-01");
    expect((await info()).coverage).toEqual([{ from: "2026-10-01", to: "2026-12-21" }]);
    asked = 0; await run({ since: "2026-11-01", scope: "all" }); expect(asked).toBe(0);
    await run(); expect(store.days().length).toBe(400);
    expect((await info()).history!.end).toBe("end");
  });

  it("bấm Dừng giữa chừng: chạy lại vẫn đủ, không trùng", async () => {
    page = 5;
    const r = await run(undefined, { pause: async () => { if (asked === 25) abort.abort(); } });
    expect(r.outcome).toBe("stopped");
    expect(store.days().length).toBeGreaterThan(80);
    expect((await info()).history).toBeUndefined();
    abort = new AbortController(); page = 50; await run();
    expect(store.days().length).toBe(400);
    expect((await info()).totals.messages).toBe(400);
  });

  it("bỏ qua một cuộc: lưu phần đã tải, sang cuộc kế tiếp", async () => {
    cloud.g2 = [say(5000, NOW - 9e6)]; convs = [convs[0]!, group("2", "Hai", NOW - 9e6)];
    let done = 0;
    const r = await run(undefined, { onProgress: (p) => { done = p.done; }, skip: () => done === 0 && asked >= 3 });
    expect(r.outcome).toBe("done");
    expect(r.reached!.map((x) => x.key)).toEqual(["g_2"]);
    expect((await info()).totals.messages).toBe(150);
    expect((await info()).history).toBeUndefined();
  });

  it("chat cá nhân chỉ lưu tin trên máy, không nhận là đã quét hết", async () => {
    convs = [{ key: "2", id: "2", type: "user", name: "C", blocked: false, last: { id: "7000000000002", ts: ts("2026-12-21") } }, { key: "3", id: "3", type: "user", name: "D", blocked: false, last: { id: "1", ts: NOW - 9e9 } }];
    local = { 2: [say(1, ts("2024-03-05")), say(2, ts("2026-12-21"))] };
    const r = await run();
    expect(r.reached).toMatchObject([{ key: "u_2", end: "local", from: "2024-03-05" }, { key: "u_3", end: "local", from: null }]);
    expect(store.days()).toEqual(["2024-03-05", "2026-12-21"]);
    expect((await store.json<ConversationInfo>("999/conversations/u_2__c/info.json")).coverage).toEqual([{ from: "2026-12-16", to: "2026-12-21" }]);
    expect(asked).toBe(0);
    local["2"]!.unshift(say(9, ts("2023-01-01"))); // vừa đồng bộ thêm từ điện thoại
    await run(); expect(store.days()[0]).toBe("2023-01-01");
  });

  it("Zalo từ chối ba cuộc liền thì dừng cả lượt, vẫn giữ những gì có trên máy", async () => {
    refuse = /./; convs = ["1", "2", "3", "4"].map((id, i) => group(id, `N${id}`, NOW - i)); cloud = { g1: [], g2: [], g3: [], g4: [] }; local = { g3: [say(1, ts("2026-12-22"))], g4: [say(2, ts("2026-12-22"))] };
    const r = await run();
    expect(r).toMatchObject({ outcome: "failed", error: { code: "refused" } });
    expect(store.days()).toEqual(["2026-12-22"]);
    expect(waits.length).toBe(6);
  });

  it("chỉ nhóm hoặc chỉ cá nhân", async () => {
    convs.push({ key: "2", id: "2", type: "user", name: "C", blocked: false, last: null });
    expect((await run({ since: null, scope: "user" })).reached!.map((x) => x.key)).toEqual(["u_2"]);
    expect((await run({ since: null, scope: "group" })).reached!.map((x) => x.key)).toEqual(["g_1"]);
  });
});
