/** Zalo và kho giả dùng chung cho các test tìm chỗ sót tin. */
import type { Bytes, ConversationInfo, ZaloConversation, ZaloMessage } from "../../src/core/types.ts";
import { backup, type Options } from "../../src/engine/backup.ts";
import { DEFAULTS, MediaError, type Deps, type Mark, type Older, type RunKind } from "../../src/engine/types.ts";
import type { Ledger, Row } from "../../src/storage/ledger.ts";
import type { ListedStore, Store } from "../../src/storage/store.ts";
export class Memory implements Store {
  files = new Map<string, Blob>();
  async read(p: string) { return this.files.get(p) ?? null; }
  async write(p: string, d: Bytes | string | Blob) { this.files.set(p, new Blob([d])); }
  async list(dir: string) { return [...new Set([...this.files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1).split("/")[0]!))]; }
  async json<T>(p: string) { return JSON.parse(await this.files.get(p)!.text()) as T; }
  days() { return [...this.files.keys()].filter((k) => /\d{4}-\d\d-\d\d\.json$/.test(k)).map((k) => k.slice(-15, -5)).sort(); }
}
export const ts = (day: string, hhmm = "10:00") => Date.parse(`${day}T${hhmm}:00+07:00`);
export const say = (id: number, t: number, x: Partial<ZaloMessage> = {}): ZaloMessage => ({ id: String(7000000000000 + id), cliMsgId: String(id), from: "111", fromName: "B", ts: t, type: "MSG_TEXT", ttl: 0, e2ee: false, message: `tin ${id}`, ...x });
export const photo = (id: number, t: number) => say(id, t, { type: "MSG_PHOTO", message: { oriUrl: `https://ori/${id}`, title: "" } });
export const mark = (m: ZaloMessage): Mark => ({ id: m.id, ts: m.ts });
export class World {
  cloud: Record<string, ZaloMessage[]> = {}; local: Record<string, ZaloMessage[]> = {}; convs: ZaloConversation[] = []; page = 50; now = 0; asked = 0; mediaOk = true; cloudOn = true;
  store = new Memory(); logs: unknown[] = [];
  group(id: string, last: number | null, name = "Nhóm"): ZaloConversation { return { key: `g${id}`, id, type: "group", name, blocked: false, last: last ? { id: "9999999999999", ts: last } : null }; }
  older = async (key: string, before: Mark | null): Promise<Older> => {
    if (!this.cloudOn || !this.cloud[key]) return { state: "none", mark: null, got: 0, asked: false };
    this.asked++;
    const rest = this.cloud[key]!.filter((m) => !before || m.ts < before.ts).sort((a, b) => b.ts - a.ts), got = rest.slice(0, this.page);
    this.local[key] = [...new Map([...(this.local[key] ?? []), ...got].map((m) => [m.id, m])).values()].sort((a, b) => a.ts - b.ts);
    return { state: rest.length > this.page ? "more" : "end", mark: got.length ? mark(got.at(-1)!) : before, got: got.length, asked: true };
  };
  deps(over: Partial<Deps> = {}): Deps {
    return {
      zalo: { account: async () => ({ id: "999", name: "Tôi" }), conversations: async () => this.convs, older: this.older,
        messages: async (k, a, b) => (this.local[k] ?? []).filter((m) => m.ts >= a && m.ts < b), oldest: async (k) => (this.local[k]?.length ? mark([...this.local[k]!].sort((a, b) => a.ts - b.ts)[0]!) : null) },
      store: this.store, settings: DEFAULTS, rules: {}, now: () => this.now, onProgress: () => {}, log: (event, d) => { this.logs.push({ event, ...d }); }, signal: new AbortController().signal, pause: async () => {},
      fetchMedia: async () => { if (!this.mediaOk) throw new MediaError("failed", "lỗi mạng"); return { bytes: new Uint8Array([1, 2, 3]) as Bytes, mime: "image/png" }; }, ...over,
    };
  }
  run(kind: RunKind, o: Options, over: Partial<Deps> = {}) { return backup(this.deps(over), kind, o); }
  info(dir = "g_1__nhom") { return this.store.json<ConversationInfo>(`999/conversations/${dir}/info.json`); }
}

/** Kho liệt kê được mọi file, để thử chuyển kho và chép bản sao */
export class Disk implements ListedStore {
  all_ = new Map<string, { data: Uint8Array; mark: string }>();
  writes: string[] = []; reads: string[] = []; stats: string[] = []; /** Đã liệt kê những thư mục nào */ listed: string[] = [];
  before: (path: string) => void = () => {};
  onRead: (path: string) => void = () => {};
  private n = 0;
  constructor(files: Record<string, string> = {}) { for (const [k, v] of Object.entries(files)) this.set(k, v); }
  set(p: string, d: string | Uint8Array) { this.all_.set(p, { data: typeof d === "string" ? new TextEncoder().encode(d) : d, mark: String(++this.n) }); }
  get(p: string) { const f = this.all_.get(p); return f && new TextDecoder().decode(f.data); }
  async read(p: string) { this.reads.push(p); this.onRead(p); const f = this.all_.get(p); return f?.data.length ? new Blob([f.data as Bytes]) : null; }
  async write(p: string, d: Bytes | string | Blob) { this.before(p); this.writes.push(p); this.set(p, new Uint8Array(await new Blob([d]).arrayBuffer())); }
  async list(dir: string) { const at = dir && `${dir}/`; return [...new Set([...this.all_.keys()].filter((k) => k.startsWith(at)).map((k) => k.slice(at.length).split("/")[0]!))]; }
  async files(dir: string) { this.listed.push(dir); return [...this.all_].filter(([k]) => k.startsWith(`${dir}/`)).map(([path, f]) => ({ path, size: f.data.length, mark: f.mark })); }
  async stat(p: string) { this.stats.push(p); const f = this.all_.get(p); return f ? { path: p, size: f.data.length, mark: f.mark } : null; }
  dump() { return Object.fromEntries([...this.all_].map(([k, f]) => [k, new TextDecoder().decode(f.data)]).sort()); }
}
export class Book implements Ledger {
  rows = new Map<string, Row>();
  async all() { return new Map(this.rows); }
  async put(p: string, r: Row) { this.rows.set(p, { ...r }); }
  async putAll(l: Iterable<[string, Row]>) { for (const [p, r] of l) this.rows.set(p, { ...r }); }
  async clear() { this.rows.clear(); }
}
