import { beforeEach, describe, expect, it } from "vitest";
import { backup } from "../../src/engine/backup.ts";
import { DEFAULTS, MediaError, readSettings, type Deps } from "../../src/engine/types.ts";
import { StoreError, type Store } from "../../src/storage/store.ts";
import type { Bytes, ConversationInfo, DayFile, ZaloConversation, ZaloMessage } from "../../src/core/types.ts";

const backupToday = (d: Deps) => backup(d);

class MemoryStore implements Store {
  files = new Map<string, Blob>();
  writes: string[] = [];
  failOn: RegExp | null = null;
  async read(p: string) { const b = this.files.get(p); return b?.size ? b : null; }
  async write(p: string, d: Bytes | string | Blob) { if (this.failOn?.test(p)) throw new StoreError("permission", "mất quyền"); this.writes.push(p); this.files.set(p, new Blob([d])); }
  async list(dir: string) { return [...new Set([...this.files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1).split("/")[0]!))]; }
  async json<T>(p: string) { return JSON.parse(await this.files.get(p)!.text()) as T; }
  snapshot = async () => Object.fromEntries(await Promise.all([...this.files].filter(([k]) => !k.includes("/_runs/")).sort().map(async ([k, b]) => [k, await b.text()])));
}

const NOW = Date.parse("2026-12-22T15:00:00+07:00");
const at = (hhmm: string, d = "22") => Date.parse(`2026-12-${d}T${hhmm}:00+07:00`);
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)) as Bytes;
const G = "g_900001__nhom-gia-dinh", DAY = `999/conversations/${G}/2026/2026-12-22`;

let store: MemoryStore, convs: ZaloConversation[], msgs: Record<string, ZaloMessage[]>, fetched: string[], logged: Record<string, unknown>[], abort: AbortController, deps: Deps;
const say = (id: number, ts: number, message: unknown, x: Partial<ZaloMessage> = {}): ZaloMessage => ({ id: String(7000000000000 + id), cliMsgId: String(id), from: "111", fromName: "Trần Thị B", ts, type: "MSG_TEXT", ttl: 0, e2ee: false, message, ...x });
const photo = (id: number, ts: number, url: string) => say(id, ts, { oriUrl: `https://ori/${url}`, normalUrl: `https://normal/${url}`, title: "" }, { type: "MSG_PHOTO" });
const conv = (key: string, name: string | null, x: Partial<ZaloConversation> = {}): ZaloConversation => ({ key, id: key.replace(/^g/, ""), type: key.startsWith("g") ? "group" : "user", name, blocked: false, last: null, ...x });

beforeEach(() => {
  store = new MemoryStore(); fetched = []; logged = []; abort = new AbortController();
  convs = [conv("g900001", "Nhóm gia đình"), conv("111", null)];
  msgs = {
    g900001: [say(1, at("23:59", "21"), "hôm qua"), say(2, at("00:01"), "sau nửa đêm"), say(3, at("08:00"), "Hoá đơn tiền điện"), photo(4, at("08:01"), "a"), say(5, at("09:00"), "chào", { from: "0", fromName: "" })],
    111: [say(6, at("10:00"), "xin chào")],
  };
  deps = {
    zalo: { account: async () => ({ id: "999", name: "Tôi" }), conversations: async () => convs, messages: async (k, from, to) => (msgs[k] ?? []).filter((m) => m.ts >= from && m.ts < to), oldest: async () => null, older: async () => ({ state: "none", mark: null, got: 0, asked: false }) },
    store, settings: DEFAULTS, rules: {}, now: () => NOW, onProgress: () => {}, pause: async () => {}, log: (event, data) => { logged.push({ event, ...data }); }, signal: abort.signal,
    fetchMedia: async (url) => { fetched.push(url); if (url.includes("404")) throw new MediaError("expired", "HTTP 404"); return { bytes: PNG, mime: "image/png" }; },
  };
});

describe("Backup hôm nay", () => {
  it("ghi đủ file, chỉ lấy tin trong ngày", async () => {
    const r = await backupToday(deps);
    expect(r).toMatchObject({ outcome: "done", day: "2026-12-22", totals: { conversations: 2, messages: 5, newMessages: 5, images: 1 }, errors: [] });
    expect([...store.files.keys()].sort()).toEqual([
      "999/_runs/2026-12-22T150000-today.json", "999/backup.json", "999/conversations.json",
      `${DAY}.json`, `${DAY}.md`, `999/conversations/${G}/info.json`,
      "999/conversations/u_111__tran-thi-b/2026/2026-12-22.json", "999/conversations/u_111__tran-thi-b/2026/2026-12-22.md", "999/conversations/u_111__tran-thi-b/info.json",
      "999/media/images/20261222-080100__nhom-gia-dinh__tran-thi-b__hoa-don-tien-dien__7000000000004.png",
    ].sort());
    const d = await store.json<DayFile>(`${DAY}.json`);
    expect(d.messages.map((m) => m.id.slice(-1))).toEqual(["2", "3", "4", "5"]);
    expect(d.participants).toEqual({ 999: { name: "Tôi", self: true }, 111: { name: "Trần Thị B" } });
    expect(d.messages[2]!.media![0]).toMatchObject({ status: "saved", quality: "original", mime: "image/png" });
    expect(d.messages[2]!.media![0]!.urls).toBeUndefined();
    expect(await store.files.get(d.messages[2]!.media![0]!.path!.replace(/^/, "999/"))!.text()).toContain('khochat:convId="g_900001"');
  });

  it("chạy ba lần liền: không trùng, không tải lại, không ghi lại file ngày", async () => {
    await backupToday(deps);
    const first = await store.snapshot();
    for (let i = 0; i < 2; i++) {
      store.writes = []; fetched = [];
      const r = await backupToday(deps);
      expect(r.totals).toMatchObject({ messages: 5, newMessages: 0, images: 0 });
      expect(fetched).toEqual([]);
      expect(store.writes.filter((w) => /media|2026-12-22\.(json|md)$|info/.test(w))).toEqual([]);
    }
    expect(await store.snapshot()).toEqual(first);
  });

  it("đổi tên cuộc trò chuyện: giữ thư mục cũ, ghi lịch sử tên", async () => {
    await backupToday(deps);
    convs[0]!.name = "Nhà mình";
    await backupToday(deps);
    const info = await store.json<ConversationInfo>(`999/conversations/${G}/info.json`);
    expect(info).toMatchObject({ name: "Nhà mình", dir: G, nameHistory: [{ name: "Nhóm gia đình", until: "2026-12-22" }], coverage: [], totals: { messages: 4, images: 1, days: 1 } });
  });

  it("tin bị quản trị viên xoá giữa hai lần chạy: còn nội dung, ghi rõ ai xoá", async () => {
    await backupToday(deps);
    msgs.g900001![2] = say(3, at("08:00"), "[Tin nhắn đã bị xóa]", { type: "MSG_DEL_EVERYONE", deletedBy: { uid: "8887776665554443331", name: "Phạm_D" } });
    await backupToday(deps);
    const d = await store.json<DayFile>(`${DAY}.json`);
    expect(d.messages[1]).toMatchObject({ text: "Hoá đơn tiền điện", recalled: true, deletedBy: "8887776665554443331" }); expect(d.participants["8887776665554443331"]).toEqual({ name: "Phạm_D" });
    expect(await store.files.get(`${DAY}.md`)!.text()).toContain("_(quản trị viên Phạm\\_D đã xoá)_");
  });

  it("tin thu hồi giữa hai lần chạy vẫn còn nội dung", async () => {
    await backupToday(deps);
    msgs.g900001![2] = say(3, at("08:00"), "[Tin nhắn đã được thu hồi]", { type: "MSG_UNDO" });
    await backupToday(deps);
    const d = await store.json<DayFile>(`${DAY}.json`);
    expect(d.messages[1]).toMatchObject({ text: "Hoá đơn tiền điện", recalled: true });
    expect(await store.files.get(`${DAY}.md`)!.text()).toContain("_(đã thu hồi)_");
  });

  it("ảnh hết hạn: thử hết các cỡ, báo rõ, lần sau thử lại", async () => {
    msgs.g900001![3] = photo(4, at("08:01"), "404");
    const r = await backupToday(deps);
    expect(fetched).toEqual(["https://ori/404", "https://normal/404"]);
    expect(r.mediaFailed).toEqual([{ conversation: "Nhóm gia đình", time: "2026-12-22T08:01:00+07:00", what: "Ảnh", reason: "HTTP 404" }]);
    expect((await store.json<DayFile>(`${DAY}.json`)).messages[2]!.media![0]!.status).toBe("expired");
    msgs.g900001![3] = photo(4, at("08:01"), "b");
    expect((await backupToday(deps)).totals.images).toBe(1);
  });

  it("nhật ký đủ để tìm lỗi nhưng không có tên, nội dung hay đường dẫn", async () => {
    msgs.g900001![3] = photo(4, at("08:01"), "404");
    await backupToday(deps);
    expect(logged.map((l) => l.event)).toEqual(expect.arrayContaining(["conversations", "read", "download-error", "media-error", "saved"]));
    expect(JSON.stringify(logged)).not.toMatch(/gia đình|Trần|Hoá đơn|xin chào|https?:/);
  });

  it("bỏ qua nhóm chặn chia sẻ, tin mã hoá, tin tự xoá", async () => {
    convs[0]!.blocked = true;
    msgs[111]!.push(say(7, at("11:00"), "bí mật", { e2ee: true }), say(8, at("11:01"), "tự xoá", { ttl: 1000 }));
    const r = await backupToday(deps);
    expect(r.skipped).toEqual({ off: 0, blocked: 1, e2ee: 1, selfDestruct: 1, media: 0 });
    const all = JSON.stringify(await store.snapshot());
    expect(all).not.toMatch(/bí mật|tự xoá|gia đình/);
  });

  it("Zalo chưa tải đủ tin: báo và không đánh dấu đã quét", async () => {
    convs[0]!.last = { id: "7000000000099", ts: at("14:00") };
    const r = await backupToday(deps);
    expect(r.incomplete).toEqual([{ id: "900001", name: "Nhóm gia đình", lastAt: "2026-12-22T14:00:00+07:00" }]);
    expect((await store.json<ConversationInfo>(`999/conversations/${G}/info.json`)).coverage).toEqual([]);
  });

  it("một cuộc lỗi thì vẫn làm các cuộc còn lại; kho lỗi thì dừng", async () => {
    const read = deps.zalo.messages;
    deps.zalo.messages = async (k, a, b) => { if (k === "g900001") throw new Error("đọc lỗi"); return read(k, a, b); };
    const r = await backupToday(deps);
    expect(r).toMatchObject({ outcome: "done", errors: [{ conversation: "Nhóm gia đình", message: "đọc lỗi" }], totals: { conversations: 1 } });
    store.failOn = /2026-12-22\.json|media|info|_runs/;
    deps.zalo.messages = read;
    expect(await backupToday(deps)).toMatchObject({ outcome: "failed", error: { code: "permission" } });
  });

  it("bấm dừng trước khi đọc được gì thì vẫn là dừng, không phải lỗi", async () => {
    // Như ở trang ngầm: kho của lượt không đọc ghi được nữa sau khi dừng, kho để ghi báo cáo thì vẫn được
    const dead = new Proxy(store, { get: (t, k) => { const v = Reflect.get(t, k) as unknown; return typeof v === "function" ? async () => { throw new DOMException("signal is aborted without reason", "AbortError"); } : v; } });
    abort.abort();
    expect(await backupToday({ ...deps, store: dead, closing: store })).toMatchObject({ outcome: "stopped", account: { id: expect.any(String) as string } });
  });

  it("bấm dừng giữa chừng rồi chạy lại vẫn đủ", async () => {
    deps.fetchMedia = async () => { abort.abort(); throw new Error("dừng"); };
    expect((await backupToday(deps)).outcome).toBe("stopped");
    const r = await backupToday({ ...deps, signal: new AbortController().signal, fetchMedia: async () => ({ bytes: PNG, mime: "" }) });
    expect(r).toMatchObject({ outcome: "done", totals: { messages: 5, images: 1 } });
  });

  it("file quá lớn hoặc tắt trong cài đặt thì bỏ qua, không tải", async () => {
    msgs[111] = [say(9, at("10:00"), { title: "to.zip", href: "https://f/to.zip", params: JSON.stringify({ fileSize: 60 * 1024 * 1024 }) }, { type: "MSG_FILE" })];
    const r = await backupToday(deps);
    expect(r.skipped.media).toBe(1);
    expect(fetched).not.toContain("https://f/to.zip");
  });

  describe("luật riêng từng cuộc", () => {
    const K = "g_900001";
    it("tắt một nhóm: không đọc, không tạo thư mục, không báo thiếu", async () => {
      const asked: string[] = []; const read = deps.zalo.messages;
      deps.zalo.messages = (k, a, b) => { asked.push(k); return read(k, a, b); };
      convs[0]!.last = { id: "7000000000099", ts: at("14:00") };
      const r = await backupToday({ ...deps, rules: { [K]: { on: false } } });
      expect(asked).toEqual(["111"]);
      expect(r).toMatchObject({ skipped: { off: 1 }, incomplete: [], totals: { conversations: 1 } });
      expect(JSON.stringify(await store.snapshot())).not.toContain("gia-dinh");
    });
    it("mặc định tắt, chỉ bật nhóm được chọn", async () => {
      const r = await backupToday({ ...deps, settings: { ...DEFAULTS, base: { ...DEFAULTS.base, on: false } }, rules: { [K]: { on: true } } });
      expect(r).toMatchObject({ skipped: { off: 1 }, totals: { conversations: 1, messages: 4, images: 1 } });
    });
    it("tắt ảnh: vẫn có tin, không tải ảnh; bật lại thì tải", async () => {
      const r = await backupToday({ ...deps, rules: { [K]: { image: false } } });
      expect(fetched).toEqual([]);
      expect(r).toMatchObject({ skipped: { media: 1 }, mediaFailed: [], totals: { images: 0, messages: 5 } });
      expect((await store.json<DayFile>(`${DAY}.json`)).messages[2]!.media![0]).toMatchObject({ status: "skipped" });
      expect((await backupToday(deps)).totals).toMatchObject({ images: 1, newMessages: 0 });
    });
    it("tắt tin nhắn: chỉ còn ảnh, không lọt lời chat hay tên người khác", async () => {
      msgs.g900001!.push(say(20, at("08:02"), { oriUrl: "https://ori/z", title: "chú thích ảnh" }, { type: "MSG_PHOTO", quote: { ownerId: "111", globalMsgId: 7000000000003, msg: "Hoá đơn tiền điện" } }), say(21, at("09:30"), "lời người khác", { from: "222", fromName: "Người Lạ" }));
      const r = await backupToday({ ...deps, rules: { [K]: { messages: false } } });
      const d = await store.json<DayFile>(`${DAY}.json`);
      expect(d.messages.map((m) => [m.type, m.text])).toEqual([["image", ""], ["image", "chú thích ảnh"]]);
      expect(r.totals.images).toBe(2);
      const all = JSON.stringify(await Promise.all([...store.files].filter(([k]) => !k.includes("u_111")).map(async ([k, b]) => [k, await b.text()])));
      expect(all).not.toMatch(/Hoá đơn|hoa-don|lời người khác|Người Lạ|chào/);
      expect((await store.json<ConversationInfo>(`999/conversations/${G}/info.json`)).coverage).toEqual([]);
    });
    it("tắt tin nhắn sau khi đã backup: không xoá tin cũ, vẫn đánh dấu ảnh bị thu hồi", async () => {
      await backupToday(deps);
      msgs.g900001![3] = say(4, at("08:01"), "", { type: "MSG_UNDO" });
      msgs.g900001!.push(say(22, at("10:00"), "tin mới"));
      await backupToday({ ...deps, rules: { [K]: { messages: false } } });
      const d = await store.json<DayFile>(`${DAY}.json`);
      expect(d.messages).toHaveLength(4);
      expect(d.messages[2]).toMatchObject({ recalled: true, media: [{ status: "saved" }] });
    });
  });

  it("không ghi đè file JSON hỏng, vẫn backup các cuộc khác", async () => {
    await backupToday(deps);
    store.files.set(`${DAY}.json`, new Blob(["{hỏng"]));
    const r = await backupToday(deps);
    expect(r).toMatchObject({ outcome: "done", errors: [{ conversation: "Nhóm gia đình" }], totals: { conversations: 1 } });
    expect(await store.files.get(`${DAY}.json`)!.text()).toBe("{hỏng");
  });
});

it("đọc được cài đặt của bản 0.1", () => {
  expect(readSettings({ markdown: false, voice: false, video: { on: false, maxMB: 20 }, file: { on: true, maxMB: 10 } }))
    .toEqual({ ...DEFAULTS, markdown: false, base: { ...DEFAULTS.base, voice: false, video: false }, maxMB: { video: 20, file: 10 } });
  expect(readSettings(null)).toEqual(DEFAULTS);
});
