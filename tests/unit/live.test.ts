/** Live mode: bộ theo dõi chạy với engine thật, chỉ có Zalo, kho và đồng hồ là giả. */
import { beforeEach, describe, expect, it } from "vitest";
import { type Around, type Batch, type BatchResult, isLive, type LiveState, Watcher } from "../../src/app/live.ts";
import type { ErrorCode } from "../../src/core/errors.ts";
import type { Overrides } from "../../src/core/rules.ts";
import type { DayFile, ZaloMessage } from "../../src/core/types.ts";
import { DEFAULTS, isQuiet, readSettings, type Tired } from "../../src/engine/types.ts";
import type { Last, Reply } from "../../src/zalo/protocol.ts";
import { photo, say, ts, World } from "./kit.ts";

const G1 = "999/conversations/g_1__nhom", no = (code: ErrorCode, error = code as string) => ({ ok: false, code, error }) as const;

class Bench {
  w = new World(); own: Overrides = {}; states: LiveState[] = []; batches: Batch[] = []; asks: string[] = [];
  zalo: "open" | "closed" | "login" = "open"; me = "999"; permission: PermissionState = "granted"; kind = "local"; home = "a"; running = false; reply: BatchResult | null = null;
  sending = new Set<string>(); reacted: Record<string, number> = {}; met = new Set<string>(); tired: Tired = new Map(); dirs: string[] = []; stop = false; quiet = false; woke: boolean[] = [];
  constructor() {
    const { w } = this;
    w.now = ts("2026-12-22", "09:00");
    w.convs = [w.group("1", null), w.group("2", null, "Khác")];
    this.arrive("g1", say(1, ts("2026-12-22", "08:00")));
    this.arrive("g2", say(2, ts("2026-12-21", "08:00")));
  }
  /** Tin mới tới. late: Zalo mới biết là có, chưa ghi xuống máy */
  arrive(key: string, m: ZaloMessage, late = false) {
    if (!late) this.w.local[key] = [...(this.w.local[key] ?? []).filter((x) => x.id !== m.id), m];
    const c = this.w.convs.find((x) => x.key === key)!;
    if (!c.last || m.ts >= c.last.ts) c.last = { id: m.id, ts: m.ts };
  }
  recall(key: string, id: string) { this.w.local[key] = this.w.local[key]!.map((m) => (m.id === id ? { ...m, type: "MSG_UNDO", message: "" } : m)); }
  private gone = (key: string, id: string) => this.w.local[key]?.find((m) => m.id === id)?.type === "MSG_UNDO";
  around: Around = {
    now: () => this.w.now, quiet: () => this.quiet,
    busy: async () => this.running,
    connect: async (wake) => (this.woke.push(wake), this.zalo === "closed" ? no("no-zalo") : this.zalo === "login" ? no("login") : { ok: true, value: { target: 1, account: { id: this.me, name: "Tôi" } } }),
    ask: async (_t, cmd, args) => {
      this.asks.push(cmd);
      if (this.zalo !== "open") return no("no-zalo");
      const since = (args as { since: number }).since;
      const value = cmd === "last" ? this.w.convs.filter((c) => c.last && c.last.ts >= since).map((c): Last => ({ key: c.key, ...c.last!, state: this.gone(c.key, c.last!.id) ? "recalled" : this.sending.has(c.last!.id) ? "sending" : "" }))
        : cmd === "reacted" ? this.reacted
        : cmd === "recalled" ? Object.entries(this.w.local).flatMap(([key, l]) => l.filter((m) => m.ts >= since && m.type === "MSG_UNDO").map((m) => ({ key, id: m.id, ts: m.ts }))) : null;
      return { ok: true, value } as Reply<never>;
    },
    place: async () => ({ id: this.home, kind: this.kind, need: "cần quyền", allowed: async () => this.permission, open: () => this.w.store }),
    choices: async () => ({ base: DEFAULTS.base, own: this.own }),
    save: async (_t, _a, batch) => {
      this.batches.push(batch);
      if (this.reply) return this.reply;
      const out: BatchResult = { done: [], again: [], blocked: [], saved: 0 }, d = this.w.deps({ rules: this.own, tired: this.tired });
      d.zalo = { ...d.zalo, reacted: async () => batch.reacted };
      const r = await this.w.run("live", { part: { ...batch, met: this.met, note: (key, x) => { (x.blocked ? out.blocked : x.again ? out.again : out.done).push(key); if (x.dir) { out.saved++; this.dirs.push(x.dir); } } } }, d);
      return { ...out, ...(r.error && { error: r.error }) };
    },
    show: (s) => { this.states.push(s); },
  };
  watcher = new Watcher(this.around);
  get state() { return this.states.at(-1)!; }
  /** Chạy từng nhịp như service worker, tới khi đồng hồ qua thêm chừng này giây */
  async run(seconds: number) {
    const end = this.w.now + seconds * 1000;
    for (let n = 0; this.w.now < end; n++) {
      if (n > 5000) throw new Error("chạy mãi không nghỉ");
      const wait = await this.watcher.tick();
      this.w.now += Math.max(1, wait);
    }
  }
  backup() { return this.w.run("daily", { sinceOf: () => "2026-12-15" }); }
  async texts(day = "2026-12-22", dir = G1) { const f = await this.w.store.read(`${dir}/2026/${day}.json`); return f ? (JSON.parse(await f.text()) as DayFile).messages.map((m) => m.text) : []; }
  /** Những lần lưu có cuộc này */
  sinceOf(key: string) { return this.batches.map((b) => b.since[key]).filter(Boolean); }
}
let b: Bench;
beforeEach(() => { b = new Bench(); });

describe("Thấy tin mới thì lưu ngay", () => {
  it("chỉ lưu đúng cuộc vừa đổi, không ghi báo cáo, không ghi lại thứ không đổi", async () => {
    await b.backup();
    await b.run(20);
    expect(b.batches).toEqual([]);
    expect(b.state).toEqual({ at: "watching", account: { id: "999", name: "Tôi" } });
    const before = new Map(b.w.store.files), runs = [...before.keys()].filter((k) => k.includes("_runs/")).length;
    b.arrive("g1", say(3, b.w.now));
    await b.run(6);
    expect(await b.texts()).toEqual(["tin 1", "tin 3"]);
    expect(b.batches).toHaveLength(1);
    expect(b.batches[0]).toMatchObject({ since: { g1: "2026-12-22" }, reacted: {} });
    expect(b.dirs).toEqual(["g_1__nhom"]);
    expect(b.states.map((s) => s.at)).toEqual(["watching", "saving", "watching"]);
    expect(b.state.savedAt).toBeGreaterThan(0);
    const changed = [...b.w.store.files].filter(([k, v]) => before.get(k) !== v).map(([k]) => k);
    expect(changed.filter((k) => !k.startsWith(G1) && !k.endsWith("999/conversations.json"))).toEqual([]);
    expect([...b.w.store.files.keys()].filter((k) => k.includes("_runs/"))).toHaveLength(runs);
    const index = await b.w.store.json<{ conversations: { newest: { id: string } }[] }>("999/conversations.json");
    expect(index.conversations[0]!.newest.id).toBe("7000000000003");
  });

  it("vừa mở Thư viện: chạy bù phần chưa có trong kho, đọc từ ngày đã lưu cuối cùng", async () => {
    await b.backup();
    b.arrive("g2", say(4, ts("2026-12-22", "08:30")));
    b.arrive("g2", say(5, ts("2026-12-21", "20:00"))); // tới muộn, nằm trước tin cuối
    await b.run(5);
    expect(b.sinceOf("g2")).toEqual(["2026-12-21"]);
    expect(b.sinceOf("g1")).toEqual([]);
    expect(await b.texts("2026-12-21", "999/conversations/g_2__khac")).toEqual(["tin 2", "tin 5"]);
  });

  it("cuộc chưa từng lưu thì lấy từ một tuần trước, và không lùi quá một tuần", async () => {
    await b.backup();
    b.w.convs.push(b.w.group("3", null, "Mới"));
    b.arrive("g3", say(6, b.w.now));
    b.w.now = ts("2027-01-10", "09:00");
    b.arrive("g1", say(7, b.w.now)); b.arrive("g3", say(8, b.w.now));
    await b.run(5);
    expect(b.sinceOf("g3")).toEqual(["2027-01-03"]);
    expect(b.sinceOf("g1")).toEqual(["2027-01-03"]);
  });

  it("qua nửa đêm: tin hôm qua chưa kịp lưu vẫn được đọc", async () => {
    b.w.now = ts("2026-12-22", "23:59"); await b.backup(); await b.run(5);
    b.arrive("g1", say(10, ts("2026-12-22", "23:59") + 20_000)); b.w.now = ts("2026-12-23", "00:01"); b.arrive("g1", say(11, b.w.now));
    await b.run(5);
    expect([await b.texts(), await b.texts("2026-12-23")]).toEqual([["tin 1", "tin 10"], ["tin 11"]]);
  });

  it("danh sách dài thì chia gói, mới nhất trước, và làm liền nhau", async () => {
    await b.backup();
    b.w.convs = Array.from({ length: 45 }, (_, i) => b.w.group(String(100 + i), null, `Nhóm ${i}`));
    b.w.convs.forEach((c, i) => b.arrive(c.key, say(1000 + i, b.w.now - i * 1000)));
    await b.run(3);
    expect(b.batches.map((x) => Object.keys(x.since).length)).toEqual([20, 20, 5]);
    expect(Object.keys(b.batches[0]!.since)[0]).toBe("g100");
    expect(b.batches.map((x) => x.order)).toEqual([true, false, false]);
  });

  it("gom thay đổi: kho trên máy vài giây một gói, S3 thì thưa hơn", async () => {
    for (const [kind, gap] of [["local", 4], ["s3", 10]] as const) {
      b = new Bench(); b.kind = kind; await b.backup(); await b.run(5);
      const began = b.w.now;
      for (let i = 0; i < 60; i++) { b.arrive("g1", say(20 + i, b.w.now)); await b.run(1); }
      expect(b.batches.length).toBeGreaterThan(1);
      expect(b.batches.length).toBeLessThanOrEqual((b.w.now - began) / 1000 / gap + 1);
      await b.run(60);
      expect(await b.texts()).toHaveLength(61);
    }
  });

  it("Zalo báo có tin mà chưa ghi xuống máy: đọc lại thưa dần, rồi thôi", async () => {
    await b.backup(); await b.run(100);
    const m = say(9, b.w.now);
    b.arrive("g1", m, true);
    await b.run(8);
    expect(await b.texts()).toEqual(["tin 1"]);
    b.arrive("g1", m);
    await b.run(15);
    expect(await b.texts()).toEqual(["tin 1", "tin 9"]);
    b.batches = [];
    b.arrive("g2", say(12, b.w.now), true); // tin này không bao giờ về
    await b.run(1800);
    expect(b.sinceOf("g2")).toHaveLength(6);
  });

  it("tin mình đang gửi: chưa lưu tin đó, gửi xong thì lưu; gửi hỏng thì tin trước nó vẫn được lưu", async () => {
    await b.backup(); await b.run(100);
    const m = say(13, b.w.now);
    b.arrive("g1", m, true); b.sending.add(m.id);
    await b.run(6);
    expect(await b.texts()).toEqual(["tin 1"]);
    b.sending.clear(); b.arrive("g1", m);
    await b.run(6);
    expect(await b.texts()).toEqual(["tin 1", "tin 13"]);
    b.arrive("g1", say(14, b.w.now)); b.arrive("g1", say(15, b.w.now + 1), true); b.sending.add("7000000000015");
    await b.run(5);
    expect(await b.texts()).toContain("tin 14");
    b.batches = [];
    await b.run(1800); // gửi hỏng thì không đọc lại mãi
    expect(b.batches.length).toBeLessThanOrEqual(5);
  });

  /** Mình gửi: "đang gửi" với mã tạm, rồi tin thật vào kho Zalo mà dòng tin cuối vẫn để "đang gửi" */
  const send = (n: number) => {
    const m = say(n, b.w.now), temp = `7000000000999.${n}`;
    b.arrive("g1", { ...m, id: temp, type: "MSG_LOCAL" }); b.sending.add(temp);
    b.w.local.g1 = b.w.local.g1!.map((x) => (x.id === temp ? m : x));
  };
  it("mình nhắn liền nhiều tin: không phải đợi ngừng nhắn mới lưu", async () => {
    await b.backup(); await b.run(100);
    for (let n = 30; n < 40; n++) { send(n); await b.run(7); expect(await b.texts()).toContain(`tin ${n}`); }
  });
  it("kho S3: vừa lưu tin người khác xong, mình trả lời thì ít giây sau cũng có", async () => {
    b.kind = "s3"; await b.backup(); await b.run(100);
    b.arrive("g1", say(20, b.w.now)); await b.run(6);
    expect(await b.texts()).toContain("tin 20");
    send(21); await b.run(12);
    expect(await b.texts()).toContain("tin 21");
  });
});

describe("Lượt thích và tin thu hồi", () => {
  it("lượt thích mới được lưu trong khoảng một phút", async () => {
    await b.backup(); await b.run(100);
    b.reacted = { g1: b.w.now };
    await b.run(65);
    expect(b.batches.filter((x) => x.reacted.g1)).toHaveLength(1);
    await b.run(130);
    expect(b.batches).toHaveLength(1);
  });

  it("thu hồi: tin cuối thì thấy ngay, tin ở giữa thì trong khoảng một phút, và vẫn giữ nội dung", async () => {
    b.arrive("g1", say(16, ts("2026-12-22", "08:10")));
    await b.backup(); await b.run(100);
    b.recall("g1", "7000000000016");
    await b.run(6);
    const day = async () => (JSON.parse(await (await b.w.store.read(`${G1}/2026/2026-12-22.json`))!.text()) as DayFile).messages.map((m) => [m.text, !!m.recalled]);
    expect(await day()).toEqual([["tin 1", false], ["tin 16", true]]);
    b.recall("g1", "7000000000001");
    await b.run(65);
    expect(await day()).toEqual([["tin 1", true], ["tin 16", true]]);
    b.batches = [];
    await b.run(700);
    expect(b.batches).toEqual([]);
  });
});

describe("Tôn trọng lựa chọn", () => {
  it("cuộc đã tắt thì không đụng tới; bật lại thì lấy bù", async () => {
    await b.backup(); await b.run(5);
    b.own = { g_1: { on: false } };
    b.arrive("g1", say(17, b.w.now));
    await b.run(20);
    expect(b.batches).toEqual([]);
    b.own = {};
    await b.run(6);
    expect(await b.texts()).toEqual(["tin 1", "tin 17"]);
  });

  it("Chặn chia sẻ: không lưu gì, và không hỏi lại liên tục", async () => {
    await b.backup(); await b.run(100);
    b.w.convs[0]!.blocked = true;
    for (let i = 0; i < 20; i++) { b.arrive("g1", say(30 + i, b.w.now)); await b.run(10); }
    expect(await b.texts()).toEqual(["tin 1"]);
    expect(b.batches).toHaveLength(1);
    b.w.convs[0]!.blocked = false; // nhóm bỏ chặn: hết hạn chờ thì lấy đủ
    await b.run(600);
    expect(await b.texts()).toHaveLength(21);
  });

  it("tin mã hoá đầu cuối và tin tự huỷ không vào kho", async () => {
    await b.backup(); await b.run(5);
    b.arrive("g1", say(18, b.w.now, { e2ee: true })); b.arrive("g1", say(19, b.w.now + 1, { ttl: 60_000 }));
    await b.run(10);
    expect(b.batches.length).toBeGreaterThan(0);
    expect(await b.texts()).toEqual(["tin 1"]);
  });

  it("ảnh vừa tải hỏng thì không tải lại ở mỗi gói", async () => {
    await b.backup(); await b.run(5);
    let tries = 0;
    Object.defineProperty(b.w, "mediaOk", { get: () => { tries++; return false; } });
    b.arrive("g1", photo(40, b.w.now));
    for (let i = 0; i < 10; i++) { await b.run(6); b.arrive("g1", say(41 + i, b.w.now)); }
    expect(tries).toBe(1);
    expect(b.batches.length).toBeGreaterThan(5);
  });
});

describe("Mất nối, lỗi, và nhường lượt khác", () => {
  it("đóng Zalo thì báo đúng, mở lại thì chạy bù", async () => {
    await b.backup(); await b.run(5);
    b.zalo = "closed";
    await b.run(10);
    expect(b.state).toMatchObject({ at: "trouble", code: "no-zalo" });
    b.arrive("g1", say(50, b.w.now)); b.arrive("g2", say(51, b.w.now));
    b.zalo = "login"; await b.run(6);
    expect(b.state).toMatchObject({ at: "trouble", code: "login" });
    b.zalo = "open"; await b.run(6);
    expect(b.state.at).toBe("watching");
    expect(await b.texts()).toEqual(["tin 1", "tin 50"]);
    // Zalo vừa mở lại, tin cũ hơn còn về sau: có một lần đọc lại
    b.w.local.g1!.push(say(52, b.w.now - 60_000));
    await b.run(100);
    expect(await b.texts()).toContain("tin 52");
  });

  it("đang có lượt khác thì đợi, xong thì làm tiếp phần còn chờ", async () => {
    await b.backup(); await b.run(5);
    b.running = true; b.arrive("g1", say(53, b.w.now));
    await b.run(30);
    expect([b.state.at, b.batches.length]).toEqual(["waiting", 0]);
    b.running = false; await b.run(6);
    expect(await b.texts()).toEqual(["tin 1", "tin 53"]);
  });

  it("gói đang ghi bị lượt khác cắt ngang: không mất cuộc nào", async () => {
    await b.backup(); await b.run(5);
    b.reply = { done: [], again: [], blocked: [], saved: 0 }; b.arrive("g1", say(54, b.w.now));
    await b.run(6);
    b.reply = { busy: true, done: [], again: [], blocked: [], saved: 0 };
    await b.run(6);
    expect(b.state.at).toBe("waiting");
    b.reply = null; await b.run(6);
    expect(await b.texts()).toEqual(["tin 1", "tin 54"]);
  });

  it("không ghi được vào kho: nói rõ, thử lại thưa dần, được phép rồi thì lưu đủ", async () => {
    await b.backup(); await b.run(5);
    b.reply = { done: [], again: [], blocked: [], saved: 0, error: { code: "full", message: "Ổ đĩa đầy" } }; b.arrive("g1", say(55, b.w.now));
    await b.run(300);
    expect(b.state).toMatchObject({ at: "trouble", code: "full", message: "Ổ đĩa đầy" });
    expect(b.batches.length).toBeLessThan(12);
    b.reply = null; b.permission = "prompt"; await b.run(70);
    expect(b.state).toMatchObject({ code: "permission", message: "cần quyền" });
    b.permission = "granted"; await b.run(70);
    expect(await b.texts()).toEqual(["tin 1", "tin 55"]);
  });

  it("tài khoản chưa có trong kho thì không tự tạo kho", async () => {
    await b.run(30);
    expect(b.state).toMatchObject({ at: "trouble", code: "no-backup" });
    expect([b.batches.length, b.w.store.files.size]).toEqual([0, 0]);
    await b.backup(); await b.run(12);
    expect(b.state.at).toBe("watching");
  });

  it("sang kho khác thì so lại từ đầu, không mang theo phần đang chờ", async () => {
    await b.backup(); await b.run(5);
    b.running = true; b.arrive("g1", say(56, b.w.now)); await b.run(3);
    b.running = false; b.home = "b"; await b.run(6);
    expect(b.batches[0]).toMatchObject({ order: true });
    expect(await b.texts()).toEqual(["tin 1", "tin 56"]);
  });

  it("mặc định bật", () => { expect([undefined, null, true, false].map(isLive)).toEqual([true, true, true, false]); });
});

describe("Chỉ có Zalo đang mở: nhịp chậm", () => {
  beforeEach(async () => { b.quiet = true; await b.backup(); await b.run(60); b.batches = []; });
  /** Mỗi `step` giây có một tin mới, trong `seconds` giây */
  const chat = async (seconds: number, step: number, from = 1000) => {
    const start = b.w.now, end = start + seconds * 1000; let n = 0;
    while (b.w.now < end) {
      for (; start + n * step * 1000 <= b.w.now; n++) b.arrive("g1", say(from + n, start + n * step * 1000));
      const wait = await b.watcher.tick();
      b.w.now += Math.max(1, wait);
    }
    return n;
  };

  it("tin đầu tiên vẫn được lưu sớm, sau đó gom lại; không sót tin nào", async () => {
    b.arrive("g1", say(100, b.w.now)); await b.run(25); expect(b.batches).toHaveLength(1); expect(await b.texts()).toContain("tin 100");
    const n = await chat(600, 7); await b.run(90); expect(b.batches.length).toBeLessThanOrEqual(13); expect(b.batches.length).toBeGreaterThanOrEqual(9);
    expect((await b.texts()).filter((t) => Number(t.slice(4)) >= 1000)).toHaveLength(n);
  });

  it("nhóm nhắn liên tục 8 tiếng: kho trên mạng chỉ bị gọi khoảng nghìn lần, thay vì hàng chục nghìn", async () => {
    b.kind = "s3"; let calls = 0; const { store } = b.w; for (const k of ["read", "write", "list"] as const) { const fn = store[k].bind(store) as (...a: never[]) => never; Object.assign(store, { [k]: (...a: never[]) => { calls++; return fn(...a); } }); }
    const n = await chat(8 * 3600, 60); await b.run(330); const slow = { batches: b.batches.length, calls };
    expect((await b.texts()).filter((t) => Number(t.slice(4)) >= 1000)).toHaveLength(n); expect(slow.batches).toBeLessThan(100); expect(slow.calls).toBeLessThan(1500);
    b.quiet = false; b.batches = []; calls = 0; await chat(600, 10, 9000); expect(calls * 48).toBeGreaterThan(slow.calls * 15);
  }, 30_000);

  it("mở Thư viện giữa lúc đang đợi thì lưu ngay theo nhịp nhanh, đóng lại thì chậm lại", async () => {
    b.kind = "drive"; b.arrive("g1", say(100, b.w.now)); await b.run(25); b.arrive("g1", say(101, b.w.now)); await b.run(60); expect(b.batches).toHaveLength(1);
    b.quiet = false; await b.run(6); expect(b.batches).toHaveLength(2); b.quiet = true; b.arrive("g1", say(102, b.w.now)); await b.run(120); expect(b.batches).toHaveLength(2); await b.run(200); expect(b.batches).toHaveLength(3); expect(await b.texts()).toEqual(expect.arrayContaining(["tin 100", "tin 101", "tin 102"]));
  });

  it("tin bị thu hồi sau khi đã lưu thì giữ được nội dung", async () => {
    const m = say(100, b.w.now); b.arrive("g1", m); await b.run(25); b.recall("g1", m.id); await b.run(240); const f = JSON.parse(await (await b.w.store.read(`${G1}/2026/2026-12-22.json`))!.text()) as DayFile;
    expect(f.messages.find((x) => x.id === m.id)).toMatchObject({ text: "tin 100", recalled: true });
  });

  it("không đánh thức tab Zalo đang ngủ, và thưa dần khi vướng", async () => {
    b.woke = []; b.zalo = "closed"; b.asks = []; await b.run(3600); expect(b.woke.length).toBeLessThan(25); expect(b.woke).not.toContain(true); expect(b.state).toMatchObject({ at: "trouble", code: "no-zalo" });
    b.zalo = "open"; b.arrive("g1", say(100, b.w.now)); await b.run(330); expect(await b.texts()).toContain("tin 100");
    b.quiet = false; b.zalo = "closed"; b.woke = []; await b.run(60); expect(b.woke.length).toBeGreaterThan(9);
  });

  it("tài khoản chưa có trong kho: không hỏi kho liên tục", async () => {
    let asked = 0; const c = new Bench(), read = c.w.store.read.bind(c.w.store); c.quiet = true; c.w.store.read = (p) => { asked++; return read(p); }; await c.run(3600); expect(c.state).toMatchObject({ code: "no-backup" }); expect(asked).toBeLessThan(16);
  });

  it("chưa chọn thì theo công tắc tự động backup", () => {
    const of = (daily: object) => isQuiet(readSettings({ daily })); expect([of({}), of({ on: true }), of({ on: true, live: false }), of({ live: true })]).toEqual([false, true, false, true]);
  });
});
