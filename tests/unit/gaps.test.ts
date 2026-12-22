/** Những tình huống từng làm sót tin mà báo cáo vẫn ghi là đủ. */
import { describe, expect, it, vi } from "vitest";
import type { DayFile } from "../../src/core/types.ts";
import { closeDay, firstDay } from "../../src/core/schedule.ts";
import { createLog, scrub } from "../../src/engine/log.ts";
import { S3Store } from "../../src/storage/s3.ts";
import { photo, say, ts, World } from "./kit.ts";

const all = { reach: { since: null, scope: "all" as const } }, DAY = 864e5;
const daysBack = (n: number, now: number, from = 0) => Array.from({ length: n }, (_, i) => say(from + n - i, now - i * DAY - 36e5));
const dayFile = (w: World, day: string) => w.store.json<DayFile>(`999/conversations/g_1__nhom/${day.slice(0, 4)}/${day}.json`);

describe("Backup tất cả chạy lại", () => {
  it("Zalo không cho hỏi máy chủ: vẫn lưu tin có trên máy, không nhận là đã nối liền", async () => {
    const w = new World(); w.now = ts("2026-10-22", "20:00");
    w.cloud.g1 = daysBack(30, w.now); w.convs = [w.group("1", null)];
    await w.run("all", all);
    w.now += 60 * DAY;
    const fresh = daysBack(60, w.now, 1000);
    w.local.g1!.push(...fresh.slice(0, 20)); w.cloudOn = false;
    const r = await w.run("all", all), i = await w.info();
    expect(r.totals.newMessages).toBe(20);
    expect(r.reached).toMatchObject([{ end: "stuck" }]);
    expect(i.history?.at).toBe("2026-10-22");
    expect(i.coverage.some((c) => c.from <= "2026-11-15" && c.to >= "2026-11-15")).toBe(false);
    w.cloudOn = true; w.cloud.g1.push(...fresh); w.now += DAY;
    await w.run("all", all);
    expect(w.store.days().length).toBe(90);
  });

  it("máy chưa có tin mới nhất: hỏi máy chủ; vẫn không có thì lần sau lấy lại từ chỗ đó", async () => {
    const w = new World(); w.now = ts("2026-12-16", "20:00");
    w.cloud.g1 = daysBack(5, w.now); w.convs = [w.group("1", null)];
    await w.run("all", all);
    w.now = ts("2026-12-22", "20:00"); w.convs = [w.group("1", ts("2026-12-20"))];
    const r = await w.run("all", all);
    expect(r.incomplete.length).toBe(1);
    expect((await w.info()).history?.at).toBe("2026-12-16");
    expect((await w.info()).coverage).toEqual([{ from: "2026-12-12", to: "2026-12-15" }]);
    const late = [17, 18, 19, 20].map((d) => say(100 + d, ts(`2026-12-${d}`)));
    w.cloud.g1.push(...late); w.now += DAY;
    expect((await w.run("all", all)).incomplete).toEqual([]);
    for (const d of [17, 18, 19, 20]) expect(w.store.days()).toContain(`2026-12-${d}`);
  });

  it("bật thêm tin nhắn sau khi đã lùi tới tin đầu tiên: lấy lại đủ mọi ngày", async () => {
    const w = new World(); w.now = ts("2026-12-22", "20:00");
    w.cloud.g1 = [...daysBack(100, w.now), photo(500, w.now - 99 * DAY - 40e5)]; w.convs = [w.group("1", null)];
    await w.run("all", all, { rules: { g_1: { messages: false } } });
    expect(w.store.days().length).toBe(1);
    await w.run("all", all);
    expect(w.store.days().length).toBe(100);
    w.asked = 0; await w.run("all", all);
    expect(w.asked).toBe(0); // đã đủ loại thì không đi lại nữa
  });

  it("ảnh ngày cũ tải hỏng: mọi lượt sau đều thử lại, tối đa 5 lần", async () => {
    const w = new World(); w.now = ts("2026-12-22", "20:00"); w.mediaOk = false;
    w.cloud.g1 = Array.from({ length: 60 }, (_, i) => photo(60 - i, w.now - i * DAY - 36e5)); w.convs = [w.group("1", null)];
    expect((await w.run("all", all)).mediaFailed.length).toBe(60);
    w.mediaOk = true; w.local.g1 = []; // Zalo đã dọn tin khỏi máy, chỉ còn đường dẫn trong kho
    expect((await w.run("daily", { sinceOf: (t) => firstDay(t, undefined) })).totals.images).toBe(60);
    expect(Object.values((await w.info()).days).some((d) => d.pending)).toBe(false);

    const x = new World(); x.now = w.now; x.mediaOk = false; x.cloud.g1 = w.cloud.g1.slice(-1); x.convs = w.convs;
    await x.run("all", all);
    let tries = 1; for (let i = 0; i < 8; i++) tries += (await x.run("today", {})).mediaFailed.length;
    expect(tries).toBe(5);
  });

  it("máy khác tạo thư mục của cuộc này giữa lượt: gộp vào, không ghi đè", async () => {
    const w = new World(); w.now = ts("2026-12-22", "20:00"); w.local.g1 = [say(1, ts("2026-12-22"), { type: "MSG_UNDO", message: "" })]; w.convs = [w.group("1", null)];
    const other = new World(); other.store = w.store; other.now = w.now; other.convs = w.convs; other.local.g1 = [say(1, ts("2026-12-22")), say(2, ts("2026-12-22", "12:00")), say(3, ts("2026-12-21"))];
    const conversations = async () => { await other.run("daily", { sinceOf: () => "2026-12-21" }); return w.convs; };
    await w.run("today", {}, { zalo: { ...w.deps().zalo, conversations } });
    expect((await dayFile(w, "2026-12-22")).messages.map((m) => m.text)).toEqual(["tin 1", "tin 2"]);
    expect(Object.keys((await w.info()).days)).toContain("2026-12-21");
  });
});

describe("Backup hàng ngày", () => {
  it("máy vừa ngủ dậy, Zalo chưa kịp đồng bộ: những lượt sau vẫn lấy đủ", async () => {
    const w = new World(); w.now = ts("2026-12-01", "18:00");
    w.local.g1 = [say(1, ts("2026-12-01"))]; w.convs = [w.group("1", null)];
    let closed: string | undefined, ran: string | undefined;
    const daily = async () => { const r = await w.run("daily", { sinceOf: (t) => firstDay(t, closed) }); closed = closeDay(r.day, ran); ran = r.day; };
    await daily();
    w.now = ts("2026-12-21", "09:00"); await daily(); // nghỉ 20 ngày, chưa thấy tin nào mới
    w.local.g1.push(...Array.from({ length: 21 }, (_, i) => say(10 + i, ts("2026-12-01", "21:00") + i * DAY)));
    w.now = ts("2026-12-22", "09:00"); await daily();
    expect(w.store.days().length).toBe(21);
    expect((await dayFile(w, "2026-12-01")).messages.length).toBe(2);
    expect(closed).toBe("2026-12-20");
  });

  it("hôm nay chưa hết ngày thì chưa tính là đã quét đủ", async () => {
    const w = new World(); w.now = ts("2026-12-20", "08:00");
    w.local.g1 = [say(1, ts("2026-12-20", "07:00"))]; w.convs = [w.group("1", null)];
    await w.run("today", {});
    expect((await w.info()).coverage).toEqual([]);
    w.local.g1.push(say(2, ts("2026-12-20", "21:00")), say(3, ts("2026-12-22", "07:00"))); w.now = ts("2026-12-22", "08:00");
    await w.run("daily", { sinceOf: (t) => firstDay(t, undefined) });
    expect((await dayFile(w, "2026-12-20")).messages.length).toBe(2);
    expect((await w.info()).coverage).toEqual([{ from: "2026-12-15", to: "2026-12-21" }]);
  });
});

it("tắt lưu tin nhắn không làm mất phần trả lời, nhắc tên đã lưu", async () => {
  const w = new World(); w.now = ts("2026-12-22", "20:00"); w.convs = [w.group("1", null)];
  w.local.g1 = [say(1, ts("2026-12-22")), { ...photo(2, ts("2026-12-22", "11:00")), quote: { ownerId: "111", globalMsgId: "7000000000001", msg: "tin 1" }, mentions: [{ uid: "5", pos: 0, len: 1 }] }];
  await w.run("today", {}); const a = (await dayFile(w, "2026-12-22")).messages[1]!;
  await w.run("today", {}, { rules: { g_1: { messages: false } } });
  expect(a.quote).toBeTruthy();
  expect((await dayFile(w, "2026-12-22")).messages[1]).toMatchObject({ quote: a.quote, mentions: a.mentions });
});

describe("Nhật ký", () => {
  it("không để lọt tên nhóm, tên người từ đường dẫn", () => {
    expect(scrub({ conv: "g_1", error: 'File "999/conversations/g_1__gia-dinh-tran-b/2026/2026-12-22.json" hỏng', n: 1 })).toEqual({ conv: "g_1", error: 'File "999/conversations/g_1__…/2026/2026-12-22.json" hỏng', n: 1 });
    expect(scrub("media/images/20261222-143005__nhom__tran-thi-b__641.jpg lỗi")).toBe("media/images/20261222-143005__… lỗi");
  });

  it("kho chậm thì ghi thưa ra, và đóng lại nhanh", async () => {
    vi.useFakeTimers();
    try {
      let writes = 0, last = "";
      const store = { read: async () => null, list: async () => [], write: async (_: string, d: string | Blob) => { writes++; await new Promise((r) => setTimeout(r, 10_000)); last = typeof d === "string" ? d : await d.text(); } };
      const l = createLog(store as never, "x", Date.now);
      for (let i = 0; i < 600; i++) { l.log("saved", { i }); await vi.advanceTimersByTimeAsync(1000); }
      expect(writes).toBeLessThan(8);
      const t = Date.now(); let end = 0;
      const c = l.close().then(() => { end = Date.now(); });
      await vi.advanceTimersByTimeAsync(60_000); await c;
      expect(end - t).toBeLessThanOrEqual(20_000);
      expect(last).toContain('"i":599');
    } finally { vi.useRealTimers(); }
  });
});

/** Kho S3 nhỏ trong bộ nhớ, có ghi theo điều kiện. weak: đứng sau proxy nén dữ liệu */
function fakeS3(weak = false) {
  const objs = new Map<string, { body: string; etag: string }>(); let n = 0;
  vi.stubGlobal("fetch", async (url: string, o: RequestInit) => {
    if (o.signal?.aborted) throw new DOMException("aborted", "AbortError");
    const u = new URL(url), key = decodeURIComponent(u.pathname).replace(/^\/kho\/?/, ""), h = o.headers as Record<string, string>, cur = objs.get(key);
    if (u.searchParams.has("list-type")) {
      const p = u.searchParams.get("prefix")!, names = new Set([...objs.keys()].filter((k) => k.startsWith(p)).map((k) => k.slice(p.length)).map((rest) => (rest.includes("/") ? `<Prefix>${p}${rest.split("/")[0]}/</Prefix>` : `<Key>${p}${rest}</Key>`)));
      return new Response(`<ListBucketResult>${[...names].join("")}</ListBucketResult>`);
    }
    if (o.method === "PUT") {
      if ((h["if-none-match"] && cur) || (h["if-match"] && cur?.etag !== h["if-match"])) return new Response("<Error><Code>PreconditionFailed</Code></Error>", { status: 412 });
      const etag = `"${++n}"`; objs.set(key, { body: new TextDecoder().decode(o.body as ArrayBuffer), etag });
      return new Response("", { headers: { etag } });
    }
    if (!cur) return new Response(o.method === "HEAD" ? null : "<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
    return new Response(o.method === "HEAD" ? null : cur.body, { headers: { etag: weak ? `W/${cur.etag}` : cur.etag, "content-length": String(cur.body.length) } });
  });
  return objs;
}
const s3 = (stop?: AbortSignal) => new S3Store({ endpoint: "https://s3.test", region: "us-east-1", bucket: "kho", prefix: "", accessKeyId: "a", secretAccessKey: "b" }, stop, async () => {});

describe("Kho S3", () => {
  it("bấm Dừng: báo là đã dừng, và vẫn ghi mục lục cùng báo cáo", async () => {
    const objs = fakeS3(), abort = new AbortController(), w = new World(); w.now = ts("2026-12-22", "20:00");
    w.convs = ["1", "2", "3"].map((i) => w.group(i, null)); for (const i of ["1", "2", "3"]) w.local[`g${i}`] = [say(Number(i), ts("2026-12-22"))];
    const r = await w.run("daily", {}, { store: s3(abort.signal), closing: s3(), signal: abort.signal, onProgress: (p) => { if (p.done === 1) abort.abort(); } });
    expect(r).toMatchObject({ outcome: "stopped" });
    expect(r.error).toBeUndefined();
    expect([...objs.keys()].filter((k) => /_runs|conversations\.json/.test(k)).length).toBe(2);
  });

  it("proxy đổi mã phiên bản thành dạng yếu: lượt sau vẫn ghi được", async () => {
    fakeS3(true); const w = new World(); w.now = ts("2026-12-22", "20:00"); w.convs = [w.group("1", null)]; w.local.g1 = [say(1, ts("2026-12-22"))];
    await w.run("today", {}, { store: s3() }); w.local.g1.push(say(2, ts("2026-12-22", "12:00")));
    expect(await w.run("today", {}, { store: s3() })).toMatchObject({ outcome: "done", errors: [], totals: { newMessages: 1 } });
  });

  it("máy khác tạo cuộc này giữa lượt: phát hiện được và gộp", async () => {
    const objs = fakeS3(), w = new World(), o = new World(); w.now = o.now = ts("2026-12-22", "20:00"); w.convs = o.convs = [w.group("1", null)];
    w.local.g1 = [say(1, ts("2026-12-22"), { type: "MSG_UNDO", message: "" })]; o.local.g1 = [say(1, ts("2026-12-22")), say(2, ts("2026-12-22", "12:00"))];
    const conversations = async () => { await o.run("today", {}, { store: s3() }); return w.convs; };
    await w.run("today", {}, { store: s3(), zalo: { ...w.deps().zalo, conversations } });
    expect((JSON.parse(objs.get("999/conversations/g_1__nhom/2026/2026-12-22.json")!.body) as DayFile).messages.map((m) => m.text)).toEqual(["tin 1", "tin 2"]);
  });
});
