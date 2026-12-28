/** Gộp file của kho chính vào bản sao: thứ gì từng sang bản sao thì ở lại đó */
import { describe, expect, it } from "vitest";
import type { ConversationInfo, DayFile, Media, Message } from "../../src/core/types.ts";
import { unite } from "../../src/engine/union.ts";

const DAY = "999/conversations/g_1__nhom/2026/2026-12-22.json", INFO = "999/conversations/g_1__nhom/info.json";
const msg = (n: number, x: Partial<Message> = {}): Message => ({ id: String(n), cliMsgId: `c${n}`, ts: n, time: `2026-12-22T10:00:0${n}+07:00`, from: "7", type: "text", text: `tin ${n}`, ...x });
const pic = (status: Media["status"], path?: string): Media => ({ kind: "image", status, ...(path && { path }) });
const day = (messages: Message[], x: Partial<DayFile> = {}) => ({ participants: { "7": { name: "Bình" } }, updatedAt: "mới", messages, ...x }) as DayFile;
const both = (main: Message[], copy: Message[]) => (unite(DAY, day(main), day(copy)) as DayFile | null)?.messages ?? null;

describe("Gộp tin trong ngày", () => {
  it("bản sao không có gì hơn thì không gộp, kể cả khi kho chính đã sửa tin", () => {
    expect(both([msg(1), msg(2)], [msg(1)])).toBeNull();
    expect(both([msg(1, { recalled: true, recalledAt: "x" })], [msg(1)])).toBeNull(); // thu hồi mà kho chính vẫn giữ nội dung
    expect(both([msg(1)], [msg(1, { reactions: [{ icon: "/-heart", by: { "7": 1 } }] })])).toBeNull(); // đã bỏ thích
    expect(both([msg(1, { media: [pic("failed")] })], [msg(1, { media: [pic("pending")] })])).toBeNull();
  });
  it("tin chỉ có ở bản sao thì ở lại, đúng thứ tự, đủ tên người và số đếm", () => {
    const r = unite(DAY, day([msg(1), msg(4)]), day([msg(2, { from: "8", media: [pic("saved", "a.jpg")] }), msg(1)], { participants: { "7": { name: "Tên cũ" }, "8": { name: "Chi" } }, updatedAt: "cũ" })) as DayFile;
    expect(r.messages.map((m) => m.id)).toEqual(["1", "2", "4"]); expect(r.stats).toEqual({ messages: 3, images: 1, files: 0 });
    expect(r.participants).toEqual({ "7": { name: "Bình" }, "8": { name: "Chi" } }); expect(r.updatedAt).toBe("mới");
  });
  it("tin chưa có mã của Zalo thì so bằng mã tạm", () => {
    expect(both([msg(1, { id: "" })], [msg(1, { id: "" })])).toBeNull(); expect(both([msg(1, { id: "" })], [msg(2, { id: "" })])).toHaveLength(2);
  });
  it("máy mới đọc lại tin bị quản trị viên xoá: giữ nội dung ở bản sao và tên người xoá", () => {
    expect(both([msg(1, { text: "", recalled: true, recalledAt: "nay", deletedBy: "55" })], [msg(1)])).toEqual([msg(1, { recalled: true, recalledAt: "nay", deletedBy: "55" })]);
    expect(both([msg(1, { text: "", recalled: true, recalledAt: "nay" })], [msg(1, { recalled: true, recalledAt: "xưa", deletedBy: "55" })])).toEqual([msg(1, { recalled: true, recalledAt: "xưa", deletedBy: "55" })]);
  });
  it("máy mới đọc lại tin đã thu hồi: nội dung ở bản sao không mất", () => {
    expect(both([msg(1, { text: "", recalled: true, recalledAt: "nay" })], [msg(1)])).toEqual([msg(1, { recalled: true, recalledAt: "nay" })]);
  });
  it("máy mới không tải được ảnh cũ nữa: vẫn trỏ tới ảnh bản sao đã lưu; ảnh kho chính có thì dùng của kho chính", () => {
    const r = both([msg(1, { text: "sửa", media: [pic("saved", "moi.jpg"), pic("expired")] })], [msg(1, { media: [pic("saved", "a.jpg"), pic("saved", "b.jpg")] })]);
    expect(r).toEqual([msg(1, { text: "sửa", media: [pic("saved", "moi.jpg"), pic("saved", "b.jpg")] })]);
  });
});

describe("Gộp danh sách ngày", () => {
  const info = (days: ConversationInfo["days"], x: Partial<ConversationInfo> = {}) => ({ name: "Nhóm A", coverage: [], oldest: null, newest: null, days, totals: { messages: 0, images: 0, files: 0, days: 0 }, ...x }) as unknown as ConversationInfo;
  const n = (messages: number, at?: string) => ({ messages, images: 1, files: 0, ...(at && { at }) });
  it("kho chính đủ hơn thì không gộp", () => { expect(unite(INFO, info({ a: n(3), b: n(1) }), info({ a: n(2) }))).toBeNull(); });
  it("ngày chỉ có ở bản sao thì ở lại, tổng và khoảng ngày tính lại", () => {
    const r = unite(INFO, info({ "2026-12-22": n(5, "mới"), "2026-12-23": n(1, "mới") }, { name: "Tên mới", coverage: [{ from: "2026-12-22", to: "2026-12-23" }], oldest: { id: "5", time: "2026-12-22" }, newest: { id: "9", time: "2026-12-23" } }),
      info({ "2026-12-21": n(4, "cũ"), "2026-12-22": n(9, "cũ") }, { coverage: [{ from: "2026-12-20", to: "2026-12-21" }], oldest: { id: "1", time: "2026-12-21" }, newest: { id: "7", time: "2026-12-22" } })) as ConversationInfo;
    expect(r.days).toEqual({ "2026-12-21": n(4, "cũ"), "2026-12-22": n(9, "mới"), "2026-12-23": n(1, "mới") }); expect(Object.keys(r.days)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23"]);
    expect(r).toMatchObject({ name: "Tên mới", totals: { messages: 14, images: 3, files: 0, days: 3 }, coverage: [{ from: "2026-12-20", to: "2026-12-23" }], oldest: { id: "1" }, newest: { id: "9" } });
  });
});
