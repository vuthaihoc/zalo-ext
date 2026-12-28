import { describe, expect, it } from "vitest";
import { addCoverage, addDays, dayOf, fileStamp, isoLocal, startOfDay } from "../../src/core/day.ts";
import { findContext, withContext } from "../../src/core/context.ts";
import { whyGone } from "../../src/core/gone.ts";
import { escapeText, toMarkdown } from "../../src/core/markdown.ts";
import { merge } from "../../src/core/merge.ts";
import { cleanFileName, convDir, mediaPath, slug } from "../../src/core/naming.ts";
import { normalize } from "../../src/core/normalize.ts";
import { changeRules, EVERYTHING, resolveRule, savesNothing } from "../../src/core/rules.ts";
import type { DayFile, Message, ZaloMessage } from "../../src/core/types.ts";

const VN = "Asia/Ho_Chi_Minh";
const T = Date.parse("2026-12-22T14:30:05+07:00");
const raw = (x: Partial<ZaloMessage>): ZaloMessage => ({ id: "7000000000001", cliMsgId: "1", from: "1112223334445556667", fromName: "Trần Thị B", ts: T, type: "MSG_TEXT", ttl: 0, e2ee: false, message: "xin chào", ...x });
const msg = (x: Partial<ZaloMessage>) => { const m = normalize(raw(x), "999", VN); if (typeof m === "string") throw new Error(m); return m; };

describe("ngày", () => {
  it("chia ngày theo múi giờ của kho, kể cả sát nửa đêm", () => {
    const start = startOfDay("2026-12-22", VN);
    expect(new Date(start).toISOString()).toBe("2026-12-21T17:00:00.000Z");
    expect(dayOf(start, VN)).toBe("2026-12-22");
    expect(dayOf(start - 1, VN)).toBe("2026-12-21");
    expect(dayOf(start, "America/New_York")).toBe("2026-12-21");
  });
  it("đúng ở nơi có đổi giờ mùa hè", () => {
    for (const d of ["2026-03-08", "2026-03-09", "2026-11-01", "2026-11-02"]) {
      const s = startOfDay(d, "America/New_York");
      expect(isoLocal(s, "America/New_York")).toMatch(new RegExp(`^${d}T00:00:00`));
    }
    expect(startOfDay("2026-03-09", "America/New_York") - startOfDay("2026-03-08", "America/New_York")).toBe(23 * 3600e3);
  });
  it("định dạng", () => {
    expect(isoLocal(T, VN)).toBe("2026-12-22T14:30:05+07:00");
    expect(isoLocal(T, "America/St_Johns")).toMatch(/-03:30$/);
    expect(fileStamp(T, VN)).toBe("20261222-143005");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("nối khoảng đã quét", () => {
    expect(addCoverage([{ from: "2026-12-20", to: "2026-12-21" }], "2026-12-22", "2026-12-22")).toEqual([{ from: "2026-12-20", to: "2026-12-22" }]);
    expect(addCoverage([{ from: "2026-12-01", to: "2026-12-02" }], "2026-12-22", "2026-12-22")).toHaveLength(2);
    expect(addCoverage([{ from: "2026-12-01", to: "2026-12-30" }], "2026-12-22", "2026-12-22")).toEqual([{ from: "2026-12-01", to: "2026-12-30" }]);
  });
});

describe("tên file", () => {
  it("bỏ dấu tiếng Việt, cắt theo từ", () => {
    expect(slug("Đường Nguyễn Huệ – Quận 1", 40, "x")).toBe("duong-nguyen-hue-quan-1");
    expect(slug("Hoá đơn tiền điện tháng này đây nhé", 22, "x")).toBe("hoa-don-tien-dien");
    expect(slug("🎉🎉", 10, "x")).toBe("x");
  });
  it("thư mục và ảnh", () => {
    expect(convDir("group", "9876543210987654321", "Nhóm gia đình")).toBe("g_9876543210987654321__nhom-gia-dinh");
    const p = { kind: "image" as const, stamp: "20261222-143005", conversation: "Nhóm gia đình", sender: "Trần Thị B", description: "", msgId: "7000000000001", index: 0, count: 1, ext: "jxl" };
    expect(mediaPath(p)).toBe("media/images/20261222-143005__nhom-gia-dinh__tran-thi-b__anh__7000000000001.jxl");
    expect(mediaPath({ ...p, count: 2, index: 1 })).toMatch(/-02\.jxl$/);
  });
  it("làm sạch tên gốc, không vượt 255 byte", () => {
    expect(cleanFileName('Báo cáo: quý 4/2026?.PDF')).toEqual({ base: "Báo cáo_ quý 4_2026_", ext: "pdf" });
    expect(cleanFileName("a.lnk").ext).toBe("lnk_");
    expect(cleanFileName("../../etc/passwd")).toEqual({ base: ".._.._etc_passwd", ext: "bin" });
    expect(cleanFileName("👨‍👩‍👧.zip").base).toBe("file");
    const long = mediaPath({ kind: "file", stamp: "20261222-143005", conversation: "ă".repeat(99), sender: "ế".repeat(99), description: "", originalName: `${"ế".repeat(300)}.xlsx`, msgId: "7000000000001", index: 0, count: 1, ext: "bin" });
    expect(new TextEncoder().encode(long.split("/").at(-1)).length).toBeLessThan(230);
  });
});

describe("chuẩn hoá tin", () => {
  it("giữ id 19 chữ số và đổi 0 thành chính mình", () => {
    const m = msg({ from: "0", mentions: [{ uid: "1234567890123456789", pos: 0, len: 4 }] });
    expect(m.from).toBe("999");
    expect(m.mentions).toEqual([{ uid: "1234567890123456789", pos: 0, len: 4 }]);
  });
  it("chữ nằm ở chuỗi hoặc ở title", () => {
    expect(msg({ message: "a" }).text).toBe("a");
    expect(msg({ message: { title: "đậm", action: "rtf", params: "{}" } }).text).toBe("đậm");
  });
  it("ảnh: xếp cỡ tốt nhất trước, bỏ đường dẫn trùng", () => {
    const m = msg({ type: "MSG_PHOTO", message: { oriUrl: "https://a/1", hdUrl: "https://a/1", normalUrl: "https://a/2", thumbUrl: "", title: "chú thích", params: '{"width":"1080","height":1920}' } });
    expect(m.type).toBe("image");
    expect(m.media).toEqual([{ kind: "image", status: "pending", width: 1080, height: 1920, urls: [{ quality: "original", url: "https://a/1" }, { quality: "normal", url: "https://a/2" }] }]);
  });
  it("file, liên kết, cuộc gọi, trích dẫn", () => {
    expect(msg({ type: "MSG_FILE", message: { title: "a.pdf", href: "https://f/1", params: '{"fileSize":"2048"}' } }).media?.[0]).toMatchObject({ kind: "file", name: "a.pdf", size: 2048 });
    expect(msg({ type: "MSG_CONTACT", message: { action: "recommened.link", href: "https://x.vn/", title: "xem https://x.vn/", description: "mô tả", params: '{"mediaTitle":"X"}' } })).toMatchObject({ type: "link", link: { url: "https://x.vn/", title: "X", description: "mô tả" } });
    expect(msg({ type: "MSG_CONTACT", message: { action: "recommened.misscall", href: "", title: "Cuộc gọi nhỡ" } }).type).toBe("call");
    expect(msg({ quote: { ownerId: "0", globalMsgId: 7000000000000, cliMsgType: 32, msg: "" } }).quote).toEqual({ id: "7000000000000", from: "999", text: "[Hình ảnh]" });
  });
  it("cuộc gọi có thời lượng, thẻ OA thành liên kết", () => {
    const call = (duration: number) => msg({ type: "MSG_CONTACT", message: { action: "recommened.calltime", title: "Cuộc gọi thoại đến", description: "x", params: JSON.stringify({ duration }) } }).text;
    expect([call(114), call(60), call(0)]).toEqual(["Cuộc gọi thoại đến, 1 phút 54 giây", "Cuộc gọi thoại đến, 1 phút", "Cuộc gọi thoại đến, x"]);
    const card = (post: object) => msg({ type: "MSG_ZINSTANT", message: { title: "", params: JSON.stringify({ item: { bundle_data: JSON.stringify({ post }) }, customMsg: { msg: { vi: "Bài mới" } } }) } });
    expect(card({ title: "Tin", url: "https://a.vn/", description: "mô tả" })).toMatchObject({ type: "link", link: { url: "https://a.vn/", title: "Tin", description: "mô tả" } });
    expect(card({})).toMatchObject({ type: "unknown", text: "Bài mới" });
  });
  it("loại lạ vẫn giữ nguyên gốc", () => {
    expect(msg({ type: "MSG_MOI_TINH", message: { a: 1 } })).toMatchObject({ type: "unknown", raw: { type: "MSG_MOI_TINH", message: { a: 1 } } });
  });
  it("bỏ qua tin mã hoá đầu cuối, tin tự xoá và dòng chỉ có trên máy", () => {
    expect(normalize(raw({ e2ee: true }), "9", VN)).toBe("e2ee");
    expect(normalize(raw({ ttl: 86400000 }), "9", VN)).toBe("self-destruct");
    expect(normalize(raw({ id: ".123" }), "9", VN)).toBe("local");
    expect(msg({ id: "tam.123", type: "MSG_INFO", message: "An đã thêm Bình vào nhóm" })).toMatchObject({ type: "system", text: "An đã thêm Bình vào nhóm" });
  });
});

describe("gộp", () => {
  const at = "2026-12-22T15:00:00+07:00";
  const a = msg({ id: "7000000000001", ts: T }), b = msg({ id: "7000000000002", ts: T + 1 }), c = msg({ id: "7000000000003", ts: T + 1 });
  it("gộp hai lần hay khác thứ tự đều cho cùng kết quả", () => {
    const once = merge([], [a, b, c], at);
    expect(merge(once, [c, a, b], at)).toEqual(once);
    expect(merge(merge([], [c], at), [b, a], at)).toEqual(once);
  });
  it("không bớt tin Zalo không còn", () => expect(merge([a, b], [c], at)).toHaveLength(3));
  it("tin thu hồi: giữ nội dung đã lưu, đánh dấu một lần", () => {
    const gone = msg({ id: a.id, type: "MSG_UNDO", message: "[Tin nhắn đã được thu hồi]" });
    const [m] = merge([a], [gone], at);
    expect(m).toMatchObject({ text: "xin chào", recalled: true, recalledAt: at });
    expect(merge([m!], [gone], "sau đó")[0]!.recalledAt).toBe(at);
  });
  it("tin bị xoá: nhớ ai xoá, khác với người gửi tự thu hồi", () => {
    const by = (uid: string) => msg({ id: a.id, type: "MSG_DEL_EVERYONE", message: "[Tin nhắn đã bị xóa]", deletedBy: { uid, name: "Lê C" } }), undo = msg({ id: a.id, type: "MSG_UNDO", message: "" });
    expect([by("55").deletedBy, by("0").deletedBy, by("").deletedBy, undo.deletedBy]).toEqual(["55", "999", "", undefined]);
    const [m] = merge([a], [by("55")], at); expect(m).toMatchObject({ text: "xin chào", recalled: true, recalledAt: at, deletedBy: "55" });
    // Bản cũ chỉ ghi là thu hồi: đọc lại thì biết ai xoá, giữ nguyên giờ thấy lần đầu; rồi không biết nữa thì vẫn nhớ
    const old = merge([a], [undo], at); expect("deletedBy" in old[0]!).toBe(false);
    const now = merge(old, [by("55")], "sau đó"); expect(now[0]).toMatchObject({ recalledAt: at, deletedBy: "55" }); expect(merge(now, [by("")], "sau nữa")).toEqual(now); expect(merge(now, [undo], "sau nữa")).toEqual(now);
  });
  it("tin được trả lời bị thu hồi hay bị xoá thì phần trích đã lưu còn nguyên chữ", () => {
    const reply = (text: string, id = "5") => msg({ id: "7000000000009", quote: { globalMsgId: id, ownerId: "55", msg: text } });
    for (const gone of ["[Tin nhắn đã được thu hồi]", "[Tin nhắn đã bị xóa]"]) expect(merge([reply("mai họp nhé")], [reply(gone)], at)[0]!.quote!.text).toBe("mai họp nhé");
    expect(merge([reply("mai họp nhé")], [reply("mốt họp nhé")], at)[0]!.quote!.text).toBe("mốt họp nhé"); expect(merge([], [reply("[Tin nhắn đã bị xóa]")], at)[0]!.quote!.text).toBe("[Tin nhắn đã bị xóa]");
  });
  it("nói rõ vì sao tin mất trên Zalo", () => {
    const day = (type: "group" | "user") => ({ conversation: { id: "1", type, name: "N" }, participants: { "999": { name: "Tôi đây", self: true as const }, "55": { name: "Lê C" }, [a.from]: { name: "Trần Thị B" } } });
    const why = (deletedBy?: string, type: "group" | "user" = "group") => whyGone({ ...a, recalled: true, ...(deletedBy !== undefined && { deletedBy }) }, day(type));
    expect([why(), why(""), why("999"), why(a.from), why("55"), why("66"), why("55", "user"), why("66", "user")]).toEqual(["đã thu hồi", "đã bị xoá", "bạn đã xoá", "người gửi đã xoá", "quản trị viên Lê C đã xoá", "một quản trị viên đã xoá", "Lê C đã xoá", "người khác đã xoá"]);
  });
  it("ảnh đã lưu thì không quay về chưa lưu", () => {
    const img = msg({ type: "MSG_PHOTO", message: { oriUrl: "https://a/1" } });
    const saved: Message = { ...img, media: [{ kind: "image", status: "saved", path: "media/images/x.jpg" }] };
    expect(merge([saved], [img], at)[0]!.media).toEqual(saved.media);
  });
});

describe("ngữ cảnh của ảnh", () => {
  const img = msg({ id: "50", type: "MSG_PHOTO", message: { oriUrl: "https://a/1" }, ts: T });
  const say = (id: string, dt: number, from: string, text: string, quote?: object) => msg({ id, ts: T + dt * 1000, from, message: text, quote });
  const B = img.from;
  const pick = (...others: Message[]) => { const list = merge([], [img, ...others], ""); return findContext(list, list.indexOf(img)); };
  it("ưu tiên tin trả lời, rồi cùng người trước, sau, rồi người khác", () => {
    const reply = say("60", 600, "2", "đúng hoá đơn này", { globalMsgId: "50", ownerId: B });
    const before = say("40", -55, B, "Hoá đơn tiền điện"), after = say("51", 20, B, "đây"), other = say("41", -100, "2", "gửi hoá đơn đi");
    expect(pick(reply, before, after, other)).toMatchObject({ source: "reply", text: "đúng hoá đơn này" });
    expect(pick(before, after, other)).toMatchObject({ source: "same-sender-before", messageIds: ["40"] });
    expect(pick(after, other)).toMatchObject({ source: "same-sender-after" });
    expect(pick(other)).toMatchObject({ source: "others-before" });
    expect(pick(say("30", -600, B, "quá xa"))).toBeUndefined();
  });
  it("cắt 300 ký tự và bỏ ngữ cảnh cũ khi không còn đúng", () => {
    expect([...pick(say("40", -5, B, "ộ".repeat(400)))!.text]).toHaveLength(300);
    expect(withContext([{ ...img, context: { source: "reply", messageIds: [], text: "cũ" } }])[0]!.context).toBeUndefined();
  });
});

describe("Markdown", () => {
  it("thoát ký tự đặc biệt, giữ liên kết", () => {
    expect(escapeText("# *a* https://x.vn/a_b_c\n1. b")).toBe("\\# \\*a\\* <https://x.vn/a_b_c>  \n1\\. b");
  });
  it("dựng file ngày", () => {
    const img: Message = { ...msg({ id: "2", type: "MSG_PHOTO", message: { oriUrl: "https://a/1" } }), media: [{ kind: "image", status: "saved", path: "media/images/a b.jpg" }] };
    const day: DayFile = { schema: "khochat/day@1", accountId: "999", conversation: { id: "1", type: "group", name: "Nhóm gia đình" }, date: "2026-12-22", timezone: VN, closed: false, updatedAt: "2026-12-22T15:02:00+07:00", stats: { messages: 2, images: 1, files: 0 }, participants: { "1112223334445556667": { name: "Trần Thị B" } }, messages: [msg({ quote: { globalMsgId: "9", ownerId: "7", fromD: "An", msg: "hỏi\nnhé" } }), img] };
    expect(toMarkdown(day)).toBe(`# Nhóm gia đình, 22/12/2026\n\n> Nhóm · id 1 · 2 tin · 1 ảnh · cập nhật 15:02\n\n**14:30 · Trần Thị B**\n> Trả lời An: hỏi nhé\n\nxin chào\n\n**14:30 · Trần Thị B**\n![Ảnh](../../../media/images/a%20b.jpg)\n`);
  });
});

describe("luật từng cuộc", () => {
  it("chỉ nhớ chỗ khác mặc định", () => {
    let r = changeRules({}, EVERYTHING, ["a", "b"], { video: false });
    expect(r).toEqual({ a: { video: false }, b: { video: false } });
    r = changeRules(r, EVERYTHING, ["a"], { video: true });
    expect(r).toEqual({ b: { video: false } });
    const off = { ...EVERYTHING, on: false };
    expect(resolveRule(off, changeRules({}, off, ["a"], { on: true }).a)).toEqual(EVERYTHING);
  });
  it("tắt hết các loại cũng là không lưu", () => {
    expect(savesNothing({ on: true, messages: false, image: false, video: false, voice: false, file: false })).toBe(true);
    expect(savesNothing({ ...EVERYTHING, messages: false })).toBe(false);
  });
});
