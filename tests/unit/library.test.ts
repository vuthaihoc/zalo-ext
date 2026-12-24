import { beforeEach, describe, expect, it } from "vitest";
import type { Bytes, ConversationInfo, DayFile, Message } from "../../src/core/types.ts";
import { accountsIn, dayState, openArchive, refreshArchive, search, senderOf, type Cache, type Saved, type Want } from "../../src/library/library.ts";
import { highlight, parseQuery, readDate, snippet } from "../../src/library/query.ts";
import type { Store } from "../../src/storage/store.ts";

const has = (x: Partial<ReturnType<typeof parseQuery>>) => ({ words: [], from: [], in: [], has: [], ...x });
describe("Câu tìm kiếm", () => {
  it("bỏ dấu, tách từ, giữ cụm trong ngoặc kép", () => {
    expect(parseQuery('Hoá đơn "tiền điện"')).toEqual(has({ words: ["hoa", "don", "tien dien"] }));
    expect(parseQuery('from:"Trần B" in:gia has:ảnh nhóm:"Gia đình" có:tệp')).toEqual(has({ from: ["tran b"], in: ["gia", "gia dinh"], has: ["image", "file"] }));
  });
  it("ngày viết kiểu nào cũng được", () => {
    expect(parseQuery("từ:01/12/2026 trước:2026-12-20")).toEqual(has({ since: "2026-12-01", until: "2026-12-19" }));
    expect(parseQuery("ngày:12/2026")).toEqual(has({ since: "2026-12-01", until: "2026-12-31" }));
    expect(readDate("2026-02-30")).toBeNull();
    expect(readDate("2/2028")).toEqual(["2028-02-01", "2028-02-29"]);
  });
  it("không nhầm link và dấu hai chấm với bộ lọc", () => {
    expect(parseQuery("https://vi.du/a?b=1").words).toEqual(["https://vi.du/a?b=1"]);
    expect(parseQuery("giờ:10").words).toEqual(["gio:10"]);
    expect(parseQuery("has:gì-đó before:mai").words).toEqual(["has:gi-do", "before:mai"]);
    expect(parseQuery('dở "chưa đóng').words).toEqual(["do", "chua dong"]);
  });
  it("tô sáng đúng chỗ trên chữ có dấu", () => {
    expect(highlight("Hoá đơn điện 👍 hoá", ["hoa", "dien"])).toEqual([{ text: "Hoá", hit: true }, { text: " đơn ", hit: false }, { text: "điện", hit: true }, { text: " 👍 ", hit: false }, { text: "hoá", hit: true }]);
    expect(highlight("Hoa\u0301 đơn".normalize("NFD"), ["hoa don"]).filter((x) => x.hit).length).toBe(1);
    const long = `${"mở đầu ".repeat(60)}tiền điện tháng này`;
    expect(snippet(long, ["tien dien"])).toContain("tiền điện");
    expect(snippet(long, ["tien dien"]).length).toBeLessThan(170);
  });
});

class Memory implements Store {
  files = new Map<string, string>(); reads: string[] = [];
  async read(p: string) { this.reads.push(p); const t = this.files.get(p); return t === undefined ? null : new Blob([t]); }
  async write(p: string, d: Bytes | string | Blob) { this.files.set(p, await new Blob([d]).text()); }
  async list(dir: string) { const at = dir ? `${dir}/` : ""; return [...new Set([...this.files.keys()].filter((k) => k.startsWith(at)).map((k) => k.slice(at.length).split("/")[0]!))]; }
}
const cacheOf = () => { const m = new Map<string, Saved>(); return { m, get: async (k: string) => structuredClone(m.get(k)), put: async (k: string, v: unknown) => void m.set(k, structuredClone(v) as Saved), drop: async (k: string) => void m.delete(k) } satisfies Cache & { m: Map<string, Saved> }; };

let store: Memory, cache: ReturnType<typeof cacheOf>;
const msg = (id: string, day: string, from: string, x: Partial<Message> = {}): Message => ({ id, cliMsgId: id, ts: Date.parse(`${day}T10:00:00+07:00`) + Number(id), time: `${day}T10:00:00+07:00`, from, type: "text", text: "", ...x });
function put(dir: string, name: string, days: Record<string, Message[]>, at = "2026-12-22T09:00:00+07:00") {
  const type = dir[0] === "g" ? "group" : "user", id = dir.split("__")[0]!.slice(2);
  for (const [date, messages] of Object.entries(days)) store.files.set(`999/conversations/${dir}/${date.slice(0, 4)}/${date}.json`, JSON.stringify({ schema: "khochat/day@1", accountId: "999", conversation: { id, type, name }, date, timezone: "Asia/Ho_Chi_Minh", closed: true, updatedAt: at, stats: { messages: messages.length, images: 0, files: 0 }, participants: { 999: { name: "Hoà", self: true }, 1: { name: "Trần Thị Bích" }, 2: { name: "Đỗ Văn C" } }, messages } satisfies DayFile));
  const list = Object.keys(days).sort();
  store.files.set(`999/conversations/${dir}/info.json`, JSON.stringify({ schema: "khochat/conversation@1", id, type, name, nameHistory: [], dir, coverage: [{ from: list[0]!, to: list.at(-1)! }], oldest: null, newest: { id: "1", time: `${list.at(-1)}T10:00:00+07:00` }, days: Object.fromEntries(list.map((d) => [d, { messages: days[d]!.length, images: 0, files: 0, at }])), totals: { messages: 1, images: 0, files: 0, days: list.length } } satisfies ConversationInfo));
}
const open = (before?: Awaited<ReturnType<typeof openArchive>>) => openArchive(store, "999", cache, () => {}, before);
const image = { kind: "image", status: "saved", path: "media/images/a.jpg" } as const;

beforeEach(() => {
  store = new Memory(); cache = cacheOf();
  store.files.set("999/backup.json", JSON.stringify({ schema: "khochat/archive@1", accountId: "999", timezone: "Asia/Ho_Chi_Minh", createdAt: "2026-12-01" }));
  store.files.set("_logs/x.jsonl", "{}");
  put("g_1__gia-dinh", "Gia đình", {
    "2026-12-01": [msg("1", "2026-12-01", "1", { text: "Hoá đơn tiền điện tháng này" }), msg("2", "2026-12-01", "1", { type: "image", media: [image], context: { source: "same-sender-before", messageIds: ["1"], text: "Hoá đơn tiền điện tháng này" } })],
    "2026-12-05": [msg("3", "2026-12-05", "999", { text: "Con đường này đẹp quá" }), msg("4", "2026-12-05", "2", { type: "file", media: [{ kind: "file", status: "saved", path: "media/files/b.pdf", name: "Báo giá.pdf", size: 9 }] })],
  });
  put("u_2__do-van-c", "Đỗ Văn C", { "2026-12-10": [msg("5", "2026-12-10", "2", { type: "link", text: "xem thử", link: { url: "https://vi.du/tin", title: "Tin điện lực" } }), msg("6", "2026-12-10", "2", { type: "image", text: "ảnh hoá đơn", media: [{ ...image, path: "media/images/c.jpg" }] })] });
});
const ids = (a: Awaited<ReturnType<typeof open>>, want: Want, q: string, only?: string) => search(a, want, parseQuery(q), only).map((h) => h.row.id);

describe("Thư viện", () => {
  it("tìm không dấu, mới nhất trước", async () => {
    const a = await open();
    expect(await accountsIn(store)).toEqual(["999"]);
    expect(ids(a, "messages", "hoa don")).toEqual(["6", "1"]);
    expect(ids(a, "messages", "duong")).toEqual(["3"]);
    expect(ids(a, "messages", "điện")).toEqual(["5", "1"]);
    expect(ids(a, "messages", '"don hoa"')).toEqual([]);
  });
  it("lọc theo người gửi, cuộc trò chuyện, loại và ngày", async () => {
    const a = await open();
    expect(ids(a, "messages", "from:bich")).toEqual(["2", "1"]);
    expect(ids(a, "messages", "người:tôi")).toEqual(["3"]);
    expect(ids(a, "messages", 'in:"gia dinh" has:file')).toEqual(["4"]);
    expect(ids(a, "messages", "có:link")).toEqual(["5"]);
    expect(ids(a, "messages", "từ:2026-12-05 trước:2026-12-10")).toEqual(["4", "3"]);
    expect(ids(a, "messages", "hoa don", "g_1")).toEqual(["1"]);
    expect(senderOf(search(a, "messages", parseQuery("duong"))[0]!)).toBe("Tôi");
  });
  it("ảnh: khớp chú thích thật xếp trước chữ xung quanh; tệp và link là hai danh sách riêng", async () => {
    const a = await open();
    expect(search(a, "images", parseQuery("hoá đơn")).map((h) => [h.item!.path, h.rank])).toEqual([["media/images/c.jpg", 0], ["media/images/a.jpg", 1]]);
    expect(ids(a, "images", "bich")).toEqual(["2"]);
    expect(ids(a, "files", "")).toEqual(["4"]);
    expect(ids(a, "files", "pdf")).toEqual(["4"]);
    expect(ids(a, "links", "")).toEqual(["5"]);
    expect(ids(a, "links", "dien luc")).toEqual(["5"]);
    expect(ids(a, "links", "khong co")).toEqual([]);
  });
  it("mở lại chỉ đọc ngày có đổi", async () => {
    const a = await open();
    store.reads = [];
    await open(); expect(store.reads.filter((r) => /\d\.json$/.test(r))).toEqual([]);
    const now = "2026-12-23T09:00:00+07:00";
    put("u_2__do-van-c", "Đỗ Văn C", { "2026-12-10": [msg("5", "2026-12-10", "2", { text: "đã sửa", recalled: true }), msg("6", "2026-12-10", "2", { text: "hai" })] }, now);
    store.reads = [];
    const b = await open(a);
    expect(store.reads.filter((r) => /\d\.json$/.test(r))).toEqual(["999/conversations/u_2__do-van-c/2026/2026-12-10.json"]);
    expect(ids(b, "messages", "da sua")).toEqual(["5"]);
    expect(b.byKey.get("g_1")!.days).toBe(a.byKey.get("g_1")!.days);
  });
  it("phân biệt không ai nhắn với chưa backup, và báo file hỏng", async () => {
    store.files.set("999/conversations/g_1__gia-dinh/2026/2026-12-05.json", "{hỏng");
    const a = await open(), c = a.byKey.get("g_1")!;
    expect(["2026-12-01", "2026-12-03", "2026-11-30"].map((d) => dayState(c, d))).toEqual(["messages", "quiet", "missing"]);
    expect(a.broken).toEqual(["g_1__gia-dinh/2026-12-05.json"]);
    expect(ids(a, "messages", "hoa don").length).toBe(2);
    put("g_1__gia-dinh", "Gia đình", { "2026-12-05": [msg("3", "2026-12-05", "999", { text: "đã sửa file" })] });
    expect(ids(await open(), "messages", "da sua")).toEqual(["3"]);
  });
  it("300.000 tin: tìm dưới nửa giây", async () => {
    const words = "hôm nay mình đi chợ mua rau cá thịt hoá đơn tiền điện nước tháng này nhé cả nhà ơi đường xa quá".split(" ");
    const big: Record<string, Message[]> = {};
    for (let d = 0; d < 300; d++) { const day = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10); big[day] = Array.from({ length: 1000 }, (_, i) => msg(String(d * 1000 + i), day, String(1 + (i % 2)), { text: Array.from({ length: 12 }, (_, k) => words[(i * 7 + k * 5 + d) % words.length]).join(" ") })); }
    put("g_7__lon", "Nhóm lớn", big);
    const a = await open(), t = performance.now(), n = search(a, "messages", parseQuery("hoa don duong")).length, ms = performance.now() - t;
    console.log(`tìm trên 300.000 tin: ${Math.round(ms)} ms, ${n} kết quả`);
    expect(n).toBeGreaterThan(0);
    expect(ms).toBeLessThan(500);
  }, 30_000);
});

describe("Lượt thích và cách xếp trong kho", () => {
  it("mục lục có số lượt thích; folders.json hỏng thì vẫn mở được", async () => {
    put("g_1__gia-dinh", "Gia đình", { "2026-12-01": [msg("1", "2026-12-01", "1", { text: "a", reactions: [{ icon: "/-heart", by: { 1: 3, 2: 1 } }, { icon: ":>", by: { 2: 1 } }] })] });
    expect((await open()).byKey.get("g_1")!.days.get("2026-12-01")![0]).toMatchObject({ r: 5, e: "❤️😆" });
    expect((await open()).folders).toBeNull();
    store.files.set("999/folders.json", "{hỏng");
    expect((await open()).folders).toBeNull();
    store.files.set("999/folders.json", JSON.stringify({ other: ["g_1"] }));
    expect((await open()).folders?.other).toEqual(["g_1"]);
    expect((await open()).avatars).toBeNull();
    store.files.set("999/avatars.json", JSON.stringify({ people: { 1: { path: "media/avatars/u_1__a.jpg", src: "/a" } }, groups: {} }));
    expect((await open()).avatars?.people["1"]?.path).toBe("media/avatars/u_1__a.jpg");
    store.files.set("999/avatars.json", "{hỏng");
    expect((await open()).avatars).toBeNull();
  });
});

describe("Đọc lại đúng cuộc vừa đổi (Live mode)", () => {
  const dir = "g_1__gia-dinh", texts = (a: Awaited<ReturnType<typeof open>>) => search(a, "messages", has({})).map((h) => [h.conv.name, h.row.s]);

  it("chỉ đọc info.json và ngày vừa ghi; bản cũ và cuộc khác giữ nguyên", async () => {
    const a = await open(), old = a.byKey.get("g_1")!, rest = a.convs.filter((c) => c !== old), rows = old.days.get("2026-12-01"), people = old.people.length;
    put(dir, "Gia đình mới", { "2026-12-01": [msg("1", "2026-12-01", "1", { text: "Hoá đơn tiền điện tháng này" })], "2026-12-05": [msg("3", "2026-12-05", "999", { text: "Con đường này đẹp quá" })] });
    // Chỉ ngày 23 là mới; hai ngày cũ giữ nguyên dấu
    const info = JSON.parse(store.files.get(`999/conversations/${dir}/info.json`)!) as ConversationInfo;
    put(dir, "Gia đình mới", { "2026-12-23": [msg("9", "2026-12-23", "3", { text: "Tin vừa tới" })] }, "2026-12-23T10:00:00+07:00");
    const next = JSON.parse(store.files.get(`999/conversations/${dir}/info.json`)!) as ConversationInfo;
    store.files.set(`999/conversations/${dir}/info.json`, JSON.stringify({ ...next, days: { ...info.days, ...next.days } }));
    store.reads = [];
    const b = await refreshArchive(a, [dir], false), conv = b.byKey.get("g_1")!;
    expect(store.reads.sort()).toEqual([`999/conversations/${dir}/2026/2026-12-23.json`, `999/conversations/${dir}/info.json`]);
    expect(conv.name).toBe("Gia đình mới");
    expect([...conv.days.keys()]).toEqual(["2026-12-01", "2026-12-05", "2026-12-23"]);
    expect(conv.days.get("2026-12-01")).toBe(rows);
    expect(b.convs[0]).toBe(conv);
    expect(rest.every((c) => b.convs.includes(c))).toBe(true);
    expect(texts(b)[0]).toEqual(["Gia đình mới", "Tin vừa tới"]);
    // Bản cũ không bị sửa, vì giao diện có thể đang vẽ dở với nó
    expect([old.days.has("2026-12-23"), old.people.length, a.byKey.get("g_1") === old]).toEqual([false, people, true]);
  });

  it("cuộc mới được thêm vào; không có gì đổi thì trả về chính bản cũ", async () => {
    const a = await open();
    put("u_77__ban-moi", "Bạn mới", { "2026-12-24": [msg("20", "2026-12-24", "2", { text: "Chào" })] });
    const b = await refreshArchive(a, ["u_77__ban-moi"], true);
    expect([b.convs.length - a.convs.length, b.convs[0]!.name]).toEqual([1, "Bạn mới"]);
    expect(await refreshArchive(b, [], true)).toBe(b);
    expect(await refreshArchive(b, ["g_404__khong-co"], false)).toBe(b);
  });

  it("một ngày chưa đọc được thì giữ bản cũ, và lần sau vẫn biết là còn phải đọc", async () => {
    const a = await open(), day = `999/conversations/${dir}/2026/2026-12-05.json`, good = store.files.get(day)!;
    const info = JSON.parse(store.files.get(`999/conversations/${dir}/info.json`)!) as ConversationInfo;
    info.days["2026-12-05"]!.at = "2026-12-24T09:00:00+07:00";
    store.files.set(`999/conversations/${dir}/info.json`, JSON.stringify(info)); store.files.set(day, "{hỏng");
    const b = await refreshArchive(a, [dir], false);
    expect(b.byKey.get("g_1")!.days.get("2026-12-05")).toBe(a.byKey.get("g_1")!.days.get("2026-12-05"));
    store.files.set(day, good); store.reads = [];
    await refreshArchive(b, [dir], false);
    expect(store.reads).toContain(day);
  });
});

describe("Nhãn dán trong Thư viện", () => {
  const days = { "2026-12-10": [msg("20", "2026-12-10", "1", { type: "sticker", text: "", sticker: { id: 501, catId: 10 } })], "2026-12-11": [msg("21", "2026-12-11", "1", { text: "không có nhãn" })] };
  const names = (text: string) => store.files.set("999/stickers.json", JSON.stringify({ schema: "khochat/stickers@1", updatedAt: "", stickers: { "10_501": { text, pack: "Mèo", path: "media/stickers/a.png" } } }));
  const ids = (a: Awaited<ReturnType<typeof open>>, q: string) => search(a, "messages", parseQuery(q)).map((h) => h.row.id);

  it("tìm được theo chữ của nhãn hoặc tên bộ, kể cả tin lưu từ trước khi biết chữ đó", async () => {
    put("g_5__nhan", "Nhãn", days);
    const before = await open();
    expect(ids(before, "chào")).toEqual([]);
    names("Xin chào");
    const a = await refreshArchive(before, [], true);
    expect(a).not.toBe(before);
    expect(ids(a, "xin chao")).toEqual(["20"]);
    expect(await refreshArchive(a, [], true)).toBe(a);
    names("");
    expect(ids(await open(), "mèo")).toEqual(["20"]);
  });

  it("mục lục của bản cũ: chỉ đọc lại những ngày có nhãn dán", async () => {
    put("g_5__nhan", "Nhãn", days);
    await open();
    // Bản cũ cất cả cuộc ở một chỗ, không chia theo năm và không có tờ bìa
    for (const [key, v] of [...cache.m]) {
      cache.m.delete(key);
      if (!/#\d{4}$/.test(key)) continue;
      for (const d of Object.values(v.days)) for (const r of d.rows) delete r.n;
      cache.m.set(key.split("#")[0]!, { ...v, v: 1 } as unknown as Saved);
    }
    const old = [...cache.m.keys()];
    store.reads = [];
    const a = await open();
    expect(store.reads.filter((p) => /\d{4}-\d\d-\d\d\.json$/.test(p))).toEqual(["999/conversations/g_5__nhan/2026/2026-12-10.json"]);
    expect(a.byKey.get("g_5")!.days.get("2026-12-10")![0]!.n).toBe("10_501");
    expect(a.byKey.get("g_5")!.days.get("2026-12-11")).toHaveLength(1);
    expect(old.filter((k) => cache.m.has(k))).toEqual([]); // đã chia theo năm, bản cũ bỏ đi
    store.reads = []; await open(); expect(store.reads.filter((p) => /\d{4}-\d\d-\d\d\.json$/.test(p))).toEqual([]);
  });
});
