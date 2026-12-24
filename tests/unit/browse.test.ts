import { describe, expect, it } from "vitest";
import { byLikes, combine, facetOf, facets, latest, ordered, overview, peopleIn, PRESETS, shelve, sorted, startUp } from "../../src/library/browse.ts";
import { linksOf, search, type Archive, type Conv, type Hit, type Row } from "../../src/library/library.ts";
import { parseQuery } from "../../src/library/query.ts";

const row = (id: string, f: number, s = "", x: Partial<Row> = {}): Row => ({ id, t: Number(id), f, k: "text", s, ...x });
const conv = (key: string, name: string, people: [string, string][], days: Record<string, Row[]>, messages = 1): Conv => ({ dir: key, key, name, type: key[0] === "g" ? "group" : "user", people, days: new Map(Object.entries(days)), info: { totals: { messages, images: 1, files: 2, days: 1 }, oldest: { id: "1", time: `${Object.keys(days)[0]}T01:00:00+07:00` }, newest: { id: "9", time: `${Object.keys(days).at(-1)}T01:00:00+07:00` } } as unknown as Conv["info"] });
const A = conv("g_1", "Gia đình", [["9", "Tôi"], ["1", "Bích"]], { "2026-12-01": [row("1", 1, "chào"), row("2", 1, "ơi")], "2026-12-03": [row("3", 0, "đây"), row("4", 1, "xem https://vi.du/a, và http://vi.du/b.")], "2026-12-04": [] }, 40);
const B = conv("g_2", "An toàn", [["1", "Trần Bích"], ["2", ""]], { "2026-12-02": [row("5", 0, "họp"), row("6", 1, "", { k: "video", m: [{ kind: "video", status: "saved", path: "media/videos/a.mp4" }, { kind: "image", status: "saved", path: "media/images/a.jpg" }] }), row("7", 0, "thêm người", { k: "system" })] }, 90);
const kho = { convs: [A, B], timezone: "Asia/Ho_Chi_Minh" } as unknown as Archive;
const ids = (h: Hit[]) => h.map((x) => x.row.id);

describe("Lọc bằng nút", () => {
  it("ghép với câu gõ, khoảng ngày lấy phần chung", () => {
    expect(combine(parseQuery("từ:01/12/2026 trước:20/12/2026 hoá đơn"), { since: "2026-12-05", until: "2026-12-31", who: "1" })).toEqual({ words: ["hoa", "don"], from: [], in: [], has: [], since: "2026-12-05", until: "2026-12-19", uid: "1" });
    expect(combine(parseQuery("a"), {})).toEqual(parseQuery("a"));
  });
  it("chọn đúng một người theo mã, dù trùng tên hay đổi tên giữa các nhóm", () => {
    expect(ids(search(kho, "messages", combine(parseQuery(""), { who: "1" })))).toEqual(["7", "5", "4", "2", "1"]);
    expect(ids(search(kho, "messages", combine(parseQuery(""), { who: "2" })))).toEqual(["6"]);
    expect(search(kho, "messages", combine(parseQuery(""), { who: "không có" }))).toEqual([]);
  });
  it("khoảng thời gian có sẵn", () => {
    const of = (name: string, day: string) => PRESETS.find(([n]) => n === name)![1](day);
    expect(of("7 ngày qua", "2026-12-23")).toEqual({ since: "2026-12-17", until: "2026-12-23" });
    expect(of("Tháng trước", "2027-01-15")).toEqual({ since: "2026-12-01", until: "2026-12-31" });
    expect(of("Tháng trước", "2028-03-31")).toEqual({ since: "2028-02-01", until: "2028-02-29" });
  });
});

describe("Duyệt kho", () => {
  it("video nằm chung với ảnh, không lẫn vào tệp", () => {
    expect(search(kho, "images", parseQuery("")).map((h) => h.item!.kind)).toEqual(["video", "image"]);
    expect(search(kho, "files", parseQuery(""))).toEqual([]);
  });
  it("link: lấy cả đường dẫn gõ trong câu, bỏ dấu câu ở cuối, không lặp", () => {
    expect(search(kho, "links", parseQuery("")).map((h) => h.link!.url)).toEqual(["https://vi.du/a", "http://vi.du/b"]);
    expect(linksOf({ s: "Báo · https://vi.du/a", l: { url: "https://vi.du/a", title: "Báo" } })).toEqual([{ url: "https://vi.du/a", title: "Báo" }]);
    expect(linksOf({ s: "không có gì" })).toEqual([]);
  });
  it("tin mới nhất bỏ qua ngày trống; người nhắn nhiều đứng trước, không tính thông báo", () => {
    expect(latest(A)?.id).toBe("4");
    expect(latest({ days: new Map() })).toBeNull();
    expect(peopleIn([A, B])).toEqual([{ uid: "1", name: "Bích", count: 4 }, { uid: "9", name: "Tôi", count: 1 }, { uid: "2", name: "2", count: 1 }]);
  });
  it("nhóm theo đuôi tệp và tên miền", () => {
    const f = (name: string) => ({ item: { kind: "file", status: "saved", name } }) as Hit, l = (url: string) => ({ link: { url } }) as Hit;
    expect([f("Báo giá.PDF"), f("khong-duoi"), l("https://www.vi.du/x"), l("hỏng")].map(facetOf)).toEqual(["pdf", "", "vi.du", ""]);
    expect(facets([f("a.pdf"), f("b.pdf"), f("c.docx")])).toEqual([["pdf", 2], ["docx", 1]]);
    expect(facets([f("a.pdf"), f("b.pdf")])).toEqual([]); // chỉ một loại thì khỏi lọc
  });
  it("sắp xếp và tổng quan", () => {
    expect(sorted([A, B], "most").map((c) => c.key)).toEqual(["g_2", "g_1"]);
    expect(sorted([A, B], "name").map((c) => c.key)).toEqual(["g_2", "g_1"]);
    expect(sorted([A, B], "recent").map((c) => c.key)).toEqual(["g_1", "g_2"]);
    expect(overview(kho)).toEqual({ conversations: 2, messages: 130, images: 2, files: 4, from: "2026-12-01", to: "2026-12-04" });
  });
});

describe("Lượt thích và cách xếp như Zalo", () => {
  it("lọc tin được thích, nhiều lượt thích nhất trước", () => {
    const c = conv("g_3", "C", [["1", "B"]], { "2026-12-01": [row("1", 0, "a", { r: 2, e: "👍" }), row("2", 0, "b"), row("3", 0, "c", { r: 5, e: "❤️" }), row("4", 0, "d", { r: 2, e: "👍" })] });
    const q = combine(parseQuery(""), { liked: true });
    expect(q.has).toEqual(["like"]);
    expect(combine(parseQuery("có:thích"), { liked: true })).toEqual(parseQuery("có:thích"));
    expect(ids(byLikes(search({ convs: [c] } as unknown as Archive, "messages", q)))).toEqual(["3", "4", "1"]);
  });
  it("mục Khác, ghim, nhãn chỉ tính cuộc có trong kho; màu lạ thì bỏ", () => {
    const s = shelve({ schema: "khochat/folders@1", updatedAt: "", other: ["g_2", "u_9"], pinned: ["g_2"], labels: [{ id: "1", name: "Việc", color: "#fa0", conversations: ["g_1", "u_9"] }, { id: "2", name: "Lạ", color: "red;x", conversations: ["g_1"] }, { id: "3", name: "Trống", color: "", conversations: ["u_9"] }] }, [A, B]);
    expect([[...s.other], [...s.pinned]]).toEqual([["g_2"], ["g_2"]]);
    expect(s.labelsOf("g_1").map((l) => [l.name, l.color])).toEqual([["Việc", "#fa0"], ["Lạ", ""]]);
    expect(sorted([A, B], "recent", s.pinned).map((c) => c.key)).toEqual(["g_2", "g_1"]);
    expect(sorted([A, B], "name", new Set(["g_1"])).map((c) => c.key)).toEqual(["g_2", "g_1"]);
    expect(shelve(null, [A])).toMatchObject({ labels: [] });
  });
});

describe("Xếp danh sách ảnh", () => {
  const people: [string, string][] = [["1", "Bình"], ["2", "Ánh"], ["3", "đức"]];
  const pic = (id: string, f: number, path: string, size?: number, r?: number): Hit => ({ conv: { people } as Conv, day: "", rank: 0, row: row(id, f, "", { r }), item: { kind: path.endsWith("mp4") ? "video" : "image", status: "saved", path, size } });
  const hits = [pic("5", 0, "a.jpg", 300), pic("4", 1, "b.png", undefined, 2), pic("3", 2, "c.mp4", 9000), pic("2", 1, "d.jpg", 300, 7), pic("1", 0, "e.jpg", 10)];
  it("theo ngày, dung lượng, người gửi, loại tệp, lượt thích; bằng nhau thì mới hơn trước", () => {
    const by = (b: Parameters<typeof ordered>[1]["by"], up = startUp(b)) => ids(ordered(hits, { by: b, up })).join("");
    expect([by("date"), by("date", true)]).toEqual(["54321", "12345"]);
    expect([by("size"), by("size", true)]).toEqual(["35214", "15234"]); // không biết dung lượng thì luôn đứng cuối
    expect([by("sender"), by("sender", true) === by("sender"), by("sender", false)]).toEqual(["42513", true, "35142"]);
    expect([by("type"), by("likes")]).toEqual(["52134", "24531"]);
    expect(ids(hits).join("")).toBe("54321");
  });
});
