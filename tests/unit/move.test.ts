import { beforeEach, describe, expect, it } from "vitest";
import type { Bytes } from "../../src/core/types.ts";
import { accountsOf, move, type MoveDeps } from "../../src/engine/move.ts";
import type { Ledger, Row } from "../../src/storage/ledger.ts";
import { StoreError, type ListedStore } from "../../src/storage/store.ts";

class Disk implements ListedStore {
  files_ = new Map<string, { text: string; mark: string }>();
  writes: string[] = [];
  before: (path: string) => void | Promise<void> = () => {};
  private n = 0;
  constructor(files: Record<string, string> = {}) { for (const [k, v] of Object.entries(files)) this.set(k, v); }
  set(p: string, text: string) { this.files_.set(p, { text, mark: String(++this.n) }); }
  get(p: string) { return this.files_.get(p)?.text; }
  async read(p: string) { const f = this.files_.get(p); return f?.text ? new Blob([f.text]) : null; }
  async write(p: string, d: Bytes | string | Blob) { await this.before(p); const t = await new Blob([d]).text(); this.writes.push(p); this.set(p, t); }
  async list(dir: string) { const at = dir && `${dir}/`; return [...new Set([...this.files_.keys()].filter((k) => k.startsWith(at)).map((k) => k.slice(at.length).split("/")[0]!))]; }
  async files(dir: string) { return [...this.files_].filter(([k]) => k.startsWith(`${dir}/`)).map(([path, f]) => ({ path, size: new Blob([f.text]).size, mark: f.mark })); }
  async stat(p: string) { const f = this.files_.get(p); return f ? { path: p, size: new Blob([f.text]).size, mark: f.mark } : null; }
  all() { return Object.fromEntries([...this.files_].map(([k, f]) => [k, f.text]).sort()); }
}
class Book implements Ledger {
  rows = new Map<string, Row>();
  async all() { return new Map(this.rows); }
  async put(p: string, r: Row) { this.rows.set(p, { ...r }); }
  async putAll(l: Iterable<[string, Row]>) { for (const [p, r] of l) this.rows.set(p, { ...r }); }
  async clear() { this.rows.clear(); }
}

const A = "999/conversations/g_1__nhom/";
const KHO = { "999/backup.json": "{}", "999/conversations.json": "[1]", [`${A}info.json`]: "info", [`${A}2026/2026-12-22.json`]: "ngày 22", "999/media/2026-12/images/a.jpg": "ẢNH", "999/_runs/x-daily.json": "r", "_logs/1.jsonl": "log" };
let from: Disk, to: Disk, ledger: Book, stop: AbortController;
const run = (over: Partial<MoveDeps> = {}) => move({ from, to, ledger, log: () => {}, signal: stop.signal, onProgress: () => {}, ...over });
beforeEach(() => { from = new Disk(KHO); to = new Disk(); ledger = new Book(); stop = new AbortController(); });

describe("Chuyển kho", () => {
  it("chép đủ, không đụng nơi cũ, bỏ qua thứ không phải của ZaloKeep Pro", async () => {
    const more = { "2024/anh-cuoi.jpg": "ảnh riêng", "ghi-chu.txt": "riêng", "_khochat.json": "dấu" };
    for (const [k, v] of Object.entries({ ...more, "999/.DS_Store": "rác", [`${A}2026/2026-12-22.json.crswap`]: "tạm", "999/rong.json": "" })) from.set(k, v);
    const before = from.all(), seen: number[] = [];
    to.set("888/backup.json", "tài khoản khác");
    const r = await run({ onProgress: (p) => seen.push(p.files) });
    expect(r).toMatchObject({ outcome: "done", failed: [], files: 7, totalFiles: 7, bytes: r.totalBytes });
    expect(to.all()).toEqual({ ...KHO, "888/backup.json": "tài khoản khác" });
    expect(from.all()).toEqual(before); expect(from.writes).toEqual([]);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(await accountsOf(from)).toEqual(["999"]);
  });

  it("dừng giữa chừng rồi chép tiếp: chỉ chép phần còn thiếu và phần nơi cũ vừa đổi", async () => {
    let n = 0;
    to.before = () => { if (++n === 3) stop.abort(); };
    const first = await run();
    expect(first.outcome).toBe("stopped"); expect(first.files).toBeLessThan(7);
    const had = [...ledger.rows].filter(([, r]) => r.ok).map(([p]) => p);
    expect(had.length).toBeGreaterThan(0);
    from.set("999/conversations.json", "[2]"); // cùng độ dài, chỉ khác nội dung
    to.before = () => {}; to.writes = []; stop = new AbortController();
    expect(await run()).toMatchObject({ outcome: "done", failed: [], files: 7 });
    expect(to.all()).toEqual({ ...KHO, "999/conversations.json": "[2]" });
    for (const p of had.filter((p) => p !== "999/conversations.json")) expect(to.writes).not.toContain(p);
  });

  it("bị tắt đúng lúc đang ghi: lần sau nhận ra file của mình và chép lại", async () => {
    await ledger.put("999/backup.json", { mark: "1", size: 2, ok: false });
    to.set("999/backup.json", "{");
    expect(await run()).toMatchObject({ outcome: "done", failed: [] });
    expect(to.all()).toEqual(KHO);
  });

  it("chạy lại khi đã đủ thì không ghi gì", async () => {
    await run(); to.writes = [];
    expect(await run()).toMatchObject({ outcome: "done", files: 7 }); expect(to.writes).toEqual([]);
  });

  it("nơi mới có file của máy khác thì dừng, không ghi đè", async () => {
    to.set("999/conversations.json", "của máy khác");
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "conflict" } });
    expect(to.all()).toEqual({ "999/conversations.json": "của máy khác" });
  });
  it("máy khác ghi đè lên file mình vừa chép thì cũng dừng", async () => {
    await run(); to.set("999/conversations.json", "của máy khác"); from.set("999/conversations.json", "[2]");
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "conflict" } });
    expect(to.get("999/conversations.json")).toBe("của máy khác");
  });
  it("nhật ký trùng tên ở nơi mới thì để nguyên", async () => {
    to.set("_logs/1.jsonl", "nhật ký ở nơi mới");
    expect(await run()).toMatchObject({ outcome: "done", failed: [] });
    expect(to.get("_logs/1.jsonl")).toBe("nhật ký ở nơi mới");
  });

  it("một file bị chặn: thử lại, vẫn hỏng thì báo tên, các file khác vẫn sang đủ", async () => {
    let tries = 0;
    to.before = (p) => { if (p.endsWith("a.jpg")) { tries++; throw new StoreError("blocked", "Chrome chặn file này."); } };
    const r = await run();
    expect(r).toMatchObject({ outcome: "done", files: 6, failed: [{ path: "999/media/2026-12/images/a.jpg", reason: "Chrome chặn file này." }] });
    expect(tries).toBe(2); expect(Object.keys(to.all())).toHaveLength(6);
  });
  it("nhật ký không có tên nhóm hay người gửi", async () => {
    from.set("999/media/images/20261222-143005__nhom-gia-dinh__tran-thi-b__hoa-don__6412.jpg", "ẢNH");
    to.before = () => { throw new StoreError("blocked", "Chrome chặn file này."); };
    const logs: string[] = [];
    await run({ log: (event, data) => logs.push(JSON.stringify([event, data])) });
    expect(logs.join()).toContain("20261222-143005__…__6412.jpg"); expect(logs.join()).toContain("g_1/");
    expect(logs.join()).not.toMatch(/nhom|tran-thi|hoa-don/);
  });
  it("hết chỗ hoặc mất mạng: dừng cả lượt với đúng lý do, sửa xong thì chạy tiếp", async () => {
    let n = 0;
    to.before = () => { if (++n > 2) throw new StoreError("full", "Ổ đĩa đã đầy."); };
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "full", message: "Ổ đĩa đã đầy." }, failed: [] });
    to.before = () => {};
    expect(await run()).toMatchObject({ outcome: "done", files: 7 }); expect(to.all()).toEqual(KHO);
  });

  it("nơi cũ có thêm và đổi file trong lúc chép: vòng kiểm tra bắt được", async () => {
    let once = true;
    to.before = () => { if (once) { once = false; from.set("999/moi.json", "mới"); from.set(`${A}info.json`, "INFO"); } };
    expect(await run()).toMatchObject({ outcome: "done", files: 8, failed: [] });
    expect(to.all()).toEqual({ ...KHO, "999/moi.json": "mới", [`${A}info.json`]: "INFO" });
  });
  it("nơi cũ đổi liên tục không dứt: không coi là xong", async () => {
    let n = 0;
    to.before = () => from.set("999/conversations.json", `[${++n}]`);
    const r = await run();
    expect(r.failed).toEqual([{ path: "999/conversations.json", reason: "Vừa thay đổi trong lúc chép" }]);
  });
  it("không chép nhật ký của chính lượt này", async () => {
    from.set("_logs/2-move.jsonl", "đang ghi");
    expect(await run({ skip: "_logs/2-move.jsonl" })).toMatchObject({ outcome: "done", totalFiles: 7 });
    expect(to.get("_logs/2-move.jsonl")).toBeUndefined();
  });
});
