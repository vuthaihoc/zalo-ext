/** Chép bản sao hằng ngày mà không liệt kê cả kho, và phát hiện bản sao bị mất file cũ */
import { beforeEach, describe, expect, it } from "vitest";
import { mirror, type MirrorDeps, type MirrorReport } from "../../src/engine/mirror.ts";
import { StoreError } from "../../src/storage/store.ts";
import { Book, Disk } from "./kit.ts";

const dirOf = (c: number) => `999/conversations/g_${c}__nhom-${c}`, dayPath = (c: number, day: string) => `${dirOf(c)}/${day.slice(0, 4)}/${day}.json`, md = (p: string) => p.replace(/json$/, "md");
const picOf = (c: number, day: string) => `media/images/${day.replaceAll("-", "")}-080000__nhom-${c}__b__anh__${c}${day.slice(-2)}.jpg`;
const at = (when: string) => `${when}T20:00:00+07:00`;
const day = (c: number, d: string, ids: string[], pics = [picOf(c, d)]) => JSON.stringify({ date: d, messages: ids.map((id, i) => ({ id, ts: Number(id), text: `tin ${id}`, ...(!i && { media: pics.map((path) => ({ kind: "image", status: "saved", path })) }) })) });
const info = (days: Record<string, { at: string; n?: number }>) => JSON.stringify({ days: Object.fromEntries(Object.entries(days).map(([d, x]) => [d, { messages: x.n ?? 2, images: 1, files: 0, at: x.at }])) });
const DAYS = ["2026-10-05", "2026-11-05", "2026-12-20"], CONVS = 5, HOUR = 3_600_000;

let main: Disk, copy: Disk, ledger: Book, logs: string[], last: MirrorReport;
const run = async (over: Partial<MirrorDeps> = {}) => (last = await mirror({ from: main, to: copy, ledger, log: (e, d) => logs.push(JSON.stringify([e, d])), signal: new AbortController().signal, onProgress: () => {}, random: () => 0, ...over }));
/** Lượt hằng ngày: lần trước chép xong lúc 21 giờ ngày 20 */
const daily = (over: Partial<MirrorDeps> = {}) => run({ near: { since: Date.parse(at("2026-12-20")) + HOUR, last }, ...over });
const stamps = () => Object.fromEntries(DAYS.map((d) => [d, { at: at(d) }]));
const quiet = () => { for (const s of [main, copy]) { s.writes = []; s.reads = []; s.stats = []; s.listed = []; } };
/** Kho chính có thêm tin ở một ngày, như một lượt backup ghi vào */
const add = (c: number, d: string, ids: string[], when: string, pics?: string[]) => {
  main.set(dayPath(c, d), day(c, d, ids, pics)); main.set(md(dayPath(c, d)), ids.join());
  main.set(`${dirOf(c)}/info.json`, info({ ...stamps(), [d]: { at: when, n: ids.length } }));
};
beforeEach(async () => {
  main = new Disk({ "999/backup.json": "{}", "999/conversations.json": JSON.stringify({ conversations: [] }), "999/avatars.json": "{}", "999/_runs/a.json": "{}" }); copy = new Disk(); ledger = new Book(); logs = [];
  for (let c = 1; c <= CONVS; c++) { main.set(`${dirOf(c)}/info.json`, info(stamps())); for (const d of DAYS) { main.set(dayPath(c, d), day(c, d, ["1", "2"])); main.set(md(dayPath(c, d)), "1,2"); main.set(`999/${picOf(c, d)}`, "ẢNH"); } }
  expect(await run()).toMatchObject({ outcome: "done", failed: [] }); expect(last.near).toBeUndefined(); expect(copy.dump()).toEqual(main.dump());
  quiet();
});

describe("Lượt hằng ngày chỉ xem phần vừa đổi", () => {
  it("không liệt kê bản sao, không liệt kê tin hay ảnh ở kho chính; chép đúng những file mới", async () => {
    add(2, "2026-12-21", ["5", "6"], at("2026-12-21")); main.set(`999/${picOf(2, "2026-12-21")}`, "ẢNH MỚI"); main.set("999/_runs/b.json", "{}"); main.set("999/conversations.json", JSON.stringify({ conversations: [{ dir: "g_2__nhom-2" }] }));
    const before = last;
    expect(await daily()).toMatchObject({ outcome: "done", near: true, failed: [], left: 0, held: 0, totalFiles: before.totalFiles + 4, files: before.totalFiles + 4 });
    expect(copy.dump()).toEqual(main.dump());
    expect(copy.listed).toEqual([]); expect(main.listed.filter((d) => !d.endsWith("_runs"))).toEqual([]);
    expect(copy.writes.sort()).toEqual(["999/_runs/b.json", "999/conversations.json", dayPath(2, "2026-12-21"), md(dayPath(2, "2026-12-21")), `${dirOf(2)}/info.json`, `999/${picOf(2, "2026-12-21")}`].sort());
    expect(main.stats.filter((p) => p.includes("2026-10-05"))).toEqual([]); // ngày cũ không đổi thì không hỏi tới
    // Số đo cộng dồn phải bằng đúng số đo khi xem toàn bộ
    const { totalFiles, totalBytes } = last; quiet();
    expect(await daily()).toMatchObject({ outcome: "done", near: true, totalFiles, totalBytes }); expect(copy.writes).toEqual([]);
    expect(await run()).toMatchObject({ outcome: "done", totalFiles, totalBytes });
  });
  it("một ngày từ hai tháng trước có tin tới muộn: vẫn thấy, vì info.json ghi giờ đổi", async () => {
    const late = "media/images/20261005-090000__nhom-1__b__muon__99.jpg";
    main.set(`999/${late}`, "ẢNH MUỘN"); add(1, "2026-10-05", ["1", "2", "9"], at("2026-12-21"), [picOf(1, "2026-10-05"), late]);
    expect(await daily()).toMatchObject({ outcome: "done", near: true }); expect(copy.dump()).toEqual(main.dump());
  });
  it("ảnh đại diện và hình nhãn dán mới cũng sang", async () => {
    main.set("999/media/avatars/u_1__x.jpg", "MẶT"); main.set("999/avatars.json", JSON.stringify({ people: { 1: { path: "media/avatars/u_1__x.jpg" } } }));
    expect(await daily()).toMatchObject({ outcome: "done", near: true, totalFiles: main.all_.size }); expect(copy.get("999/media/avatars/u_1__x.jpg")).toBe("MẶT");
  });
  it("đứt giữa chừng sau khi info.json đã sang: lượt sau vẫn biết còn thiếu file ngày và ảnh", async () => {
    main.set(`999/${picOf(3, "2026-12-21")}`, "ẢNH MỚI"); add(3, "2026-12-21", ["5"], at("2026-12-21"));
    const stop = new AbortController();
    copy.before = (p) => { if (!p.endsWith("info.json") && !p.endsWith("conversations.json")) { stop.abort(); throw new StoreError("network", "Mất mạng."); } };
    const before = last;
    expect(await daily({ signal: stop.signal })).toMatchObject({ outcome: "stopped" });
    copy.set(`${dirOf(3)}/info.json`, main.get(`${dirOf(3)}/info.json`)!); await ledger.put(`${dirOf(3)}/info.json`, { mark: main.all_.get(`${dirOf(3)}/info.json`)!.mark, size: main.all_.get(`${dirOf(3)}/info.json`)!.data.length, ok: true });
    copy.before = () => {}; last = before;
    expect(await daily()).toMatchObject({ outcome: "done", near: true, failed: [] }); expect(copy.dump()).toEqual(main.dump());
  });
  it("máy khác đã ghi thêm tin vào bản sao của ngày đó: gộp cả hai", async () => {
    copy.set(dayPath(4, "2026-12-20"), day(4, "2026-12-20", ["1", "2", "7"])); add(4, "2026-12-20", ["1", "2", "8"], at("2026-12-21"));
    expect(await daily()).toMatchObject({ outcome: "done", near: true, held: 1 });
    expect((JSON.parse(copy.get(dayPath(4, "2026-12-20"))!) as { messages: { id: string }[] }).messages.map((m) => m.id)).toEqual(["1", "2", "7", "8"]);
  });
  it("kho chính bỗng thiếu nhiều cuộc, hay sổ đã mất: tự chuyển sang xem toàn bộ", async () => {
    await ledger.clear(); expect(await daily()).toMatchObject({ outcome: "done" }); expect(last.near).toBeUndefined();
    const was = last;
    for (const p of [...main.all_.keys()]) if (/g_[1-4]__/.test(p)) main.all_.delete(p);
    expect(await daily({ near: { since: 0, last: was } })).toMatchObject({ outcome: "failed", error: { code: "shrunk" } });
    main = new Disk(); expect(await daily({ near: { since: 0, last: was } })).toMatchObject({ outcome: "failed", error: { code: "shrunk" } });
  });
  it("mở thử cả file cũ, thấy hỏng thì chép lại", async () => {
    const path = dayPath(1, "2026-10-05"); copy.set(path, main.get(path)!.replace("tin 1", "XXX 1"));
    expect(await daily()).toMatchObject({ outcome: "done", near: true, failed: [], opened: 3 }); expect(copy.get(path)).toBe(main.get(path));
  });
});

describe("Bản sao bị mất file", () => {
  /** Phần cũ chỉ còn ở bản sao, như sau khi đổi kho mà không chép */
  const thin = async () => {
    for (const p of [...main.all_.keys()]) if (p.includes("2026-10") || p.includes("20261005")) main.all_.delete(p);
    for (const p of [...ledger.rows.keys()]) if (!main.all_.has(p)) ledger.rows.delete(p);
    expect(await run()).toMatchObject({ outcome: "done", held: 15 }); expect(last.lost).toBeUndefined();
  };
  it("kho chính còn thì tự chép lại, và báo đã chép lại mấy file", async () => {
    copy.all_.delete(dayPath(1, "2026-12-20")); copy.all_.delete(`999/${picOf(1, "2026-12-20")}`);
    expect(await run()).toMatchObject({ outcome: "done", healed: 2 }); expect(last.lost).toBeUndefined(); expect(copy.dump()).toEqual(main.dump());
  });
  it("mất tin và ảnh chỉ bản sao có: báo bao nhiêu, của ngày nào; lấy lại được thì thôi báo", async () => {
    await thin();
    const gone = [dayPath(1, "2026-10-05"), md(dayPath(1, "2026-10-05")), `999/${picOf(2, "2026-10-05")}`].map((p) => [p, copy.get(p)!] as const);
    for (const [p] of gone) copy.all_.delete(p);
    expect((await run()).lost).toMatchObject({ files: 3, days: 1, from: "2026-10-05", to: "2026-10-05" });
    expect((await daily()).lost).toMatchObject({ files: 3 }); // lượt hằng ngày không xem lại nhưng vẫn nhớ
    expect(logs.join()).not.toMatch(/nhom-\d|__b__/);
    for (const [p, d] of gone) copy.set(p, d);
    expect((await run()).lost).toBeUndefined();
  });
  it("sổ trong trình duyệt đã mất thì vẫn biết mất ngày nào, nhờ info.json", async () => {
    await thin(); copy.all_.delete(dayPath(3, "2026-10-05")); await ledger.clear();
    expect((await run()).lost).toMatchObject({ files: 1, days: 1, from: "2026-10-05" });
  });
  it("người dùng bấm đã biết: thôi nhắc, nhưng mất thêm thì báo tiếp", async () => {
    await thin(); copy.all_.delete(dayPath(1, "2026-10-05"));
    expect((await run()).lost).toMatchObject({ files: 1 }); expect((await run({ forget: true })).lost).toBeUndefined(); expect((await run()).lost).toBeUndefined();
    copy.all_.delete(dayPath(2, "2026-10-05")); expect((await run()).lost).toMatchObject({ files: 1 });
  });
  it("file cũ còn đó mà mở không được cũng tính là mất", async () => {
    await thin(); copy.onRead = (p) => { if (p.includes("2026-10-05.json")) throw new StoreError("other", "File không còn nguyên vẹn."); };
    expect((await run()).lost).toMatchObject({ files: 1, days: 1 });
  });
});
