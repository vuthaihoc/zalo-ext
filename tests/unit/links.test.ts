/** Link: địa chỉ dễ đọc, ảnh trong thẻ xem trước của Zalo, ảnh và tên video YouTube khi người dùng bật. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readable, youtubeId } from "../../src/core/links.ts";
import { merge } from "../../src/core/merge.ts";
import { normalize } from "../../src/core/normalize.ts";
import type { Bytes, DayFile, Message } from "../../src/core/types.ts";
import { flush } from "../../src/engine/flush.ts";
import { DEFAULTS, MediaError, type Deps } from "../../src/engine/types.ts";
import { unite } from "../../src/engine/union.ts";
import { search } from "../../src/library/library.ts";
import { rowsOf } from "../../src/library/library.ts";
import { parseQuery } from "../../src/library/query.ts";
import type { Shelf } from "../../src/library/thumbs.ts";
import { tubeOf } from "../../src/library/youtube.ts";
import { StoreError } from "../../src/storage/store.ts";
import { Disk, say, ts, World } from "./kit.ts";

const DAY = "2026-12-22", jpeg = (...n: number[]) => new Uint8Array([0xff, 0xd8, 0xff, ...n]) as Bytes, FILE = "999/conversations/g_1__nhom/2026/2026-12-22.json";
const card = (id: number, thumb: string, url = "https://bao.vn/tin", x = {}) => say(id, ts(DAY, "10:00") + id, { type: "MSG_CONTACT", message: { action: "recommened.link", href: url, title: `xem ${url}`, description: "mô tả", params: '{"mediaTitle":"Tên bài"}', thumb }, ...x });
const T = (n: string) => `https://photo-link-talk.zadn.vn/${n}`;

describe("Địa chỉ dễ đọc", () => {
  it("mã video YouTube ở mọi kiểu link", () => {
    for (const u of ["https://youtu.be/jNQXAC9IVRw?si=x", "https://www.youtube.com/watch?v=jNQXAC9IVRw&t=3", "https://m.youtube.com/watch?list=a&v=jNQXAC9IVRw", "https://youtube.com/shorts/jNQXAC9IVRw?feature=share", "https://www.youtube.com/live/jNQXAC9IVRw", "https://music.youtube.com/watch?v=jNQXAC9IVRw"]) expect(youtubeId(u), u).toBe("jNQXAC9IVRw");
    for (const u of ["https://www.youtube.com/@kenh", "https://www.youtube.com/playlist?list=PL1", "https://youtube.com.xau.vn/watch?v=jNQXAC9IVRw", "https://bao.vn/?v=jNQXAC9IVRw", "https://youtu.be/../../x", "không phải link"]) expect(youtubeId(u), u).toBeNull();
  });
  it("tên trang đứng đầu, bỏ đuôi theo dõi, hiện chữ có dấu, cắt giữa khi quá dài", () => {
    expect(readable("https://www.bao.vn/thoi-su/tin-hay-123.html?utm_source=zalo&fbclid=abc")).toBe("bao.vn/thoi-su/tin-hay-123.html"); expect(readable("https://bao.vn/")).toBe("bao.vn"); expect(readable("https://bao.vn/xem?id=12")).toBe("bao.vn/xem?id=12");
    expect(readable("https://vi.wikipedia.org/wiki/H%C3%A0_N%E1%BB%99i")).toBe("vi.wikipedia.org/wiki/Hà_Nội"); expect(readable("https://a.vn/%E0%A4%A")).toBe("a.vn/%E0%A4%A"); expect(readable("https://youtu.be/jNQXAC9IVRw")).toBe("Video trên YouTube"); expect(readable("https://youtube.com/shorts/jNQXAC9IVRw")).toBe("Video ngắn trên YouTube");
    const long = readable(`https://a.vn/${"x".repeat(200)}/cuoi`); expect(long.length).toBeLessThan(80); expect(long).toMatch(/^a\.vn\/x+…x+\/cuoi$/);
  });
  it("link giả dạng: luôn thấy tên trang thật, không lọt ký tự ẩn hay đảo chiều", () => {
    expect(readable("https://google.com@xau.vn/dang-nhap")).toBe("xau.vn/dang-nhap"); expect(readable("https://xau.vn/%E2%80%AEmoc.elgoog%0A")).toBe("xau.vn/moc.elgoog");
  });
});

describe("Ảnh trong thẻ xem trước của Zalo", () => {
  let w: World, got: string[], reply: (url: string) => Bytes;
  const run = (o = {}, over: Partial<Deps> = {}) => w.run("today", o, { fetchMedia: async (url) => { got.push(url); return { bytes: reply(url), mime: "" }; }, ...over });
  const links = async (p = FILE) => (await w.store.json<DayFile>(p)).messages.map((m) => m.link), files = () => [...w.store.files.keys()].filter((k) => k.includes("/links/"));
  beforeEach(() => { w = new World(); w.now = ts(DAY, "20:00"); w.convs = [w.group("1", ts(DAY))]; got = []; reply = (u) => jpeg(u.length); });

  it("lưu một lần cho mọi tin và mọi cuộc dùng chung ảnh; địa chỉ ở Zalo không nằm lại trong kho", async () => {
    w.convs.push(w.group("2", ts(DAY), "Hai")); w.local.g1 = [card(1, T("a")), card(2, T("a")), card(3, T("bbb"), "https://khac.vn/")]; w.local.g2 = [card(4, T("a"))];
    expect(await run()).toMatchObject({ outcome: "done", errors: [], mediaFailed: [] }); const l = await links();
    expect(l[0]).toEqual({ url: "https://bao.vn/tin", title: "Tên bài", description: "mô tả", image: expect.stringMatching(/^media\/links\/[0-9a-f]{12}\.jpg$/) }); expect(l[1]).toEqual(l[0]); expect(l[2]!.image).not.toBe(l[0]!.image);
    expect(got.sort()).toEqual([T("a"), T("bbb")]); expect(files()).toHaveLength(2); for (const k of w.store.files.keys()) if (/\.(json|md)$/.test(k)) expect(await w.store.files.get(k)!.text()).not.toContain("zadn.vn");
    got = []; const before = await w.store.files.get(FILE)!.text(); await run(); expect(got).toEqual([]); expect(await w.store.files.get(FILE)!.text()).toBe(before);
  });

  it("không có ảnh, ảnh hỏng hay nằm ở trang khác: nhớ là đã thử, không gọi tới trang đó", async () => {
    w.local.g1 = [card(1, ""), card(2, "https://bao.vn/anh.jpg"), card(3, T("het-han")), card(4, T("trang-loi"))]; reply = (u) => { if (u.includes("het-han")) throw new MediaError("expired", "HTTP 404"); return new TextEncoder().encode("<html>") as Bytes; };
    expect(await run()).toMatchObject({ outcome: "done", mediaFailed: [] }); expect((await links()).map((l) => l!.image)).toEqual([undefined, null, null, null]); expect(got.sort()).toEqual([T("het-han"), T("trang-loi")]);
    got = []; await run(); expect(got).toEqual([]); expect(files()).toEqual([]);
  });

  it("mất mạng thì lần sau lấy lại; tắt lưu ảnh thì không tải, bật lại thì có", async () => {
    w.local.g1 = [card(1, T("a"))]; const off = { settings: { ...DEFAULTS, base: { ...DEFAULTS.base, image: false } } };
    await run({}, off); expect([got.length, (await links())[0]!.image, (await links())[0]!.thumb]).toEqual([0, undefined, undefined]);
    reply = () => { throw new MediaError("failed", "lỗi mạng"); }; await run(); expect((await links())[0]!.image).toBeUndefined(); expect((await links())[0]!.title).toBe("Tên bài");
    reply = () => jpeg(1); await run(); expect((await links())[0]!.image).toMatch(/^media\/links\//);
  });

  it("mất kho lúc đang ghi ảnh thì cả lượt phải báo, không coi là link không có ảnh", async () => {
    w.local.g1 = [card(1, T("a"))]; const write = w.store.write.bind(w.store); w.store.write = async (p, d) => { if (p.includes("/links/")) throw new StoreError("full", "Kho đầy"); return write(p, d); };
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "full" } }); expect(w.store.files.has(FILE)).toBe(false);
  });

  it("gộp với bản đã lưu: giữ ảnh, và tin thu hồi vẫn còn thẻ", () => {
    const m = (x: object) => normalize({ ...card(1, T("a")), ...x }, "999", "Asia/Ho_Chi_Minh") as Message, next = m({}), had = { ...next, link: { url: next.link!.url, image: "media/links/x.jpg" } }, none = { ...next, link: { url: next.link!.url, image: null } };
    expect(next.link!.thumb).toBe(T("a")); expect(merge([had], [next], "")[0]!.link).toEqual({ url: "https://bao.vn/tin", title: "Tên bài", description: "mô tả", image: "media/links/x.jpg" }); expect(merge([none], [next], "")[0]!.link).toMatchObject({ image: null }); expect(merge([none], [had], "")[0]!.link!.image).toBe("media/links/x.jpg");
    expect(merge([had], [m({ type: "MSG_UNDO", message: "đã thu hồi" })], "")[0]).toMatchObject({ recalled: true, link: { image: "media/links/x.jpg" } });
    const day = (l: Message[]) => ({ schema: "khochat/day@1", participants: {}, messages: l }) as unknown as DayFile; expect((unite(FILE, day([none]), day([had])) as DayFile).messages[0]!.link!.image).toBe("media/links/x.jpg"); expect(unite(FILE, day([had]), day([none]))).toBeNull();
  });

  it("phần giữ tạm: đưa cả ảnh của thẻ vào kho, dùng chung giữa hai cuộc", async () => {
    const held = Object.assign(new Disk(), { keys: async () => [...held.all_.keys()], drop: async (l: string[]) => { for (const k of l) held.all_.delete(k); } }) as Disk & { keys(): Promise<string[]>; drop(l: string[]): Promise<void> }, store = new Disk();
    w.convs.push(w.group("2", ts(DAY), "Hai")); w.local.g1 = [card(1, T("a"))]; w.local.g2 = [card(4, T("a"))]; await run({}, { store: held, closing: held });
    await flush({ held, store, markdown: true, now: () => w.now, signal: new AbortController().signal, log: () => {} });
    const image = (JSON.parse(store.get(FILE)!) as DayFile).messages[0]!.link!.image!; expect(store.all_.has(`999/${image}`)).toBe(true); expect((JSON.parse(store.get("999/conversations/g_2__hai/2026/2026-12-22.json")!) as DayFile).messages[0]!.link!.image).toBe(image); expect(store.writes.filter((p) => p.includes("/links/"))).toHaveLength(1);
  });

  it("Thư viện: mục lục có ảnh của link, link gõ trong câu cũng tìm được", async () => {
    w.local.g1 = [card(1, T("a")), say(2, ts(DAY, "11:00"), { message: "xem clip này https://youtu.be/jNQXAC9IVRw nhé" })]; await run(); const people: [string, string][] = [], rows = rowsOf(await w.store.json<DayFile>(FILE), people, new Map());
    const conv = { key: "g_1", name: "Nhóm", people, days: new Map([[DAY, rows]]), info: {} }, hits = search({ convs: [conv] } as never, "links", parseQuery("")); expect(hits.map((h) => [h.link!.url, !!h.link!.image]).sort()).toEqual([["https://bao.vn/tin", true], ["https://youtu.be/jNQXAC9IVRw", false]]);
  });
});

describe("Hỏi YouTube", () => {
  afterEach(() => vi.unstubAllGlobals());
  const setup = (answer: (u: URL) => Response) => {
    const asked: [string, RequestInit][] = [], kept = new Map<string, ArrayBuffer>(), shelf: Shelf = { get: async (k) => kept.get(k), put: async (k, d) => void kept.set(k, d), size: async () => 0, clear: async () => {} };
    vi.stubGlobal("fetch", async (u: string, o: RequestInit) => { asked.push([u, o]); return answer(new URL(u)); }); vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} })); return { asked, kept, open: async () => shelf };
  };
  const good = (u: URL) => (u.host === "i.ytimg.com" ? new Response(jpeg(1, 2)) : Response.json({ title: " Ở sở thú " }));

  it("không gửi cookie hay trang đang đứng, hỏi một lần rồi cất cả ảnh lẫn tên", async () => {
    const s = setup(good); const [a, b] = await Promise.all([tubeOf("aaaaaaaaaa1", s.open), tubeOf("aaaaaaaaaa1", s.open)]); expect(a).toEqual({ title: "Ở sở thú", url: "blob:x" }); expect(b).toBe(a); expect(s.asked).toHaveLength(2);
    for (const [u, o] of s.asked) { expect(["i.ytimg.com", "www.youtube.com"]).toContain(new URL(u).host); expect(o).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" }); }
    await new Promise((r) => setTimeout(r, 5)); expect([...s.kept.keys()].sort()).toEqual(["youtube/aaaaaaaaaa1", "youtube/aaaaaaaaaa1/ten"]); expect(new TextDecoder().decode(s.kept.get("youtube/aaaaaaaaaa1/ten"))).toBe("Ở sở thú");
  });
  it("video đã xoá thì thôi; mất mạng hay bị chặn thì lần sau hỏi lại", async () => {
    let s = setup(() => new Response("", { status: 404 })); expect(await tubeOf("aaaaaaaaaa2", s.open)).toEqual({}); expect(s.kept.size).toBe(0);
    s = setup(() => new Response("", { status: 429 })); await expect(tubeOf("aaaaaaaaaa3", s.open)).rejects.toThrow("429"); s = setup(good); expect(await tubeOf("aaaaaaaaaa3", s.open)).toMatchObject({ title: "Ở sở thú" });
    s = setup((u) => (u.host === "i.ytimg.com" ? new Response("<html>") : new Response("không phải json"))); expect(await tubeOf("aaaaaaaaaa4", s.open)).toEqual({});
  });
});
