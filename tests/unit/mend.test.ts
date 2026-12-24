/** Luật của bản sao: chép xong thì file nào kho chính có, bản sao cũng có và giống hệt; bản sao chỉ có thể nhiều hơn */
import { beforeEach, describe, expect, it } from "vitest";
import type { ConversationInfo, DayFile } from "../../src/core/types.ts";
import type { Back } from "../../src/engine/mend.ts";
import { mirror, type MirrorDeps } from "../../src/engine/mirror.ts";
import { StoreError } from "../../src/storage/store.ts";
import { Book, Disk, photo, say, ts, World } from "./kit.ts";

const D = "2026-12-22", ROOT = "999/conversations/g_1__nhom/", DAY = `${ROOT}2026/${D}.json`, INFO = `${ROOT}info.json`, INDEX = "999/conversations.json";
let w: World, main: Disk, copy: Disk, ledger: Book, logs: string[];
const free: Back["alone"] = (fn) => fn();
const run = (over: Partial<MirrorDeps> = {}, alone = free) => mirror({ from: main, to: copy, ledger, log: (e, d) => logs.push(JSON.stringify([e, d])), signal: new AbortController().signal, onProgress: () => {}, random: () => 0, back: { store: main, alone }, ...over });
const backup = () => w.run("today", {});
const read = <T>(s: Disk, path: string) => JSON.parse(s.get(path)!) as T, ids = (s: Disk, path = DAY) => read<DayFile>(s, path).messages.map((m) => m.cliMsgId).join();
const pics = (s: Disk) => [...s.all_.keys()].filter((p) => p.includes("/media/images/")).sort();
/** Mọi file của kho chính đều có ở bản sao, giống từng byte */
const level = () => { for (const [path, text] of Object.entries(main.dump())) if (!path.startsWith("_")) expect(copy.get(path), path).toBe(text); };
/** Kho chính mất tin: sửa cả file ngày lẫn danh sách, như khi backup lại từ một máy chỉ còn phần này */
const lose = (keep: string[]) => {
  const f = read<DayFile>(main, DAY), messages = f.messages.filter((m) => keep.includes(m.cliMsgId)), i = read<ConversationInfo>(main, INFO), images = messages.filter((m) => m.media).length;
  main.set(DAY, `${JSON.stringify({ ...f, messages, stats: { messages: messages.length, images, files: 0 } }, null, 2)}\n`);
  main.set(INFO, `${JSON.stringify({ ...i, days: { ...i.days, [D]: { ...i.days[D], messages: messages.length, images, files: 0 } } }, null, 2)}\n`);
};

beforeEach(async () => {
  w = new World(); main = new Disk(); copy = new Disk(); ledger = new Book(); logs = [];
  w.store = main as never; w.now = ts(D, "20:00"); w.convs = [w.group("1", ts(D, "12:00"))];
  w.local = { g1: [say(1, ts(D)), photo(2, ts(D, "11:00")), say(3, ts(D, "12:00"))] };
  await backup(); await run(); level(); copy.writes = []; main.writes = [];
});

describe("Hai bên cùng có một file thì sau khi chép phải giống hệt nhau", () => {
  it("kho chính mất tin cũ rồi có thêm tin mới: được bù lại đủ tin, đủ ảnh, và danh sách khớp", async () => {
    const [pic] = pics(main) as [string]; lose(["3"]); main.all_.delete(pic); w.local.g1 = [say(3, ts(D, "12:00")), say(4, ts(D, "13:00"))]; await backup(); expect(ids(main)).toBe("3,4");
    expect(await run()).toMatchObject({ outcome: "done", failed: [], held: 0, left: 0, mended: 1 });
    level(); expect(ids(main)).toBe("1,2,3,4"); expect(pics(main)).toEqual([pic]);
    const i = read<ConversationInfo>(main, INFO), f = read<DayFile>(main, DAY);
    expect(i.days[D]).toEqual({ messages: 4, images: 1, files: 0, at: f.updatedAt }); expect(i.totals).toMatchObject({ messages: 4, images: 1 }); expect(f.stats).toEqual({ messages: 4, images: 1, files: 0 });
    expect(main.get(DAY.replace("json", "md"))).toContain("tin 1"); expect(read<{ conversations: { totals: unknown }[] }>(main, INDEX).conversations[0]!.totals).toEqual(i.totals);
    main.writes = []; copy.writes = [];
    expect(await run()).toMatchObject({ outcome: "done", mended: 0 }); expect([main.writes, copy.writes]).toEqual([[], []]);
  });

  it("nối vào một bản sao có sẵn, hai bên lệch nhau: cũng thành giống nhau, chạy lại không ghi thêm", async () => {
    lose(["1"]); ledger = new Book(); const f = read<DayFile>(copy, DAY); copy.set(DAY, JSON.stringify({ ...f, messages: f.messages.slice(1) }));
    expect(await run()).toMatchObject({ outcome: "done", failed: [], mended: 1 }); level(); expect(ids(main)).toBe("1,2,3");
    main.writes = []; copy.writes = []; await run(); expect([main.writes, copy.writes]).toEqual([[], []]);
  });

  it("kho chính mất hẳn một ngày, một cuộc: danh sách vẫn giống nhau, còn file thì chỉ nằm ở bản sao", async () => {
    const old = `${ROOT}2026/2026-12-01.json`, gone = "999/conversations/g_9__cu/info.json", i = read<ConversationInfo>(copy, INFO), x = read<{ conversations: object[] }>(copy, INDEX);
    copy.set(old, "{}"); copy.set(gone, "{}"); copy.set(INFO, JSON.stringify({ ...i, days: { "2026-12-01": { messages: 5, images: 0, files: 0 }, ...i.days } })); copy.set(INDEX, JSON.stringify({ ...x, conversations: [...x.conversations, { dir: "g_9__cu", newest: null }] }));
    expect(await run({ force: true })).toMatchObject({ outcome: "done", failed: [], held: 2 }); level();
    expect(Object.keys(read<ConversationInfo>(main, INFO).days)).toEqual(["2026-12-01", D]); expect(read<{ conversations: object[] }>(main, INDEX).conversations.length).toBe(2);
    expect(main.get(old)).toBeUndefined(); expect(main.get(gone)).toBeUndefined();
  });

  it("tắt bản Markdown thì không tự tạo ra", async () => {
    main.all_.delete(DAY.replace("json", "md")); lose(["1"]); await run(); level(); expect(ids(main)).toBe("1,2,3"); expect(main.get(DAY.replace("json", "md"))).toBeUndefined();
  });
});

describe("Không đụng vào việc backup đang làm", () => {
  it("backup vừa ghi thêm tin ngay trước lúc bù: tin đó còn nguyên", async () => {
    lose(["3"]); let once = true;
    const alone: Back["alone"] = async (fn) => { if (once) { once = false; w.local.g1!.push(say(5, ts(D, "14:00"))); await backup(); } return fn(); };
    expect(await run({}, alone)).toMatchObject({ outcome: "done", failed: [] }); level(); expect(ids(main)).toBe("1,2,3,5");
  });

  it("đang có lượt backup: chỉ gộp ở bản sao, không ghi vào kho chính; lượt sau bù nốt", async () => {
    lose(["3"]); const before = main.get(DAY);
    expect(await run({}, async () => null)).toMatchObject({ outcome: "done", failed: [], mended: 0 }); expect(main.get(DAY)).toBe(before); expect(ids(copy)).toBe("1,2,3");
    copy.writes = []; await run({}, async () => null); expect(copy.writes).toEqual([]); // vẫn bận thì không ghi đi ghi lại
    expect(await run()).toMatchObject({ outcome: "done", mended: 1, held: 0 }); level(); expect(ids(main)).toBe("1,2,3");
  });

  it("kho chính không ghi được: bản sao vẫn đủ, lượt chép không hỏng, nhật ký không có tên ai", async () => {
    lose(["3"]); main.before = () => { throw new StoreError("full", "Ổ đĩa đã đầy."); };
    expect(await run()).toMatchObject({ outcome: "done", failed: [], mended: 0 }); expect(ids(copy)).toBe("1,2,3"); expect(logs.join()).toContain("mend-error"); expect(logs.join()).not.toContain("nhom");
    main.before = () => {}; expect(await run()).toMatchObject({ mended: 1 }); level();
  });

  it("đứt giữa chừng sau khi ghi file ngày: danh sách không còn giữ dấu giờ cũ, nên Thư viện biết mà đọc lại", async () => {
    lose(["3"]); let n = 0; main.before = (p) => { if (p === INFO && ++n === 2) throw new StoreError("missing", "Rút ổ đĩa"); };
    await run(); expect(ids(main)).toBe("1,2,3"); expect(read<ConversationInfo>(main, INFO).days[D]!.at).toBe("");
    main.before = () => {}; expect(await run()).toMatchObject({ outcome: "done", failed: [] }); level();
  });
});
