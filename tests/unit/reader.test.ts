/** Bộ đọc chạy với một trang Zalo giả. Bộ tải và sổ tin trả lời theo đúng cách mã thật của Zalo làm (docs/spike.md). */
import { describe, expect, it, vi } from "vitest";
import type { ZaloMessage } from "../../src/core/types.ts";
import type { Mark, Older } from "../../src/engine/types.ts";
import { say, ts, World } from "./kit.ts";

const DAY = 864e5, NOW = ts("2026-12-22", "20:00"), MAX = "9".repeat(20);
type R = { msgId: string; sendDttm: string; cliMsgId: string; fromUid: string; msgType: number; status: number; e2eeStatus: number; message: string };
const row = (m: ZaloMessage): R => ({ msgId: m.id, sendDttm: String(m.ts), cliMsgId: m.cliMsgId, fromUid: "111", msgType: m.type === "MSG_INFO" ? 9 : 1, status: 5, e2eeStatus: -1, message: String(m.message) });
/** n tin mỗi ngày một tin, mới nhất đứng đầu; mã tăng theo thời gian như Zalo */
const msgs = (n: number) => Array.from({ length: n }, (_, i) => row(say(100_000 - i, NOW - i * DAY - 36e5)));

/** persist = false: hàng đợi ghi của Zalo bị kẹt. seg: đoạn đã tải, theo mã tin. */
class Page {
  db: R[] = []; server: R[] = []; page = 50; asked = 0; persist = true; segments = true; enabled = true;
  seg: { low: string; high: string; more: number } | null = null;
  /** Bảng lượt thích, nhãn, mục Khác, ghim. Bỏ trống là Zalo đổi mã nên không tìm thấy */
  liked?: () => Promise<unknown[]>; labels?: unknown[]; faces?: { live?: Record<string, string>; friends?: unknown[]; groups?: unknown[] }; archived?: { on: boolean; list: unknown[]; broken?: boolean }; pinned?: string[];
  /** Bảng nhãn dán, và hàm của Zalo hỏi nhãn chưa có trong bảng */
  stickers?: { rows: { id: number; cateId: number; text?: string; stickerUrl?: string }[]; ask?: (cat: number, id: number) => Promise<unknown> };
  /** Bảng tin cuối và danh sách cuộc. asks: những lần đọc hai bảng này */
  previews: { convId: string; msgId: string; messageType: number; messageTime: string | number; status?: number }[] = []; rows: { userId: string }[] = []; asks: string[] = [];
  private table = (name: string, key: string, list: () => Record<string, unknown>[]) => ({
    getAll: async (r?: { from: string }) => { this.asks.push(r ? `${name}:gần đây` : name); return list().filter((x) => !r || (typeof x.messageTime === "string" && x.messageTime >= r.from)); },
    getMultiIfExists: async (keys: string[]) => { this.asks.push(`${name}:${keys.join()}`); return keys.map((k) => list().find((x) => x[key] === k)); },
  });
  private doc = Object.assign(new EventTarget(), { visibilityState: "visible", scripts: [], querySelector: () => null });
  constructor(x: Partial<Page> = {}) { Object.assign(this, x); }

  loaders = new Map<string, unknown>();
  private load = async (key: string, { msgId }: { msgId: string }) => {
    if (!this.loaders.has(key)) this.loaders.set(key, { getMoreTopFromCloud: async (id: string) => { const r = await this.fetch(BigInt(id)); return { groupMsgs: r.messages, hasMore: Number(r.hasMore) }; } });
    if (!this.enabled) return undefined;
    const s = this.seg, id = BigInt(msgId);
    let below = id;
    if (msgId !== MAX && s) {
      if (!s.more && id <= BigInt(s.low)) return undefined;
      if (id > BigInt(s.low) && id <= BigInt(s.high)) { below = BigInt(s.low); if (!s.more) return undefined; }
    }
    return this.fetch(below, msgId === MAX);
  };
  private fetch = async (below: bigint, first = false) => {
    this.asked++;
    const s = this.seg, rest = this.server.filter((m) => BigInt(m.msgId) < below), got = rest.slice(0, this.page), more = rest.length > this.page;
    // Sổ gộp các đoạn chạm nhau; đáy của sổ chỉ tụt xuống chứ không lên
    const low = got.at(-1)?.msgId, high = first ? got[0]?.msgId : s?.high;
    if (low && high) this.seg = s && BigInt(s.low) < BigInt(low) ? { ...s, high } : { low, high, more: Number(more) };
    if (this.persist) for (const g of got) if (!this.db.some((m) => m.msgId === g.msgId)) this.db.push(g);
    return { messages: got, hasMore: more };
  };

  async start() {
    const cmp = (a: string[], b: string[]) => (a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : a[1]! < b[1]! ? -1 : a[1]! > b[1]! ? 1 : 0), at = (m: R) => [m.sendDttm, m.msgId];
    const getAll = async (r: { from: string[]; to: string[] }, o: { direction: string; limit?: number }) => {
      const l = this.db.filter((m) => cmp(at(m), r.from.slice(1)) >= 0 && cmp(at(m), r.to.slice(1)) <= 0).sort((a, b) => cmp(at(a), at(b)));
      if (o.direction === "prev") l.reverse();
      return o.limit ? l.slice(0, o.limit) : l;
    };
    const page = this;
    const mods: Record<string, unknown> = {
      db: { a: { getInstance() { /* createQueryBuilder */ return { Core: { Message: { getAll }, PreviewMsg: page.table("PreviewMsg", "convId", () => page.previews), Conversation: page.table("Conversation", "userId", () => page.rows), Sticker: { get: async ([c, id]: number[]) => page.stickers?.rows.find((x) => x.cateId === c && x.id === id) }, Friend: { getAll: async () => page.faces?.friends ?? [] }, Group: { getAll: async () => page.faces?.groups ?? [] }, ...(page.labels && { Label: { getAll: async () => page.labels } }) }, ...(page.liked && { Reaction: { Reaction: { getAll: page.liked }, LiveEmoji: { getAll: async () => [{ rType: 95, rIcon: "🎁" }] } } }) }; } } },
      conf: { a: { sendToMeId: "888", storageName: "x", reactionMsgInfo: [{ rType: 5, rIcon: "/-heart" }, { rType: 3, rIcon: "/-strong" }] } },
      ...(this.archived && { arc: { a: { isEnableArchivedChat: () => this.archived!.on, getCurrentListArchivedChat: () => this.archived!.list, isArchivedChat: (k: string) => { if (page.archived!.broken) throw new Error("chưa sẵn sàng"); return k !== "g66"; } } } }),
      ...(this.stickers?.ask && { sti: { default: { getStickerDataById: this.stickers.ask, getStickerCategoriesV2: async () => [{ id: 10, name: " Mèo " }, { id: 0, name: "Củ hành" }] } } }),
      ...(this.pinned && { pin: { a: { getListPinnedConversation: () => this.pinned, hasPinnedConversation: () => true } } }),
      me: { a: { getUserId: () => "999", setDNameAndAvataMe() {}, getDName: (x: string) => x, getInfo: (x: string) => { if (x === "13") throw new Error("hỏng"); return page.faces?.live?.[x] ? { avatar: page.faces.live[x] } : null; } } },
      priv: { ConversationPrivacy: { GetModule: () => ({ a: { isConversationContentProtectedAsync() {}, hydrate_: async () => {}, state_: { map: { g2: true } } } }) } },
      k: { MSG_PHOTO_2: 2, MSG_FILE: 3, MSG_TEXT: 1, MSG_INFO: 9, MSG_E2EE: 3000, MSG_FAIL: 90, MSG_LOCAL: 91, MSG_CANCEL: 92, MSG_UNDO: 70, MSG_DEL_EVERYONE: 71 },
      max: { a: { MAX_MSG_ID: MAX } },
      load: { a: { cacheMessageLoader: this.loaders, loadOldMessagesFromCloudForConversation: this.load } },
      ...(this.segments && { seg: { a: { getSegmentByConvId: async () => ({ cloudSegmentCheck: this.seg ? [[this.seg.low, this.seg.high]] : [], hasMore: this.seg?.more ?? 1, cloudFirstSmsLocalId: this.seg?.low ?? "0", maxCloudMsgId: this.seg?.high ?? "0" }), checkCloudVerifyExistedMsg() {} } } }),
    };
    const win: Record<string, unknown> = {};
    win.webpackJsonp = { push: ([, m]: [unknown, Record<string, (a: unknown, b: unknown, r: unknown) => void>]) => Object.values(m)[0]!(0, 0, { c: Object.fromEntries(Object.entries(mods).map(([k, e]) => [k, { exports: e }])) }) };
    vi.stubGlobal("document", this.doc); vi.stubGlobal("window", win); vi.stubGlobal("top", win);
    vi.resetModules();
    await import("../../src/zalo/reader.ts");
    return this;
  }
  ask = <T>(cmd: string, args: object) => new Promise<T>((ok, no) => {
    const id = Math.random().toString();
    const hear = (e: Event) => {
      const m = JSON.parse((e as CustomEvent<string>).detail);
      if (m.id !== id) return;
      this.doc.removeEventListener("khochat-backup:answer", hear);
      if (m.reply.ok) ok(m.reply.value); else no(new Error(`${m.reply.code} ${m.reply.error}`));
    };
    this.doc.addEventListener("khochat-backup:answer", hear);
    this.doc.dispatchEvent(new CustomEvent("khochat-backup:ask", { detail: JSON.stringify({ id, cmd, args: { accountId: "999", key: "g1", ...args } }) }));
  });
  source(w: World) {
    return { ...w.deps().zalo, messages: (key: string, from: number, to: number) => this.ask<ZaloMessage[]>("messages", { key, from, to }), oldest: (key: string) => this.ask<Mark | null>("oldest", { key }),
      older: (key: string, before: Mark | null) => this.ask<Older>("older", { key, before }), saved: (key: string, from: number, to: number) => this.ask("saved", { key, from, to }) };
  }
}
const mark = (m: R): Mark => ({ id: m.msgId, ts: Number(m.sendDttm) });
const world = () => { const w = new World(); w.now = NOW; w.convs = [w.group("1", null)]; return w; };
const all = { reach: { since: null, scope: "all" as const } };

describe("lùi về tin cũ qua bộ tải của Zalo", () => {
  it("lấy đủ, kể cả khi Zalo không kịp ghi tin xuống máy; chạy lại từ đầu thì đi thẳng tới cuối", async () => {
    for (const persist of [true, false]) {
      const w = world(), p = await new Page({ server: msgs(400), persist }).start();
      expect(await w.run("all", all, { zalo: p.source(w) })).toMatchObject({ outcome: "done", reached: [{ end: "end", loaded: 400 }] });
      expect((await w.info()).totals.messages).toBe(400);
    }
  });

  it("người dùng đã cuộn sẵn một đoạn: nối tiếp từ đó", async () => {
    const server = msgs(400), w = world(), p = await new Page({ server, db: server.slice(0, 120), seg: { low: server[119]!.msgId, high: server[0]!.msgId, more: 1 } }).start();
    await w.run("all", all, { zalo: p.source(w) });
    expect((await w.info()).totals.messages).toBe(400);
    expect(p.asked).toBe(7); // trang đầu, rồi nhảy qua đoạn đã có
  });

  it("sổ của Zalo ghi là đã tải nhưng tin không còn trên máy: hỏi lại máy chủ cho đủ", async () => {
    for (const more of [0, 1]) for (const left of [0, 60]) {
      const server = msgs(400), low = more ? 299 : 399, w = world();
      const p = await new Page({ server, db: server.slice(0, left), persist: false, seg: { low: server[low]!.msgId, high: server[0]!.msgId, more } }).start();
      expect(await w.run("all", all, { zalo: p.source(w) })).toMatchObject({ reached: [{ end: "end" }] });
      expect((await w.info()).totals.messages).toBe(400);
    }
  });

  it("người dùng mở rồi rời cuộc đang backup, Zalo bỏ bộ tải: tự tạo lại và lấy đủ", async () => {
    const server = msgs(400), w = world();
    const p = await new Page({ server, persist: false, seg: { low: server[399]!.msgId, high: server[0]!.msgId, more: 0 } }).start();
    const zalo = p.source(w), older = zalo.older;
    zalo.older = async (key: string, before: Mark | null) => { const r = await older(key, before); p.loaders.clear(); return r; };
    zalo.saved = async () => { throw new Error("mất liên lạc"); };
    expect(await w.run("all", all, { zalo })).toMatchObject({ outcome: "done", errors: [], reached: [{ end: "end" }] });
    expect((await w.info()).totals.messages).toBe(400);
  });

  it("chép sang kho thứ hai trong cùng phiên, Zalo chưa hề ghi xuống máy: vẫn đủ", async () => {
    const w = world(), p = await new Page({ server: msgs(300), persist: false }).start();
    await w.run("all", all, { zalo: p.source(w) });
    const b = world(); await b.run("all", all, { zalo: p.source(b) });
    expect((await b.info()).totals.messages).toBe(300);
  });

  it("một dòng lẻ rất cũ trên máy không làm bộ đọc nhảy qua đoạn chưa tải", async () => {
    const server = msgs(400), lone = row(say(1, ts("2020-01-05"), { type: "MSG_INFO" })), w = world();
    const p = await new Page({ server, db: [...server.slice(0, 120), lone], seg: { low: server[119]!.msgId, high: server[0]!.msgId, more: 1 } }).start();
    await w.run("all", all, { zalo: p.source(w) });
    const i = await w.info();
    expect(i.totals.messages).toBe(401);
    expect(i.coverage).toEqual([{ from: w.store.days()[1], to: "2026-12-21" }]); // dòng lẻ không kéo dài phần đã quét đủ
  });

  it("đã tải tới tin đầu tiên từ trước: báo hết ở đúng tin đầu tiên của máy chủ", async () => {
    const server = msgs(1300), lone = Array.from({ length: 700 }, (_, i) => row(say(1 + i, ts("2019-01-05") + i * 1000)));
    const p = await new Page({ server, db: [...server, ...lone], seg: { low: server.at(-1)!.msgId, high: server[0]!.msgId, more: 0 } }).start();
    expect(await p.ask("older", { before: mark(server[49]!) })).toEqual({ state: "end", mark: mark(server.at(-1)!), got: 0, asked: false });
    expect(await p.ask("older", { before: mark(server.at(-1)!) })).toMatchObject({ state: "end", mark: mark(server.at(-1)!) });
  });

  it("có mốc 30 ngày: không lưu quá mốc dù Zalo đã có đủ", async () => {
    const server = msgs(400), w = world(), p = await new Page({ server, db: [...server], seg: { low: server.at(-1)!.msgId, high: server[0]!.msgId, more: 0 } }).start();
    await w.run("all", { reach: { since: "2026-11-23", scope: "all" } }, { zalo: p.source(w) });
    expect(w.store.days()[0]).toBe("2026-11-23");
    expect((await w.info()).history).toMatchObject({ from: "2026-11-23", end: "limit" });
  });

  it("không xem được sổ của Zalo thì báo Zalo đã đổi, không đoán là hết tin", async () => {
    const server = msgs(100), p = await new Page({ server, db: [...server], segments: false, seg: { low: server.at(-1)!.msgId, high: server[0]!.msgId, more: 0 } }).start();
    await expect(p.ask("older", { before: mark(server[49]!) })).rejects.toThrow(/^changed/);
  });

  it("ghi hỏng giữa chừng: tin Zalo đã đưa vẫn còn cho lượt sau", async () => {
    const w = world(), p = await new Page({ server: msgs(120), persist: false }).start();
    let broken = true;
    const store = { read: (x: string) => w.store.read(x), list: (x: string) => w.store.list(x), write: async (x: string, d: never) => { if (broken && /\/2026-11-.*json$/.test(x)) throw new Error("ghi lỗi"); await w.store.write(x, d); } };
    expect((await w.run("all", all, { store, zalo: p.source(w) })).errors.length).toBe(1);
    broken = false; await w.run("all", all, { zalo: p.source(w) });
    expect((await w.info()).totals.messages).toBe(120);
  });
});

describe("lượt thích và cách xếp cuộc trò chuyện", () => {
  const m = msgs(3), to = NOW + DAY, read = (p: Page) => p.ask<ZaloMessage[]>("messages", { from: 0, to });
  const react = (id: string, at: number, reactions: unknown, idTo = "g1") => ({ rMsgId: id, rClientMsgId: 5, idTo, lastUpdate: at, reactions });

  it("đổi loại thành biểu tượng, bỏ dấu đã bỏ thích, kèm vào đúng tin", async () => {
    const p = await new Page({ db: m, liked: async () => [react(m[0]!.msgId, 9, { 0: { 5: 1 }, 77: { 3: 2, 95: 1, 4: "9k+" }, 78: { "-1": 1 } }), react(m[1]!.msgId, 8, {})] }).start();
    const got = new Map((await read(p)).map((x) => [x.id, x.reactions]));
    expect(got.get(m[0]!.msgId)).toEqual([{ uid: "0", name: "", icon: "/-heart", count: 1 }, { uid: "77", name: "", icon: "/-strong", count: 2 }, { uid: "77", name: "", icon: "#4", count: 9000 }, { uid: "77", name: "", icon: "🎁", count: 1 }]);
    expect(got.get(m[1]!.msgId)).toEqual([]);
    expect(got.get(m[2]!.msgId)).toBeUndefined();
  });

  it("chỉ trả lượt thích mới, chia phần mà không cắt giữa những tin cùng lúc", async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => react(String(5_000_000 + i), i < 990 ? i + 1 : i < 1100 ? 991 : i, { 7: { 5: 1 } })), p = await new Page({ liked: async () => [...rows, react("1", 7, {}, "42")] }).start();
    expect(await p.ask("reacted", {})).toEqual({ g1: 1499, 42: 7 });
    const a = await p.ask<{ list: unknown[]; upTo: number; more: boolean }>("reactions", { after: 0 });
    expect([a.list.length, a.upTo, a.more]).toEqual([1100, 991, true]);
    expect(await p.ask("reactions", { after: a.upTo })).toMatchObject({ upTo: 1499, more: false, list: { length: 400 } });
    expect(await p.ask("reactions", { after: 1499 })).toEqual({ list: [], upTo: 1499, more: false });
  });

  it("bảng lượt thích hỏng thì tin vẫn đọc được, và không hỏi đi hỏi lại", async () => {
    const liked = vi.fn(async () => { throw new Error("hỏng"); });
    for (const x of [{ db: m, liked }, { db: m }]) {
      const p = await new Page(x).start();
      expect((await read(p)).every((x) => x.reactions === undefined)).toBe(true);
      expect(await read(p)).toHaveLength(3);
      expect(await p.ask("reacted", {})).toEqual({});
    }
    expect(liked).toHaveBeenCalledTimes(1);
  });

  it("đọc mục Khác, ghim, nhãn; thiếu phần nào thì phần đó là null", async () => {
    const p = await new Page({ archived: { on: true, list: [{ id: "55", type: 1 }, { id: "42", type: 0 }, { id: "66", type: 1 }] }, pinned: ["u42", "g55"], labels: [{ id: 2, text: "Sau", color: "#111", offset: 1, conversations: ["42"] }, { id: 1, text: "Trước", color: "#222", offset: 0, conversations: [{ userId: "g55", isGroup: true }] }, { id: 3, text: "", conversations: [] }] }).start();
    expect(await p.ask("folders", {})).toEqual({ other: ["g55", "42"], pinned: ["42", "g55"], labels: [{ id: "1", name: "Trước", color: "#222", keys: ["g55"] }, { id: "2", name: "Sau", color: "#111", keys: ["42"] }] });
    expect(await (await new Page({ archived: { on: false, list: [{ id: "55", type: 1 }] } }).start()).ask("folders", {})).toEqual({ other: [], pinned: null, labels: null });
    expect(await (await new Page().start()).ask("folders", {})).toEqual({ other: null, pinned: null, labels: null });
    // Zalo chưa mở xong nên mục Khác báo lỗi: ghim và nhãn vẫn phải đọc được
    expect(await (await new Page({ archived: { on: true, list: [{ id: "55", type: 1 }], broken: true }, pinned: ["g55"], labels: [] }).start()).ask("folders", {})).toEqual({ other: null, pinned: ["g55"], labels: [] });
  });

  it("ảnh đại diện: hỏi phần Zalo đang nhớ trước, rồi tới danh bạ; ai không có thì bỏ qua", async () => {
    const p = await new Page({ faces: { live: { 7: "https://moi/7" }, friends: [{ userId: "7", avatar: "https://cu/7" }, { userId: "13", avatar: " https://ban/13 " }, { userId: "5" }], groups: [{ userId: "g1", avatar: "https://nhom/1" }, { userId: "g2", avatar: null }] } }).start();
    expect(await p.ask("avatars", { people: ["7", "13", "5", "6"], groups: ["1", "2", "3"] })).toEqual({ people: { 7: "https://moi/7", 13: "https://ban/13" }, groups: { 1: "https://nhom/1" } });
    expect(await p.ask("avatars", { people: [], groups: [] })).toEqual({ people: {}, groups: {} });
    await expect(p.ask("avatars", { accountId: "khác", people: ["7"], groups: [] })).rejects.toThrow("account");
  });
});

describe("nhãn dán", () => {
  const list = [{ id: 1, catId: 10 }, { id: 2, catId: 10 }, { id: 3, catId: 77 }, { id: 4, catId: 10 }, { id: 5, catId: 10 }];
  it("đọc trong máy trước, thiếu mới nhờ Zalo hỏi; nhãn hỏng không kéo theo nhãn khác", async () => {
    const calls: number[] = [];
    const p = await new Page({ stickers: { rows: [{ id: 1, cateId: 10, text: " Xin \n chào ", stickerUrl: "https://h/1" }], ask: async (cat, id) => {
      calls.push(id);
      if (id === 4) throw new Error("hỏng");
      if (id === 5) return new Error("không có"); // hàm của Zalo trả lỗi về như một kết quả
      return { id, cateId: cat, text: "", stickerUrl: `https://h/${id}` };
    } } }).start();
    expect(await p.ask("stickers", { list })).toEqual({ "10_1": { text: "Xin chào", pack: "Mèo", urls: ["https://h/1"] }, "10_2": { text: "", pack: "Mèo", urls: ["https://h/2"] }, "77_3": { text: "", pack: "", urls: ["https://h/3"] } });
    expect(calls.sort()).toEqual([2, 3, 4, 5]);
    await expect(p.ask("stickers", { accountId: "khác", list })).rejects.toThrow("account");
  });
  it("Zalo đổi mã phần nhãn dán thì trả về phần đọc được, không báo lỗi", async () => {
    const p = await new Page({ stickers: { rows: [{ id: 1, cateId: 10, text: "a", stickerUrl: "" }] } }).start();
    expect(await p.ask("stickers", { list })).toEqual({ "10_1": { text: "a", urls: [] } });
  });
});

describe("hỏi nhẹ xem cuộc nào vừa đổi", () => {
  const near = (convId: string, ago: number, x: Partial<Page["previews"][number]> = {}) => ({ convId, msgId: `9${convId.replace(/\D/g, "")}`, messageType: 1, messageTime: String(NOW - ago), status: 1, ...x });

  it("chỉ trả tin cuối của những cuộc có tin gần đây, kèm tình trạng đang gửi và đã thu hồi", async () => {
    const p = await new Page({ previews: [near("g1", 1000), near("22", 5000, { status: 91 }), near("g3", 2000, { messageType: 70 }), near("g4", 30 * DAY), near("filehelper", 10)] }).start();
    const got = await p.ask<{ key: string }[]>("last", { since: NOW - 7 * DAY });
    expect(got).toEqual([{ key: "g1", id: "91", ts: NOW - 1000, state: "" }, { key: "22", id: "922", ts: NOW - 5000, state: "sending" }, { key: "g3", id: "93", ts: NOW - 2000, state: "recalled" }]);
    await expect(p.ask("last", { accountId: "khác", since: 0 })).rejects.toThrow("account");
  });

  it("lần đầu đọc cả bảng, các lần sau chỉ hỏi phần gần đây; phần đó trống thì đọc lại cả bảng", async () => {
    const p = await new Page({ previews: [near("g1", 1000), near("g4", 30 * DAY)] }).start(), last = () => p.ask<unknown[]>("last", { since: NOW - 7 * DAY });
    await last(); await last();
    expect(p.asks).toEqual(["PreviewMsg", "PreviewMsg:gần đây"]);
    p.previews = [near("g1", 1000, { messageTime: NOW - 1000 })]; // Zalo ghi giờ bằng số: cách tìm theo chữ không thấy
    expect(await last()).toHaveLength(1);
  });

  it("tin bị xoá với mọi người thì kèm người xoá, tin thu hồi thì không", async () => {
    const p = await new Page({ db: [{ ...row(say(1, NOW - 4000)), msgType: 71, uidSenderDel: "55" }, { ...row(say(2, NOW - 3000)), msgType: 71, uidSenderDel: "0" }, { ...row(say(3, NOW - 2000)), msgType: 71 }, { ...row(say(4, NOW - 1000)), msgType: 70, uidSenderDel: "55" }] as never }).start();
    const got = (await p.ask("messages", { key: "g1", from: NOW - DAY, to: NOW })) as { type: string; deletedBy?: { uid: string } }[];
    expect(got.map((m) => [m.type, m.deletedBy?.uid])).toEqual([["MSG_DEL_EVERYONE", "55"], ["MSG_DEL_EVERYONE", "0"], ["MSG_DEL_EVERYONE", ""], ["MSG_UNDO", undefined]]);
  });

  it("tin bị thu hồi: chỉ những tin gửi từ mốc trở đi, trong những cuộc còn hoạt động", async () => {
    const db = [row(say(3, NOW - 1000)), { ...row(say(2, NOW - 2000)), msgType: 70 }, { ...row(say(1, NOW - 9 * DAY)), msgType: 71 }];
    const p = await new Page({ db, previews: [near("g1", 1000)] }).start();
    expect(await p.ask("recalled", { since: NOW - DAY })).toEqual([{ key: "g1", id: db[1]!.msgId, ts: NOW - 2000 }]);
    p.previews = [near("g1", 2 * DAY)];
    expect(await p.ask("recalled", { since: NOW - DAY })).toEqual([]);
  });

  it("chỉ hỏi vài cuộc thì không đọc cả danh sách", async () => {
    const p = await new Page({ previews: [near("g1", 1000), near("g2", 1000)], rows: [{ userId: "g1" }, { userId: "g2" }] }).start();
    const got = await p.ask<{ key: string; last: unknown }[]>("conversations", { only: ["g2"] });
    expect(got).toMatchObject([{ key: "g2", id: "2", type: "group", blocked: true, last: { ts: NOW - 1000 } }]);
    expect(p.asks.sort()).toEqual(["Conversation:g2", "PreviewMsg:g2"]);
    expect(await p.ask("conversations", {})).toHaveLength(2);
  });
});
