/** Bản sao: chép phần mới của kho chính, và không bao giờ mất tin vì một trong hai nơi có chuyện */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inherit, mirror, twin, type MirrorDeps } from "../../src/engine/mirror.ts";
import { newSeal, type Seal } from "../../src/seal/key.ts";
import { keysFrom } from "../../src/seal/rclone.ts";
import { SealedStore } from "../../src/storage/sealed.ts";
import { StoreError } from "../../src/storage/store.ts";
import { Book, Disk } from "./kit.ts";
import { CODE, LIGHT } from "./seal-kit.ts";

const A = "999/conversations/g_1__nhom/", DAY = `${A}2026/2026-12-22.json`, INFO = `${A}info.json`, INDEX = "999/conversations.json", PIC = "999/media/images/a__6412.jpg";
const day = (...ids: string[]) => JSON.stringify({ messages: ids.map((id) => ({ id, ts: Number(id), text: `tin ${id}` })) });
const info = (...days: string[]) => JSON.stringify({ days: Object.fromEntries(days.map((d) => [d, { messages: 1, images: 0, files: 0 }])) });
const ids = (json: string | undefined) => (JSON.parse(json!) as { messages: { id: string }[] }).messages.map((m) => m.id).join();
const keys = (json: string | undefined) => Object.keys((JSON.parse(json!) as { days: object }).days).join();
const dirs = (json: string | undefined) => (JSON.parse(json!) as { conversations: { dir: string }[] }).conversations.map((c) => c.dir).sort().join();
const index = (...dirs: string[]) => JSON.stringify({ conversations: dirs.map((dir) => ({ dir })) });
const MAIN = { "999/backup.json": "{}", [INDEX]: index("g_1__nhom"), [INFO]: info("2026-12-22"), [DAY]: day("1", "2"), [PIC]: "ẢNH", "999/_runs/x.json": "{}" };

let main: Disk, copy: Disk, ledger: Book, stop: AbortController, logs: string[];
const run = (over: Partial<MirrorDeps> = {}) => mirror({ from: main, to: copy, ledger, log: (e, d) => logs.push(JSON.stringify([e, d])), signal: stop.signal, onProgress: () => {}, random: () => 0, ...over });
beforeEach(() => { main = new Disk({ ...MAIN, "_logs/1.jsonl": "nhật ký" }); copy = new Disk(); ledger = new Book(); stop = new AbortController(); logs = []; });

describe("Chép sang bản sao", () => {
  it("lần đầu chép đủ, trừ nhật ký; không ghi gì vào kho chính; mở thử vài file", async () => {
    expect(await run()).toMatchObject({ outcome: "done", files: 6, totalFiles: 6, failed: [], held: 0, left: 0, opened: 3 });
    expect(copy.dump()).toEqual(MAIN); expect(main.writes).toEqual([]);
  });
  it("lần sau chỉ chép phần mới, không đọc lại những file cũ", async () => {
    await run(); copy.writes = []; main.reads = [];
    main.set(DAY, day("1", "2", "3")); main.set("999/media/images/b__7.jpg", "ẢNH MỚI");
    expect(await run()).toMatchObject({ outcome: "done", files: 7, failed: [] });
    expect(copy.writes.sort()).toEqual([DAY, "999/media/images/b__7.jpg"].sort()); expect(copy.get(DAY)).toBe(day("1", "2", "3"));
    expect(new Set(main.reads).size).toBeLessThanOrEqual(5); // hai file mới và ba file mở thử
    copy.writes = [];
    expect(await run()).toMatchObject({ outcome: "done", files: 7 }); expect(copy.writes).toEqual([]);
  });
  it("dừng giữa chừng rồi chép tiếp", async () => {
    let n = 0;
    copy.before = () => { if (++n === 3) stop.abort(); };
    expect((await run()).outcome).toBe("stopped");
    copy.before = () => {}; stop = new AbortController();
    expect(await run()).toMatchObject({ outcome: "done", failed: [] }); expect(copy.dump()).toEqual(MAIN);
  });
  it("kho chính chưa có gì thì không làm gì", async () => {
    main = new Disk();
    expect(await run()).toMatchObject({ outcome: "done", totalFiles: 0, opened: 0 }); expect(copy.writes).toEqual([]);
  });
  it("backup vẫn ghi trong lúc chép: phần đổi liên tục để lượt sau, không tính là hỏng", async () => {
    let n = 0;
    copy.before = () => main.set("999/folders.json", `[${++n}]`);
    expect(await run()).toMatchObject({ outcome: "done", failed: [], left: 1 });
    copy.before = () => {};
    expect(await run()).toMatchObject({ outcome: "done", left: 0 }); expect(copy.get("999/folders.json")).toBe(main.get("999/folders.json"));
  });
  it("một file bị chặn: báo tên, các file khác vẫn sang đủ; nhật ký không có tên ai", async () => {
    const path = "999/media/images/20261222-1__nhom-gia-dinh__tran-b__hoa-don__9.jpg";
    main.set(path, "x"); copy.before = (p) => { if (p === path) throw new StoreError("blocked", "Chrome chặn file này."); };
    expect(await run()).toMatchObject({ outcome: "done", files: 6, failed: [{ path, reason: "Chrome chặn file này." }] });
    expect(logs.join()).not.toMatch(/nhom-gia-dinh|tran-b/);
  });
  it("hỏng thì nói rõ hỏng ở bên nào", async () => {
    copy.before = () => { throw new StoreError("network", "Mất mạng."); };
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "network", side: "copy" } });
    copy.before = () => {}; main.onRead = () => { throw new StoreError("permission", "Chưa cho đọc."); };
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "permission", side: "main" } });
  });
});

describe("Mất sổ, hoặc nối lại một bản sao có sẵn", () => {
  it("bản sao đã đủ thì chỉ nhận lại, không ghi và không tải ảnh về", async () => {
    await run(); await ledger.clear(); copy.writes = []; copy.reads = [];
    expect(await run({ random: () => 0.99 })).toMatchObject({ outcome: "done", files: 6 });
    expect(copy.writes).toEqual([]); expect(ledger.rows.size).toBe(6);
  });
  it("kho chính có thêm tin từ lúc mất sổ: ghi bản mới hơn", async () => {
    await run(); await ledger.clear(); main.set(DAY, day("1", "2", "3")); main.set(INFO, info("2026-12-22", "2026-12-23"));
    expect(await run()).toMatchObject({ outcome: "done", failed: [], held: 0 });
    expect(copy.get(DAY)).toBe(day("1", "2", "3")); expect(copy.get(INFO)).toBe(info("2026-12-22", "2026-12-23"));
  });
  it.each([
    ["tin", DAY, day("1", "9"), () => ids(copy.get(DAY)), "1,2,9"], ["ngày", INFO, info("2026-12-21"), () => keys(copy.get(INFO)), "2026-12-21,2026-12-22"], ["cuộc trò chuyện", INDEX, index("g_2__nhom-khac"), () => dirs(copy.get(INDEX)), "g_1__nhom,g_2__nhom-khac"],
  ])("nối vào một bản backup cũ có %s mà kho chính không có: gộp lại, không mất gì ở đó", async (_, path, there, seen, both) => {
    copy.set(path, there);
    expect(await run()).toMatchObject({ outcome: "done", failed: [], held: 1 });
    expect(seen()).toBe(both); expect(main.get(path)).toBe(MAIN[path as keyof typeof MAIN]);
    copy.writes = []; expect(await run()).toMatchObject({ outcome: "done", held: 1 }); expect(copy.writes).toEqual([]);
  });
  it("máy khác ghi thêm vào bản sao sau khi ta chép: gộp cả hai", async () => {
    await run(); copy.set(DAY, day("1", "2", "8")); main.set(DAY, day("1", "2", "3", "4"));
    expect(await run()).toMatchObject({ outcome: "done", failed: [] }); expect(ids(copy.get(DAY))).toBe("1,2,3,4,8");
  });
});

describe("Kho chính có chuyện thì bản sao vẫn nguyên", () => {
  it("một ngày ở kho chính bị mất tin: giữ bản nhiều tin hơn, các file khác vẫn chép", async () => {
    await run(); main.set(DAY, day("1")); main.set("999/moi.json", "{}");
    expect(await run()).toMatchObject({ outcome: "done", held: 1, failed: [] });
    expect(ids(copy.get(DAY))).toBe("1,2"); expect(copy.get("999/moi.json")).toBe("{}");
  });
  it("một ngày vừa mất tin cũ vừa có tin mới: tin cũ ở lại, tin mới vẫn sang, chạy mãi vẫn đúng và không ghi thừa", async () => {
    await run(); main.set(DAY, day("1")); await run();
    for (const [now, both] of [[["1", "3"], "1,2,3"], [["1", "3", "4", "5"], "1,2,3,4,5"], [["6"], "1,2,3,4,5,6"]] as const) {
      main.set(DAY, day(...now));
      expect(await run()).toMatchObject({ outcome: "done", failed: [], left: 0, held: 1 }); expect(ids(copy.get(DAY))).toBe(both); expect(ids(main.get(DAY))).toBe(now.join());
    }
    copy.writes = []; await run(); expect(copy.writes).toEqual([]);
    await ledger.clear(); expect(await run()).toMatchObject({ outcome: "done", held: 1 }); expect(copy.writes).toEqual([]);
  });
  it("mất cuộc trò chuyện cũ rồi có cuộc mới, mất ngày cũ rồi có ngày mới: danh sách ở bản sao có đủ cả", async () => {
    await run(); main.set(INDEX, index("g_3__ba")); main.set(INFO, info("2026-12-23"));
    expect(await run()).toMatchObject({ outcome: "done", failed: [], held: 2 });
    expect(dirs(copy.get(INDEX))).toBe("g_1__nhom,g_3__ba"); expect(keys(copy.get(INFO))).toBe("2026-12-22,2026-12-23");
  });
  it("ngày được gộp mà bản .md ở hai bên cũng khác: mỗi file chỉ ghi một lần, không đụng nhau", async () => {
    const md = DAY.replace(/json$/, "md"), full = (...n: string[]) => JSON.stringify({ conversation: { id: "1", type: "group", name: "Nhóm A" }, updatedAt: "2026-12-22T20:00:00+07:00", date: "2026-12-22", participants: {}, messages: n.map((id) => ({ id, ts: Number(id), time: "2026-12-22T10:00:00+07:00", from: "7", type: "text", text: `tin ${id}` })) });
    main.set(DAY, full("1", "2")); main.set(md, "tin 1 tin 2"); copy = new Disk({ ...MAIN, [DAY]: full("1", "9"), [md]: "tin 1 tin 9" });
    expect(await run()).toMatchObject({ outcome: "done", failed: [] }); expect(ids(copy.get(DAY))).toBe("1,2,9"); expect(copy.get(md)).toContain("tin 9"); expect(copy.writes.filter((p) => p === md)).toHaveLength(1);
  });
  it("bản đọc được của ngày cũng đủ tin như bản gộp", async () => {
    const MD = DAY.replace(/json$/, "md"), full = (...n: string[]) => JSON.stringify({ conversation: { id: "1", type: "group", name: "Nhóm A" }, updatedAt: "2026-12-22T20:00:00+07:00", date: "2026-12-22", participants: {}, messages: n.map((id) => ({ id, ts: Number(id), time: "2026-12-22T10:00:00+07:00", from: "7", type: "text", text: `tin ${id}` })) });
    main.set(DAY, full("1", "2")); main.set(MD, "tin 1 tin 2"); await run();
    main.set(DAY, full("1", "3")); main.set(MD, "tin 1 tin 3");
    expect(await run()).toMatchObject({ outcome: "done", failed: [], left: 0 });
    for (const t of ["tin 1", "tin 2", "tin 3"]) expect(copy.get(MD)).toContain(t);
    copy.writes = []; await run(); expect(copy.writes).toEqual([]);
  });
  it("kho chính mất một file ảnh: bản sao vẫn giữ và được đếm", async () => {
    await run(); main.all_.delete(PIC); expect(await run()).toMatchObject({ outcome: "done", held: 1 }); expect(copy.get(PIC)).toBe("ẢNH");
  });
  it("kho chính trống hẳn, hay mất cả một tài khoản: dừng để hỏi, dù chỉ có vài file", async () => {
    main.set("888/backup.json", "{}"); await run(); main.all_.delete("888/backup.json");
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "shrunk" } });
    main = new Disk(); const before = copy.dump();
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "shrunk" } }); expect(copy.dump()).toEqual(before);
  });
  it("file ngày ở kho chính bị cắt cụt: không chép bản hỏng sang", async () => {
    await run(); main.set(DAY, day("1", "2").slice(0, 20));
    expect(await run()).toMatchObject({ outcome: "done", held: 1 }); expect(copy.get(DAY)).toBe(day("1", "2"));
  });
  it("file bị sửa tay thành sai dạng: hỏng ở kho chính thì giữ bản sao, hỏng ở bản sao thì thay; không làm hỏng cả lượt", async () => {
    await run(); main.set(DAY, "{}"); expect(await run()).toMatchObject({ outcome: "done", held: 1 }); expect(copy.get(DAY)).toBe(day("1", "2"));
    main.set(DAY, day("1", "2")); await run(); copy.set(DAY, "[]"); expect(await run()).toMatchObject({ outcome: "done", failed: [] }); expect(copy.get(DAY)).toBe(day("1", "2"));
  });
  it("file ngắn đi mà không mất tin nào thì vẫn chép", async () => {
    await run(); const short = JSON.stringify({ messages: [{ id: "1" }, { id: "2" }] }); main.set(DAY, short);
    expect(await run()).toMatchObject({ outcome: "done", held: 0 }); expect(copy.get(DAY)).toBe(short);
  });
  it("kho chính bỗng thiếu nhiều file: dừng để hỏi; người dùng đồng ý thì chép tiếp và không hỏi lại", async () => {
    for (let i = 0; i < 60; i++) main.set(`999/media/images/x__${i}.jpg`, `ảnh ${i}`);
    await run(); copy.writes = [];
    for (let i = 0; i < 40; i++) main.all_.delete(`999/media/images/x__${i}.jpg`);
    main.set("999/moi.json", "{}");
    const r = await run();
    expect(r).toMatchObject({ outcome: "failed", error: { code: "shrunk" } }); expect(r.error!.message).toContain("40 file"); expect(copy.writes).toEqual([]);
    expect(await run({ force: true })).toMatchObject({ outcome: "done" }); expect(copy.get("999/moi.json")).toBe("{}");
    expect(copy.get("999/media/images/x__3.jpg")).toBe("ảnh 3");
    expect(await run()).toMatchObject({ outcome: "done" });
  });
});

describe("Đổi kho chính, nơi cũ ở lại làm bản sao", () => {
  const changed = async (next: Disk) => {
    const moved = new Book();
    expect(await mirror({ from: main, to: next, ledger: moved, log: () => {}, signal: stop.signal, onProgress: () => {} })).toMatchObject({ outcome: "done", failed: [] });
    const rows = await moved.all(); copy = main; main = next; await inherit(main, (f) => twin(rows.get(f.path), f.size), ledger);
    copy.writes = []; copy.reads = [];
  };
  it("không chép lại và không đọc lại những gì nơi cũ đang có; sau đó chỉ gửi phần mới", async () => {
    await changed(new Disk());
    expect(await run()).toMatchObject({ outcome: "done", files: 6, failed: [], held: 0 }); expect(copy.writes).toEqual([]); expect(copy.reads.length).toBeLessThanOrEqual(3); // chỉ mở thử
    main.set(DAY, day("1", "2", "3")); expect(await run()).toMatchObject({ outcome: "done" }); expect(copy.writes).toEqual([DAY]); expect(copy.get(DAY)).toBe(day("1", "2", "3"));
  });
  it("máy khác vẫn ghi vào nơi cũ: phần của máy đó không mất", async () => {
    await changed(new Disk()); copy.set(DAY, day("1", "2", "7", "8"));
    expect(await run()).toMatchObject({ outcome: "done", held: 1 }); expect(ids(copy.get(DAY))).toBe("1,2,7,8");
  });
});

describe("Mở thử", () => {
  it("bản sao bị đổi nội dung mà cỡ vẫn vậy: thấy ra và chép lại", async () => {
    await run(); copy.set(DAY, day("1", "2").replace("tin 1", "XXX 1"));
    expect(await run()).toMatchObject({ outcome: "done", failed: [], opened: 3 }); expect(copy.get(DAY)).toBe(day("1", "2"));
  });
  it("chép lại vẫn không đọc được thì báo", async () => {
    copy.onRead = (p) => { if (p === DAY) throw new StoreError("other", "File không còn nguyên vẹn."); };
    expect(await run()).toMatchObject({ outcome: "done", failed: [{ path: DAY, reason: "File không còn nguyên vẹn." }] });
  });
});

describe("Bản sao mã hoá", () => {
  let seal: Seal;
  beforeAll(async () => { seal = await newSeal(CODE, "mèo vàng uống trà đá", undefined, LIGHT); });
  const sealed = () => new SealedStore(copy, keysFrom(seal.raw), seal.file);

  it("kho chính để thường, bản sao mã hoá: chép, chạy lại, mất sổ đều đúng, kể cả tên quá dài", async () => {
    const long = `999/media/files/20261222__${"thông báo lịch học ".repeat(8)}__7.docx`;
    main.set(long, "tệp dài tên"); main.set(DAY, JSON.stringify({ messages: [{ id: "1", media: [{ path: long.slice(4) }] }] }));
    expect(await run({ to: sealed() })).toMatchObject({ outcome: "done", files: 7, failed: [], opened: 3 });
    expect([...copy.all_.keys()].join()).not.toMatch(/999|nhom|media|thông/);
    copy.writes = [];
    expect(await run({ to: sealed() })).toMatchObject({ outcome: "done", files: 7 }); expect(copy.writes).toEqual([]);
    await ledger.clear();
    expect(await run({ to: sealed() })).toMatchObject({ outcome: "done", files: 7 }); expect(copy.writes).toEqual([]);
    expect(await (await sealed().read(long))!.text()).toBe("tệp dài tên");
  });
  it("một file mã hoá bị hỏng: mở thử thấy ra rồi thay bằng bản tốt", async () => {
    await run({ to: sealed() });
    const path = (await sealed().files("999")).find((f) => f.path === DAY)!.mark, [name, f] = [...copy.all_].find(([, x]) => x.mark === path)!;
    const bad = f.data.slice(); bad[bad.length - 1]! ^= 1; copy.set(name, bad);
    expect(await run({ to: sealed() })).toMatchObject({ outcome: "done", failed: [], opened: 3 });
    expect(await (await sealed().read(DAY))!.text()).toBe(main.get(DAY));
  });
});
