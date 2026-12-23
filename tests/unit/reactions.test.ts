import { beforeEach, describe, expect, it } from "vitest";
import { toMarkdown } from "../../src/core/markdown.ts";
import { merge } from "../../src/core/merge.ts";
import { normalize } from "../../src/core/normalize.ts";
import { emojiOf, gather, summary } from "../../src/core/reactions.ts";
import type { DayFile, Folders, Message, ZaloFolders, ZaloReacted, ZaloReaction } from "../../src/core/types.ts";
import type { ZaloSource } from "../../src/engine/types.ts";
import { AppError } from "../../src/core/errors.ts";
import { say, ts, World } from "./kit.ts";

const r = (uid: string, icon = "/-heart", count = 1, name = uid === "0" ? "" : `N${uid}`): ZaloReaction => ({ uid, name, icon, count });
const TODAY = "2026-12-22";

describe("Gom lượt thích", () => {
  it("theo biểu tượng, nhiều nhất trước, thứ tự không đổi", () => {
    const a = gather([r("2", ":>"), r("1", "/-heart", 2), r("0")], (x) => (x === "0" ? "999" : x)), b = gather([r("0"), r("1", "/-heart", 2), r("2", ":>")], (x) => (x === "0" ? "999" : x));
    expect(a).toEqual([{ icon: "/-heart", by: { 1: 2, 999: 1 } }, { icon: ":>", by: { 2: 1 } }]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(summary(a)).toEqual({ people: 3, total: 4, icons: "❤️😆" });
    expect(gather([r("1", "", 1), r("1", ":>", 0)], String)).toEqual([]);
    expect([emojiOf("/-strong"), emojiOf(";xx"), emojiOf("🎁")]).toEqual(["👍", ";xx", "🎁"]);
  });
  it("gộp: không biết thì giữ, biết là đã bỏ hết thì bỏ, thu hồi thì giữ", () => {
    const m = (x: Partial<Parameters<typeof say>[2]> = {}) => normalize(say(1, ts(TODAY), x), "999", "Asia/Ho_Chi_Minh") as Message;
    const saved = merge([], [m({ reactions: [r("1")] })], "t");
    expect(saved[0]!.reactions).toEqual([{ icon: "/-heart", by: { 1: 1 } }]);
    expect(JSON.stringify(merge(saved, [m()], "t"))).toBe(JSON.stringify(saved));
    expect(merge(saved, [m({ reactions: [] })], "t")[0]).not.toHaveProperty("reactions");
    expect(merge([], [m({ reactions: [] })], "t")[0]).not.toHaveProperty("reactions");
    expect(merge(saved, [m({ type: "MSG_UNDO" })], "t")[0]).toMatchObject({ recalled: true, reactions: [{ icon: "/-heart" }] });
  });
  it("Markdown ghi tên, và rút gọn khi quá đông", () => {
    const by = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}`, i ? 1 : 3]));
    const day = { conversation: { id: "1", type: "group", name: "Nhóm" }, date: TODAY, stats: { messages: 1, images: 0, files: 0 }, updatedAt: `${TODAY}T10:00:00+07:00`, participants: { p0: { name: "An_1" } }, messages: [{ id: "1", time: `${TODAY}T10:00:00+07:00`, from: "p0", type: "text", text: "chào", reactions: [{ icon: "/-strong", by }] }] } as unknown as DayFile;
    expect(toMarkdown(day)).toContain("chào\n\n👍 An\\_1 ×3, p1, p2, p3, p4, p5, p6, p7, p8, p9 và 2 người khác\n");
  });
});

describe("Backup lượt thích", () => {
  let w: World, table: Record<string, (ZaloReacted & { at: number })[]>, order: ZaloFolders, asked: string[];
  const zalo = (): ZaloSource => ({ ...w.deps().zalo,
    messages: async (k, a, b) => (w.local[k] ?? []).filter((m) => m.ts >= a && m.ts < b).map((m) => ({ ...m, reactions: table[k]?.find((x) => x.id === m.id)?.reactions })),
    reacted: async () => Object.fromEntries(Object.entries(table).map(([k, l]) => [k, Math.max(...l.map((x) => x.at))])),
    reactions: async (k, after) => { asked.push(k); const l = (table[k] ?? []).filter((x) => x.at > after).sort((a, b) => a.at - b.at), part = l.slice(0, 2); return { list: part, upTo: part.at(-1)?.at ?? after, more: l.length > 2 }; },
    folders: async () => order });
  const run = (over = {}) => w.run("today", {}, { zalo: zalo(), ...over });
  const like = (id: number, sent: number, at: number, reactions = [r("5")]) => ({ id: String(7000000000000 + id), cliMsgId: String(sent), at, reactions });
  const day = (d: string) => w.store.json<DayFile>(`999/conversations/g_1__nhom/${d.slice(0, 4)}/${d}.json`);
  beforeEach(() => {
    w = new World(); w.now = ts(TODAY, "20:00"); table = {}; asked = []; order = { other: null, pinned: null, labels: null };
    w.local.g1 = [say(1, ts("2026-12-10")), say(2, ts("2026-12-11", "00:01")), say(3, ts(TODAY))]; w.convs = [w.group("1", ts(TODAY))];
  });

  it("tin trong ngày đang lưu có luôn lượt thích và tên người thả", async () => {
    table.g1 = [like(3, ts(TODAY), 100, [r("5"), r("0", ":>")])];
    await run();
    const f = await day(TODAY);
    expect(f.messages[0]!.reactions).toEqual([{ icon: "/-heart", by: { 5: 1 } }, { icon: ":>", by: { 999: 1 } }]);
    expect(f.participants).toMatchObject({ 5: { name: "N5" }, 999: { name: "Tôi", self: true } });
  });

  it("lượt thích tới sau cho tin cũ được ghi bù, chỉ hỏi khi có gì mới", async () => {
    await w.run("all", { reach: { since: null, scope: "all" } }, { zalo: zalo() });
    expect(asked).toEqual([]);
    const before = (await w.info()).days["2026-12-10"]!.at;
    w.local.g1 = [w.local.g1![2]!]; // Zalo đã dọn tin cũ
    w.now += 3600e3;
    // tin 2 gửi lúc 00:01 ngày 11 nhưng đồng hồ máy gửi chậm hai phút
    table.g1 = [like(1, ts("2026-12-10"), 500), like(2, ts("2026-12-10", "23:59"), 600), like(3, ts(TODAY), 700), like(77, ts("2026-12-10"), 800)];
    const report = await run();
    expect(report).toMatchObject({ outcome: "done", errors: [] });
    expect((await day("2026-12-10")).messages[0]!.reactions).toEqual([{ icon: "/-heart", by: { 5: 1 } }]);
    expect((await day("2026-12-11")).messages[0]!.reactions).toHaveLength(1);
    const info = await w.info();
    expect(info.reactedAt).toBe(800);
    expect(info.days["2026-12-10"]!.at).not.toBe(before);
    expect(info.totals.messages).toBe(3);
    expect(w.store.files.has("999/conversations/g_1__nhom/2026/2026-12-10.md")).toBe(true);
    asked.length = 0;
    await run();
    expect(asked).toEqual([]);
  });

  it("không đọc được lượt thích thì tin nhắn vẫn lưu, và lần sau thử lại", async () => {
    await w.run("all", { reach: { since: null, scope: "all" } }, { zalo: zalo() });
    table.g1 = [like(1, ts("2026-12-10"), 500)];
    const down = async () => { throw new AppError("silent", "treo"); };
    const report = await run({ zalo: { ...zalo(), reactions: down, folders: down } });
    expect(report).toMatchObject({ outcome: "done", errors: [] });
    expect((await w.info()).reactedAt).toBeUndefined();
    expect(await run({ zalo: { ...zalo(), reacted: down } })).toMatchObject({ outcome: "done", errors: [] });
    await run();
    expect((await day("2026-12-10")).messages[0]!.reactions).toHaveLength(1);
  });

  it("ghi mục Khác, ghim, nhãn theo mã trong kho; phần không đọc được thì giữ", async () => {
    const saved = () => w.store.json<Folders>("999/folders.json");
    await run();
    expect(w.store.files.has("999/folders.json")).toBe(false);
    w.convs.push({ key: "42", id: "42", type: "user", name: "C", blocked: false, last: null });
    order = { other: ["42", "khong-co"], pinned: ["g1"], labels: [{ id: "3", name: "Việc", color: "#f00", keys: ["g1", "42"] }] };
    await run();
    expect(await saved()).toMatchObject({ other: ["u_42"], pinned: ["g_1"], labels: [{ id: "3", name: "Việc", color: "#f00", conversations: ["g_1", "u_42"] }] });
    order = { other: [], pinned: null, labels: null };
    await run();
    expect(await saved()).toMatchObject({ other: [], pinned: ["g_1"], labels: [{ name: "Việc" }] });
    const same = w.store.files.get("999/folders.json");
    w.now += 1000;
    await run();
    expect(w.store.files.get("999/folders.json")).toBe(same);
  });
});
