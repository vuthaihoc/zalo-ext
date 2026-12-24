import { beforeEach, describe, expect, it } from "vitest";
import { fullestFrame } from "../../src/core/image/frames.ts";
import { stickerLabel, stickerName, stickerOf } from "../../src/core/stickers.ts";
import type { Bytes, Stickers, ZaloMessage } from "../../src/core/types.ts";
import { AppError } from "../../src/core/errors.ts";
import { flush } from "../../src/engine/flush.ts";
import { MediaError, type Deps, type ZaloSource } from "../../src/engine/types.ts";
import { Memory, say, ts, World } from "./kit.ts";

const TODAY = "2026-12-22", PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (...x: number[]) => new Uint8Array([...PNG, ...x]) as Bytes;
const deflate = async (b: Uint8Array) => new Uint8Array(await new Response(new Blob([b as Bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
/** Đóng zip như máy chủ Zalo: từng khung một file, có danh sách ở cuối */
async function zip(files: Record<string, Uint8Array>, method = 8): Promise<Bytes> {
  const parts: Uint8Array[] = [], list: Uint8Array[] = [];
  const block = (size: number, fields: [number, number, 2 | 4][]) => { const b = new Uint8Array(size), v = new DataView(b.buffer); for (const [at, x, n] of fields) if (n === 2) v.setUint16(at, x, true); else v.setUint32(at, x, true); return b; };
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const body = method ? await deflate(data) : data, label = new TextEncoder().encode(name);
    parts.push(block(30, [[0, 0x04034b50, 4], [8, method, 2], [18, body.length, 4], [22, data.length, 4], [26, label.length, 2]]), label, body);
    list.push(block(46, [[0, 0x02014b50, 4], [10, method, 2], [20, body.length, 4], [24, data.length, 4], [28, label.length, 2], [42, at, 4]]), label);
    at += 30 + label.length + body.length;
  }
  const n = Object.keys(files).length, end = block(22, [[0, 0x06054b50, 4], [8, n, 2], [10, n, 2], [12, list.reduce((x, b) => x + b.length, 0), 4], [16, at, 4]]);
  return new Uint8Array(await new Blob([...parts, ...list, end] as Bytes[]).arrayBuffer());
}

describe("Nhãn động đóng trong zip", () => {
  it("lấy khung nặng nhất, dù nén hay không", async () => {
    const files = { "01.png": png(1), metadata: new Uint8Array(500), "09.png": png(9, 9, 9, 9, 9), "12.png": png(1, 2) };
    for (const method of [8, 0]) expect(await fullestFrame(await zip(files, method))).toEqual(png(9, 9, 9, 9, 9));
  });
  it("không phải zip, zip không có ảnh, zip hỏng thì trả về null hoặc báo lỗi chứ không treo", async () => {
    expect(await fullestFrame(png(1, 2, 3))).toBeNull();
    expect(await fullestFrame(new Uint8Array() as Bytes)).toBeNull();
    expect(await fullestFrame(await zip({ metadata: new Uint8Array(9) }))).toBeNull();
    const cut = await zip({ "1.png": png(...Array(200).fill(7)) }); cut.fill(255, 35, 40);
    await expect(fullestFrame(cut)).rejects.toThrow();
    expect(await fullestFrame(await zip({ "1.png": new Uint8Array(3 * 1024 * 1024) }))).toBeNull(); // bung ra quá lớn
  });
});

describe("Tên nhãn dán", () => {
  const list = { stickers: { "5_1": { text: "Xin chào", pack: "Mèo" }, "5_2": { text: "", pack: "Mèo" }, "5_3": { text: ":-)" }, "5_4": {} } } as unknown as Stickers;
  it("ưu tiên chữ của nhãn; trống hoặc chỉ là ký hiệu thì dùng tên bộ; không có gì thì để chung chung", () => {
    expect(["5_1", "5_2", "5_3", "5_4", "9_9"].map((k) => stickerLabel(list, k))).toEqual(["[Nhãn dán: Xin chào]", "[Nhãn dán: Mèo]", "[Nhãn dán]", "[Nhãn dán]", "[Nhãn dán]"]);
    expect(stickerLabel(null, "5_1")).toBe("[Nhãn dán]");
    expect(stickerName(undefined)).toBe("");
  });
  it("đọc khoá", () => {
    expect(stickerOf("-1_7")).toEqual({ catId: -1, id: 7 });
    for (const bad of ["5_0", "5", "a_1", "5_1/../x"]) expect(stickerOf(bad)).toBeNull();
  });
});

describe("Lưu hình nhãn dán", () => {
  type Told = Record<string, { text: string; pack?: string; urls?: string[] }>;
  let w: World, told: Told, asked: string[][], got: string[], reply: (url: string) => Bytes;
  const zalo = (): ZaloSource => ({ ...w.deps().zalo, stickers: async (list) => { const keys = list.map((s) => `${s.catId}_${s.id}`); asked.push(keys); return Object.fromEntries(keys.filter((k) => told[k]).map((k) => [k, told[k]!])); } });
  const run = (over: Partial<Deps> = {}, o = {}) => w.run("today", o, { zalo: zalo(), fetchMedia: async (url) => { got.push(url); return { bytes: reply(url), mime: "" }; }, ...over });
  const stick = (id: number, catId: number, sid: number, x: Partial<ZaloMessage> = {}) => say(id, ts(TODAY, "10:00") + id, { type: "MSG_STICKER", message: { id: sid, catId, type: 7 }, ...x });
  const saved = () => w.store.json<Stickers>("999/stickers.json"), files = () => [...w.store.files.keys()].filter((k) => k.includes("/stickers/"));
  const text = async (p: string) => (await w.store.files.get(p)!.text());
  const day = "999/conversations/g_1__nhom/2026/2026-12-22";
  beforeEach(() => {
    w = new World(); w.now = ts(TODAY, "20:00"); asked = []; got = []; reply = (u) => png(u.length % 7, u.length);
    w.convs = [w.group("1", ts(TODAY))];
    w.local.g1 = [stick(1, 10, 501), stick(2, 10, 501), stick(3, 11, 502), stick(4, 0, 5), say(5, ts(TODAY, "11:00"))];
    told = { "10_501": { text: "Xin chào", pack: "Mèo" }, "11_502": { text: "", pack: "Gấu_nâu" }, "0_5": { text: "", pack: "Củ hành" } };
  });

  it("mỗi nhãn lưu một lần, kèm chữ và tên bộ; Markdown ghi rõ ngay lần đầu", async () => {
    await run();
    const s = await saved();
    expect(s.stickers).toEqual({
      "10_501": { text: "Xin chào", pack: "Mèo", path: expect.stringMatching(/^media\/stickers\/10_501__[0-9a-f]{12}\.png$/) },
      "11_502": { text: "", pack: "Gấu_nâu", path: expect.any(String) }, "0_5": { text: "", pack: "Củ hành", path: expect.any(String) },
    });
    expect(got.sort()).toEqual(["https://stc-chat.zdn.vn/images/stickers/default/thumb/5.png", "https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=501&size=240", "https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=502&size=240"]);
    expect(files()).toHaveLength(3);
    const md = await text(`${day}.md`);
    expect(md.match(/\\\[Nhãn dán: Xin chào\\\]/g)).toHaveLength(2);
    expect(md).toContain("\\[Nhãn dán: Gấu\\_nâu\\]");
  });

  it("chạy lại thì không hỏi, không tải, không ghi lại gì", async () => {
    await run();
    const json = w.store.files.get("999/stickers.json"); asked = []; got = [];
    await run();
    expect([asked, got]).toEqual([[], []]);
    expect(w.store.files.get("999/stickers.json")).toBe(json);
  });

  it("nhãn động dạng zip: ưu tiên hình Zalo đưa, không có mới lấy một khung; địa chỉ chính không có hình thì cũng dùng địa chỉ Zalo đưa", async () => {
    told["11_502"]!.urls = ["https://zalo-api.zadn.vn/khac/502"];
    told["0_5"]!.urls = ["https://zalo-api.zadn.vn/khac/zip", "https://zalo-api.zadn.vn/khac/5"];
    const frames = await zip({ "1.png": png(1), "2.png": png(1, 2, 3) });
    reply = (u) => (u.includes("501") || u.endsWith("/zip") || u.includes("default") ? frames : u.includes("eid=502") ? new Uint8Array([1, 2, 3]) as Bytes : png(4));
    await run();
    const s = await saved();
    expect(new Uint8Array(await w.store.files.get(`999/${s.stickers["10_501"]!.path}`)!.arrayBuffer())).toEqual(png(1, 2, 3));
    expect(got).toContain("https://zalo-api.zadn.vn/khac/502");
    expect(s.stickers["11_502"]!.path).toBeTruthy();
    expect(new Uint8Array(await w.store.files.get(`999/${s.stickers["0_5"]!.path}`)!.arrayBuffer())).toEqual(png(4));
  });

  it("Zalo không còn hình, hoặc không nói được chữ: hôm nay thôi, hôm sau thử lại", async () => {
    delete told["10_501"];
    reply = (u) => { if (u.includes("502")) throw new MediaError("expired", "HTTP 404"); return png(1); };
    await run();
    expect((await saved()).stickers).toMatchObject({ "10_501": { path: expect.any(String), tried: TODAY }, "11_502": { text: "", tried: TODAY } });
    asked = []; got = [];
    await run();
    expect([asked, got]).toEqual([[], []]);
    w.now += 864e5; told["10_501"] = { text: "Xin chào" }; reply = () => png(1);
    await run();
    expect(asked).toEqual([["10_501"]]);
    expect(got).toEqual(["https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=502&size=240"]);
    for (const s of Object.values((await saved()).stickers)) expect(s).toEqual({ path: expect.any(String), text: expect.any(String), ...(s.pack && { pack: s.pack }) });
  });

  it("mất mạng thì thôi sớm mà vẫn nhớ còn thiếu, lượt sau tải đủ dù tin đó không đọc lại", async () => {
    w.local.g1 = Array.from({ length: 40 }, (_, i) => stick(i + 1, 10, 600 + i));
    reply = () => { throw new MediaError("failed", "lỗi mạng"); };
    expect(await run()).toMatchObject({ outcome: "done", errors: [], totals: { messages: 40 } });
    expect(got.length).toBeLessThanOrEqual(10);
    w.local.g1 = []; reply = () => png(1);
    await run();
    expect(files()).toHaveLength(40);
  });

  it("phần nhãn dán hỏng thì tin nhắn vẫn lưu đủ, hình vẫn có; mất đăng nhập thì cả lượt dừng", async () => {
    const fail = (e: Error): ZaloSource => ({ ...zalo(), stickers: async () => { throw e; } });
    expect(await run({ zalo: fail(new AppError("changed", "Zalo đổi mã")) })).toMatchObject({ outcome: "done", errors: [], totals: { messages: 5 } });
    expect(files()).toHaveLength(3);
    w.store.files.clear();
    expect(await run({ zalo: fail(new AppError("login", "Zalo chưa đăng nhập.")) })).toMatchObject({ outcome: "failed", error: { code: "login" } });
  });

  it("chưa đọc được tên bộ thì hôm sau hỏi lại, đã biết là không có tên thì thôi", async () => {
    told = { "10_501": { text: "", pack: "" }, "11_502": { text: "" }, "0_5": { text: "Hí hí" } };
    await run();
    asked = []; got = []; w.now += 864e5; told["11_502"]!.pack = "Gấu nâu";
    await run();
    expect([asked, got]).toEqual([[["11_502"]], []]);
    expect((await saved()).stickers["11_502"]).toEqual({ text: "", pack: "Gấu nâu", path: expect.any(String) });
  });

  it("Zalo im lặng thì chỉ hỏi hai lần rồi thôi, khỏi bắt cả lượt chờ", async () => {
    w.local.g1 = Array.from({ length: 100 }, (_, i) => stick(i + 1, 10, 600 + i));
    await run();
    expect(asked.map((x) => x.length)).toEqual([20, 20]);
    expect(files()).toHaveLength(100);
  });

  it("mất kho giữa chừng thì cả lượt dừng", async () => {
    const write = w.store.write.bind(w.store);
    w.store.write = async (p, d) => { if (p.includes("/stickers/")) throw new AppError("missing", "Không thấy thư mục"); return write(p, d); };
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "missing" } });
  });

  it("bấm Dừng khi đang tải thì hình đã lưu vẫn có trong danh sách", async () => {
    w.local.g1 = Array.from({ length: 40 }, (_, i) => stick(i + 1, 10, 600 + i));
    const stop = new AbortController();
    let n = 0;
    reply = () => { if (++n === 8) stop.abort(); return png(n); };
    expect(await run({ signal: stop.signal })).toMatchObject({ outcome: "stopped" });
    expect(Object.values((await saved()).stickers).filter((s) => s.path).length).toBe(files().length);
    expect(files().length).toBeGreaterThan(0);
  });

  it("tin lưu từ trước: xét cả kho đúng một lần, chỉ khi đã có mục lục, không xét khi backup riêng một cuộc", async () => {
    w.local.g1 = [say(5, ts(TODAY, "11:00"))];
    let called = 0, list: string[] | null = null;
    const stickers = async () => { called++; return list; };
    await run({ stickers }, { only: { key: "g_1", days: 1 } });
    expect(called).toBe(0);
    await run({ stickers });
    expect([called, w.store.files.has("999/stickers.json")]).toEqual([1, false]);
    list = ["10_501", "hỏng", "0_0", "11_502"];
    await run({ stickers });
    expect(await saved()).toMatchObject({ swept: true, stickers: { "10_501": { path: expect.any(String), text: "Xin chào" }, "11_502": { path: expect.any(String) } } });
    await run({ stickers });
    expect(called).toBe(2);
    expect(files()).toHaveLength(2);
  });

  it("lượt giữ tạm không đụng tới nhãn dán; lúc chép vào kho thì Markdown vẫn ghi được chữ đã biết", async () => {
    await run();
    const held = Object.assign(new Memory(), { keys: async () => [...held.files.keys()], drop: async (l: string[]) => { for (const k of l) held.files.delete(k); }, size: async () => 0 });
    w.local.g1!.push(stick(9, 10, 501)); got = [];
    await run({ zalo: { ...zalo(), stickers: undefined }, store: held });
    expect([got, held.files.has("999/stickers.json")]).toEqual([[], false]);
    await flush({ held, store: w.store, markdown: true, now: () => w.now, signal: new AbortController().signal, log: () => {} });
    expect((await text(`${day}.md`)).match(/\\\[Nhãn dán: Xin chào\\\]/g)).toHaveLength(3);
  });

  it("Live mode: các gói dùng chung danh sách đã xét, không hỏi lại nhãn đang hỏng", async () => {
    delete told["10_501"];
    const met = new Set<string>(), part = () => ({ part: { since: { g1: TODAY }, met, note: () => {} } });
    reply = () => { throw new MediaError("failed", "lỗi mạng"); };
    await w.run("live", part(), { zalo: zalo(), fetchMedia: async (u) => { got.push(u); return { bytes: reply(u), mime: "" }; } });
    const n = [asked.length, got.length];
    w.local.g1!.push(say(6, ts(TODAY, "12:00")));
    await w.run("live", part(), { zalo: zalo(), fetchMedia: async (u) => { got.push(u); return { bytes: reply(u), mime: "" }; } });
    expect([asked.length, got.length]).toEqual(n);
  });
});
