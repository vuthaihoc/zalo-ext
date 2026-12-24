/** Nhiều cuộc trò chuyện cùng ghi một lúc: phải nhanh hơn mà không sót, không ghi chồng, không hỏi dồn Zalo. */
import { describe, expect, it } from "vitest";
import { lanes, slots } from "../../src/core/lanes.ts";
import type { Avatars, Bytes, Stickers } from "../../src/core/types.ts";
import { MediaError, type ZaloSource } from "../../src/engine/types.ts";
import { LocalStore } from "../../src/storage/local.ts";
import { StoreError, type Store } from "../../src/storage/store.ts";
import { Memory, photo, say, ts, World } from "./kit.ts";

const nap = (ms = 2) => new Promise<void>((r) => setTimeout(r, ms)), TODAY = "2026-12-22";
/** Đếm số việc đang chạy cùng lúc */
class Gauge { now = 0; most = 0; total = 0; run = async <T>(fn: () => Promise<T>) => { this.total++; this.most = Math.max(this.most, ++this.now); try { await nap(); return await fn(); } finally { this.now--; } }; }
/** Kho ở xa: mỗi lần gọi phải đợi. writing: những file đang ghi dở */
class Far extends Memory {
  gauge = new Gauge(); writing = new Set<string>(); overlap: string[] = []; broken: (path: string) => StoreError | undefined = () => undefined;
  read(p: string) { return this.gauge.run(() => super.read(p)); }
  list(d: string) { return this.gauge.run(() => super.list(d)); }
  async write(p: string, d: Bytes | string | Blob) {
    if (this.writing.has(p)) this.overlap.push(p);
    this.writing.add(p);
    try { await this.gauge.run(async () => { const e = this.broken(p); if (e) throw e; await super.write(p, d); }); } finally { this.writing.delete(p); }
  }
}
const crowd = (n: number) => {
  const w = new World(), far = new Far(); w.now = ts(TODAY, "20:00"); w.store = far;
  for (let i = 1; i <= n; i++) { w.convs.push(w.group(String(i), ts(TODAY))); w.local[`g${i}`] = [say(i * 10, ts(TODAY)), photo(i * 10 + 1, ts(TODAY, "11:00"))]; }
  return { w, far };
};

describe("Chia việc", () => {
  it("giữ thứ tự kết quả, không vượt quá số việc cho phép", async () => {
    const g = new Gauge();
    expect(await lanes(3, [5, 1, 4, 2, 3], (x) => g.run(async () => { await nap(x); return x * 2; }))).toEqual([10, 2, 8, 4, 6]);
    expect(g.most).toBe(3);
    expect(await lanes(3, [], async () => 1)).toEqual([]);
  });

  it("hỏng một việc: không nhận việc mới, đợi việc đang dở xong rồi mới báo", async () => {
    const began: number[] = [], ended: number[] = [];
    await expect(lanes(2, [1, 2, 3, 4], async (x) => { began.push(x); await nap(x === 1 ? 1 : 15); if (x === 1) throw new Error("hỏng"); ended.push(x); })).rejects.toThrow("hỏng");
    expect(began).toEqual([1, 2]); expect(ended).toEqual([2]);
  });

  it("chỗ dùng chung: tới trước làm trước, việc hỏng vẫn trả lại chỗ", async () => {
    const one = slots(1), done: number[] = [];
    const all = await Promise.allSettled([3, 1, 2].map((x) => one(async () => { await nap(x); done.push(x); if (x === 1) throw new Error("hỏng"); })));
    expect(done).toEqual([3, 1, 2]); expect(all.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect(await one(async () => "xong")).toBe("xong");
  });
});

describe("Nhiều cuộc cùng lúc", () => {
  it("ghi nhiều cuộc một lúc nhưng có hạn, còn Zalo thì hỏi từng câu; kết quả y như làm lần lượt", async () => {
    const { w, far } = crowd(20), ask = new Gauge(), z = w.deps().zalo;
    const zalo = Object.fromEntries(Object.entries(z).map(([k, fn]) => [k, (...a: never[]) => ask.run(() => (fn as (...a: never[]) => Promise<unknown>)(...a))])) as unknown as ZaloSource;
    const media = new Gauge(), fetchMedia = () => media.run(async () => ({ bytes: new Uint8Array([1, 2, 3]) as Bytes, mime: "image/png" }));
    const r = await w.run("today", {}, { zalo, fetchMedia });
    expect(r).toMatchObject({ outcome: "done", errors: [], totals: { conversations: 20, messages: 40, newMessages: 40, images: 20 } });
    expect(ask.most).toBe(1); expect(far.gauge.most).toBe(6); expect(media.most).toBeLessThanOrEqual(6); expect(media.most).toBeGreaterThan(1);
    expect(far.overlap).toEqual([]);
    const index = await far.json<{ conversations: { id: string; totals: unknown }[] }>("999/conversations.json");
    expect(index.conversations.map((c) => Number(c.id)).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    const slow = crowd(20); slow.w.store = new Memory();
    for (const c of [...slow.w.convs]) await slow.w.run("one", { only: { key: `g_${c.id}`, days: 1 } });
    const files = (m: Memory) => [...m.files.keys()].filter((k) => k.includes("/conversations/") || k.includes("/media/")).sort();
    expect(files(far)).toEqual(files(slow.w.store));
    for (const k of files(far)) expect(await far.files.get(k)!.text()).toBe(await slow.w.store.files.get(k)!.text());
  });

  it("nhiều ngày của một cuộc: đủ ngày, info.json đúng thứ tự", async () => {
    const { w, far } = crowd(1), days = Array.from({ length: 9 }, (_, i) => `2026-12-${14 + i}`);
    w.local.g1 = days.map((d, i) => say(i + 1, ts(d)));
    await w.run("one", { only: { key: "g_1", days: 30 } });
    expect(far.days()).toEqual(days); expect(far.gauge.most).toBeGreaterThan(2);
    expect(await w.info()).toMatchObject({ totals: { messages: 9, days: 9 }, oldest: { id: w.local.g1[0]!.id }, newest: { id: w.local.g1[8]!.id } });
  });

  it("mất kho giữa chừng: dừng hết mọi cuộc rồi mới báo, sau đó không còn gì ghi thêm", async () => {
    const { w, far } = crowd(30); let left = 12;
    far.broken = () => (left-- > 0 ? undefined : new StoreError("full", "Kho đã đầy."));
    const notes: string[] = [], r = await w.run("live", { part: { since: Object.fromEntries(w.convs.map((c) => [c.key, TODAY])), met: new Set(), note: (k) => { notes.push(k); } } });
    expect(r).toMatchObject({ outcome: "failed", error: { code: "full" }, errors: [] });
    const total = far.gauge.total; await nap(30);
    expect(far.gauge.total).toBe(total); expect(far.gauge.now).toBe(0);
    // Cuộc bị bỏ dở thì không được báo là xong
    expect(notes.length).toBeLessThan(6);
  });

  it("mất Zalo giữa chừng: cũng dừng hết, không cố hỏi tiếp", async () => {
    const { w } = crowd(30); let asked = 0; const z = w.deps().zalo;
    const { AppError } = await import("../../src/core/errors.ts");
    const r = await w.run("today", {}, { zalo: { ...z, messages: async (...a) => { if (++asked > 8) throw new AppError("no-zalo", "Zalo đã đóng."); return z.messages(...a); } } });
    expect(r).toMatchObject({ outcome: "failed", error: { code: "no-zalo" }, errors: [] }); expect(asked).toBeLessThan(16);
  });

  it("một cuộc lỗi thì chỉ hỏng cuộc đó", async () => {
    const { w, far } = crowd(12); far.broken = (p) => (/g_7__.*\/2026-12-22\.json$/.test(p) ? new StoreError("other", "File bị khoá") : undefined);
    const r = await w.run("today", {});
    expect(r).toMatchObject({ outcome: "done", totals: { conversations: 11 } }); expect(r.errors).toHaveLength(1);
  });

  it("máy khác vừa ghi vào: làm lại cuộc đó, không có hai lần ghi chồng lên nhau", async () => {
    const { w, far } = crowd(1); let once = true;
    w.local.g1 = Array.from({ length: 8 }, (_, i) => photo(i + 1, ts(`2026-12-${15 + i}`)));
    far.broken = (p) => { if (once && p.endsWith("2026-12-16.json")) { once = false; return new StoreError("conflict", "Máy khác vừa ghi"); } return undefined; };
    const r = await w.run("one", { only: { key: "g_1", days: 30 } });
    expect(r).toMatchObject({ outcome: "done", errors: [] }); expect(far.overlap).toEqual([]); expect(far.days()).toHaveLength(8);
  });

  it("bấm Dừng: ảnh đang tải dở không bị ghi là hỏng", async () => {
    const { w } = crowd(8), stop = new AbortController();
    const r = await w.run("today", {}, { signal: stop.signal, fetchMedia: (_u, _m, s) => new Promise((_, no) => { s!.addEventListener("abort", () => no(new MediaError("failed", "dừng"))); setTimeout(() => stop.abort(), 5); }) });
    expect(r).toMatchObject({ outcome: "stopped", mediaFailed: [], errors: [] });
  });

  it("nhiều cuộc cùng gặp một nhãn dán: cuộc nào cũng ghi được chữ, và chỉ hỏi Zalo một lần", async () => {
    const { w, far } = crowd(6); let asked = 0;
    for (let i = 1; i <= 6; i++) w.local[`g${i}`] = [say(i, ts(TODAY), { type: "MSG_STICKER", message: { id: 501, catId: 10, type: 7 } })];
    await w.run("today", {}, { zalo: { ...w.deps().zalo, stickers: async (l) => { asked++; await nap(10); return Object.fromEntries(l.map((s) => [`${s.catId}_${s.id}`, { text: "Xin chào" }])); } } });
    const md = [...far.files.keys()].filter((k) => k.endsWith("2026-12-22.md"));
    expect(md).toHaveLength(6); for (const k of md) expect(await far.files.get(k)!.text()).toContain("Xin chào");
    expect(asked).toBe(1); expect(Object.keys((await far.json<Stickers>("999/stickers.json")).stickers)).toEqual(["10_501"]);
  });

  it("nhóm đông người nên ảnh đại diện phải lưu làm nhiều đợt: không sót ai", async () => {
    const { w, far } = crowd(8), all: string[] = [];
    for (let c = 1; c <= 8; c++) w.local[`g${c}`] = Array.from({ length: 90 }, (_, i) => { const id = String(c * 1000 + i); all.push(id); return say(c * 1000 + i, ts(TODAY) + i, { from: id, fromName: `N${id}` }); });
    await w.run("today", {}, { zalo: { ...w.deps().zalo, avatars: async (people) => ({ people: Object.fromEntries(people.map((p) => [p, `https://s1.zadn.vn/a/${p}.jpg`])), groups: {} }) }, fetchMedia: async () => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 1]) as Bytes, mime: "image/jpeg" }) });
    const a = await far.json<Avatars>("999/avatars.json");
    expect(all.filter((id) => !a.people[id]?.path)).toEqual([]); expect(far.overlap).toEqual([]);
  });

  it("lùi về tin cũ thì vẫn từng cuộc một", async () => {
    const { w } = crowd(5), order: string[] = []; w.cloud = { ...w.local }; const z = w.deps().zalo;
    const r = await w.run("all", { reach: { since: null, scope: "all" } }, { zalo: { ...z, older: async (k, b) => { order.push(k); await nap(); return z.older(k, b); }, messages: async (k, a, b) => { order.push(k); return z.messages(k, a, b); } } });
    expect(r.outcome).toBe("done"); expect(order.filter((k, i) => k !== order[i - 1])).toHaveLength(5);
  });
});

describe("Thư mục trên máy", () => {
  /** Đủ giống thư mục thật của Chrome để thử tranh nhau tạo thư mục con */
  class Dir {
    kids = new Map<string, Dir | { data: string }>();
    async getDirectoryHandle(n: string, o?: { create?: boolean }) { await nap(1); let d = this.kids.get(n); if (!d) { if (!o?.create) throw new DOMException("", "NotFoundError"); this.kids.set(n, d = new Dir()); } return d; }
    async getFileHandle(n: string, o?: { create?: boolean }) {
      await nap(1); if (!this.kids.has(n)) { if (!o?.create) throw new DOMException("", "NotFoundError"); this.kids.set(n, { data: "" }); }
      const f = this.kids.get(n) as { data: string };
      return { getFile: async () => new Blob([f.data]), createWritable: async () => { let b = ""; return { write: async (x: string) => { b = x; }, close: async () => { f.data = b; }, abort: async () => {} }; } };
    }
    async *keys() { yield* this.kids.keys(); }
  }
  it("ghi vào thư mục chưa có trong lúc nhiều nơi khác đang đọc hụt ở đó: vẫn ghi được", async () => {
    await Promise.all(Array.from({ length: 20 }, async () => {
      const s: Store = new LocalStore(new Dir() as unknown as FileSystemDirectoryHandle), dir = "999/conversations/g_1/2026"; let done = false;
      const readers = Array.from({ length: 6 }, async (_, i) => { await nap(i % 3); while (!done) expect(await s.read(`${dir}/thieu-${i}.json`)).toBeNull(); });
      await nap(3);
      try { await Promise.all([1, 2, 3].map((i) => s.write(`${dir}/${i}.json`, `${i}`))); } finally { done = true; }
      await Promise.all(readers);
      expect((await s.list(dir)).sort()).toEqual(["1.json", "2.json", "3.json"]);
    }));
  });
});
