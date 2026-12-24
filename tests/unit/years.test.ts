/** Kho nhiều năm: chỉ mở sẵn vài năm gần đây, cần tới đâu mở tới đó */
import { beforeEach, describe, expect, it } from "vitest";
import { latest, peopleIn } from "../../src/library/browse.ts";
import { doze, hungry, openArchive, refreshArchive, search, wake, type Archive, type Needed } from "../../src/library/library.ts";
import { parseQuery } from "../../src/library/query.ts";
import { Disk } from "./kit.ts";

const YEARS = ["2022", "2023", "2024", "2025", "2026"], PER = 20;
let main: Disk, cache: Map<string, unknown>, gets: string[];
const shelf = { get: async (k: string) => { gets.push(k); return structuredClone(cache.get(k)); }, put: async (k: string, v: unknown) => void cache.set(k, structuredClone(v)), drop: async (k: string) => void cache.delete(k) };
/** Mỗi năm một ngày, PER tin. Ai nhắn thì mỗi năm một khác */
const file = (c: number, y: string, extra = "") => JSON.stringify({ date: `${y}-06-15`, participants: { 1: { name: "An" }, [y]: { name: `Bạn ${y}` } }, messages: Array.from({ length: PER }, (_, i) => ({ id: `${c}${y}${i}`, ts: Date.parse(`${y}-06-15T10:00:00+07:00`) + i, from: i % 2 ? y : "1", type: "text", text: `chuyện năm ${y}${extra}`, ...(y === "2022" && !i && { reactions: [{ icon: "/-heart", by: { 1: 1 } }] }) })) });
const info = (c: number, years: string[], at: Record<string, string> = {}) => JSON.stringify({ id: String(c), type: "group", name: `Nhóm ${c}`, dir: `g_${c}__nhom`, coverage: [], oldest: null, newest: { id: "1", time: `${years.at(-1)}-06-15T10:00:00+07:00` }, totals: { messages: years.length * PER, images: 0, files: 0 }, days: Object.fromEntries(years.map((y) => [`${y}-06-15`, { messages: PER, images: 0, files: 0, at: at[y] ?? y }])) });
const put = (c: number, years: string[], at?: Record<string, string>) => { main.set(`999/conversations/g_${c}__nhom/info.json`, info(c, years, at)); for (const y of years) main.set(`999/conversations/g_${c}__nhom/${y}/${y}-06-15.json`, file(c, y, at?.[y] ? " có thêm" : "")); };
/** Mở sẵn được hai năm: mỗi năm có 2 cuộc, 40 tin */
const open = (before?: Archive, budget = 2 * 2 * PER) => openArchive(main, "999", shelf, () => {}, before, budget);
const find = (a: Archive, q: string) => search(a, "messages", parseQuery(q)).length, all: Needed = () => true, none: Needed = () => false;
const dayReads = () => main.reads.filter((p) => /-06-15\.json$/.test(p)).map((p) => p.slice(-15, -11)).sort();
const loaded = (a: Archive) => a.convs.reduce((n, c) => n + [...c.days.values()].reduce((m, r) => m + r.length, 0), 0);

beforeEach(() => { main = new Disk({ "999/backup.json": JSON.stringify({ createdAt: "x", timezone: "Asia/Ho_Chi_Minh" }) }); cache = new Map(); gets = []; put(1, YEARS); put(2, YEARS); put(3, ["2022"]); });

describe("Mở kho nhiều năm", () => {
  it("kho nhỏ thì mở hết như trước", async () => {
    const a = await open(undefined, 200_000);
    expect(loaded(a)).toBe(11 * PER); expect(hungry(a, all)).toBeUndefined();
  });
  it("kho lớn: chỉ đọc những năm gần đây, cộng năm cuối của cuộc đã lâu không nhắn", async () => {
    const a = await open();
    expect(dayReads()).toEqual(["2022", "2025", "2025", "2026", "2026"]);
    expect([...a.years].sort()).toEqual(["2025", "2026"]); expect(find(a, "2024")).toBe(0); expect(find(a, "2025")).toBe(2 * PER);
    for (const c of a.convs) expect(latest(c)).not.toBeNull();
    expect([...a.byKey.get("g_1")!.days.keys()]).toHaveLength(5); // lịch vẫn thấy mọi ngày
    expect(a.away).toBeUndefined(); expect(a.broken).toEqual([]);
  });
  it("mở thêm từng năm, từ mới tới cũ; chỉ một cuộc thì không đụng cuộc khác", async () => {
    let a = await open(); main.reads = [];
    expect(hungry(a, all)).toBe("2024");
    a = await wake(a, shelf, (_, y) => y === "2024"); expect(dayReads()).toEqual(["2024", "2024"]); expect(find(a, "2024")).toBe(2 * PER); expect(hungry(a, all)).toBe("2023");
    const one: Needed = (c) => c.key === "g_2"; main.reads = [];
    a = await wake(a, shelf, one); expect(dayReads()).toEqual(["2022", "2023"]); expect(hungry(a, one)).toBeUndefined(); expect(hungry(a, all)).toBe("2023"); expect(find(a, "2023")).toBe(PER);
    a = await wake(a, shelf, all); expect(loaded(a)).toBe(11 * PER); expect(await wake(a, shelf, all)).toBe(a);
  });
  it("hết cần thì bỏ khỏi bộ nhớ, mở lại lấy từ trình duyệt chứ không đọc kho; ai nhắn bao nhiêu vẫn đủ", async () => {
    const full = await wake(await open(), shelf, all), people = peopleIn(full.convs);
    const a = doze(full, none); expect(loaded(a)).toBe(5 * PER); expect(doze(a, none)).toBe(a);
    expect(peopleIn(a.convs)).toEqual(people); expect(people.find((p) => p.uid === "1")!.count).toBe(11 * PER / 2); expect(people.map((p) => p.name)).toContain("Bạn 2022");
    expect(a.byKey.get("g_1")!.asleep!.get("2022")!.liked).toBe(true); expect(a.byKey.get("g_1")!.asleep!.get("2023")!.liked).toBeUndefined();
    main.reads = []; const again = await wake(a, shelf, all); expect(dayReads()).toEqual([]); expect(loaded(again)).toBe(11 * PER); expect(peopleIn(again.convs)).toEqual(people);
    // Mở lại từ đầu: tờ bìa đã có nên danh sách người vẫn đủ, và không lấy những năm chưa cần ra khỏi trình duyệt
    gets = []; main.reads = []; const next = await open(); expect(peopleIn(next.convs)).toEqual(people); expect(dayReads()).toEqual([]); expect(gets.filter((k) => /#202[2-4]$/.test(k))).toEqual(["999/x/g_3__nhom#2022"]);
  });
  it("sau một lượt backup: giữ nguyên những năm đang mở, chỉ đọc ngày vừa đổi", async () => {
    const a = await wake(await open(), shelf, (_, y) => y === "2023"); main.reads = [];
    put(1, YEARS, { 2023: "mới", 2026: "mới" });
    const b = await open(a); expect(dayReads()).toEqual(["2023", "2026"]); expect(find(b, "2023")).toBe(2 * PER); expect(find(b, `"có thêm"`)).toBe(2 * PER); expect(find(b, "2024")).toBe(0);
    expect(b.byKey.get("g_2")!.days).toBe(a.byKey.get("g_2")!.days);
  });
  it("ngày thuộc năm chưa mở vừa đổi: chưa đọc, tới lúc mở năm đó thì đọc bản mới", async () => {
    await wake(await open(), shelf, all); const a = await open(); main.reads = [];
    put(1, YEARS, { 2023: "mới" });
    let b = await refreshArchive(a, ["g_1__nhom"], false); expect(dayReads()).toEqual([]); expect(find(b, "2023")).toBe(0);
    b = await wake(b, shelf, all); expect(dayReads()).toEqual(["2023"]); expect(find(b, `2023 "có thêm"`)).toBe(PER);
  });
  it("file ngày hỏng ở một năm cũ: báo khi mở tới, không cất năm đó là đã đủ", async () => {
    main.set("999/conversations/g_1__nhom/2023/2023-06-15.json", "{hỏng"); let a = await open(); expect(a.broken).toEqual([]);
    a = await wake(a, shelf, all); expect(a.broken).toEqual(["g_1__nhom/2023-06-15.json"]); expect(hungry(a, all)).toBeUndefined();
    put(1, YEARS); expect(find(await wake(await open(), shelf, all), "2023")).toBe(2 * PER);
  });
});
