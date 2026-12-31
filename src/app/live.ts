/**
 * Live mode: cứ vài giây hỏi Zalo xem cuộc nào vừa đổi rồi backup đúng những cuộc đó.
 * Hai nhịp: có Thư viện đang mở thì nhanh, để tin mới hiện ra ngay; chỉ có Zalo đang mở thì chậm, vì chạy cả ngày.
 * Ở đây chỉ có phần quyết định, không đụng tới Chrome, để test được. Chạy trong service worker.
 * Service worker bị tắt giữa chừng thì mất trí nhớ cũng không sao: lần sau so lại với mục lục trong kho là biết còn thiếu gì.
 */
import { addDays, dayOf } from "../core/day.ts";
import type { AppError, ErrorCode } from "../core/errors.ts";
import { resolveRule, savesNothing, type Overrides, type Rule } from "../core/rules.ts";
import type { Account } from "../core/types.ts";
import { TIMEZONE, type ArchiveInfo, type ConversationIndex } from "../engine/archive.ts";
import { keysOf } from "../library/shelf.ts";
import { readJson, type Store } from "../storage/store.ts";
import type { Command, Commands, Last, Reply, Target } from "../zalo/protocol.ts";

/** Thư viện nối vào service worker bằng tên này. Còn nối là còn theo dõi */
export const LIVE_PORT = "live";
/** Trang Zalo nối vào bằng tên này khi người dùng cho tự lưu trong lúc dùng Zalo */
export const STAY_PORT = "stay";
/** Công tắc nằm ở storage.local.live, mặc định bật */
export const isLive = (x: unknown) => x !== false;

/** Đang làm gì, để Thư viện hiện ra. savedAt: lần gần nhất có gì mới được lưu */
/** quiet: Thư viện không theo dõi, nhưng vẫn đang tự lưu theo nhịp chậm */
export type LiveState = { account?: Account; savedAt?: number; quiet?: true } & (
  | { at: "off" | "starting" | "watching" | "saving" | "waiting" }
  /** no-backup: tài khoản này chưa có trong kho */
  | { at: "trouble"; code: ErrorCode | "no-backup"; message: string });

/** Một gói cần lưu. since: khoá của Zalo → đọc từ ngày nào. reacted: cuộc có lượt thích mới, và giờ của lượt mới nhất */
export interface Batch { since: Record<string, string>; reacted: Record<string, number>; /** Lưu cả mục Khác, ghim, nhãn */ order: boolean }
/** busy: đang có lượt khác nên chưa làm gì. Cuộc nào không nằm trong done và again là chưa kịp làm */
export interface BatchResult { busy?: true; done: string[]; again: string[]; blocked: string[]; /** Số cuộc có gì mới được ghi */ saved: number; error?: { code: ErrorCode; message: string } }

export interface Around {
  now(): number;
  /** Không có Thư viện nào đang xem, chỉ tự lưu trong lúc Zalo mở */
  quiet(): boolean;
  /** Đang có lượt backup hoặc chuyển kho */
  busy(): Promise<boolean>;
  /** Tìm nơi Zalo đang mở, không tự mở. wake: được đánh thức tab đang bị Chrome cho ngủ */
  connect(wake: boolean): Promise<Reply<{ target: Target; account: Account }>>;
  ask<C extends Command>(target: Target, cmd: C, args: Commands[C]["args"]): Promise<Reply<Commands[C]["value"]>>;
  place(): Promise<{ id: string; kind: string; need: string; allowed(): Promise<PermissionState>; open(): Store } | null>;
  choices(accountId: string): Promise<{ base: Rule; own: Overrides }>;
  save(target: Target, account: Account, batch: Batch): Promise<BatchResult>;
  show(state: LiveState): void;
}

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/**
 * look: bao lâu xem Zalo một lần. slow: lượt thích và tin bị thu hồi không làm tin cuối đổi nên hỏi riêng, thưa hơn. local, far: nghỉ giữa hai gói, với thư mục trên máy và với kho trên mạng.
 * Mỗi gói là chừng chục lần gọi, và file của ngày hôm đó bị ghi lại cả file, nên nhịp chạy cả ngày phải thưa hơn nhiều.
 */
const PACE = { near: { look: 5 * SECOND, slow: MINUTE, local: 4 * SECOND, far: 10 * SECOND }, quiet: { look: 20 * SECOND, slow: 2 * MINUTE, local: MINUTE, far: 5 * MINUTE } };
/** Kho Zalo lớn thì mỗi lần hỏi lâu hơn. Nghỉ ít nhất gấp chừng này lần thời gian vừa hỏi, để tab Zalo không bị nặng */
const EASE = 50;
/** Tin mình gửi thường xong trong một hai giây. Đợi chừng này rồi mới đọc, kẻo gặp lúc còn đang gửi */
const SENDING = 2 * SECOND;
/** Mỗi gói chừng này cuộc, để chạy bù một danh sách dài thì cuộc mới nhất hiện ra trước */
const CHUNK = 20;
/** Zalo báo có tin mới mà chưa ghi xuống máy thì đợi rồi đọc lại */
const RETRY = [3, 10, 30, 60, 300].map((s) => s * SECOND);
/** Zalo vừa mở thì tin cũ còn về dần, nên sau chừng này đọc lại những cuộc vừa lưu */
const SETTLE = 90 * SECOND;
const MUTE = 10 * MINUTE;
const LOST = new Set<ErrorCode>(["no-zalo", "silent", "login", "account", "consent"]);

interface Seen { sign: string; ts: number; /** Tin cuối là tin mình đang gửi */ sending: boolean }
interface Pending { since: string; ts: number; after: number; tries: number; reacted?: number }

const signOf = (l: Last) => `${l.id}/${l.ts}/${l.state}`;

export class Watcher {
  private link: { target: Target; account: Account } | null = null;
  private home = "";
  private account = "";
  private index: { newest: Map<string, { id: string; day: string }>; at: number; tz: string } | null = null;
  private seen = new Map<string, Seen>();
  private pending = new Map<string, Pending>();
  private muted = new Map<string, number>();
  private reacted: Map<string, number> | null = null;
  private recalled: Set<string> | null = null;
  private linkedAt = 0;
  private early = new Map<string, string>();
  private order = false;
  private slowAt = 0;
  private slowRuns = 0;
  /** Xong gói gần nhất lúc nào. Nhớ lúc xong chứ không nhớ hẹn tới lúc nào, để vừa mở Thư viện là theo được nhịp nhanh */
  private lastAt = -Infinity;
  private wokenAt = -Infinity;
  private fails = 0;
  private failing = "";
  private savedAt: number | undefined;
  private state = "";

  constructor(private readonly around: Around) {}

  /** Xét một lần. Trả về số mili giây nên nghỉ trước lần sau. Không bao giờ ném lỗi. */
  async tick(): Promise<number> {
    try { return await this.step(); } catch (e) {
      const { code = "other", message } = e as Partial<AppError> & Error;
      return this.fail(code, message);
    }
  }

  private get pace() { return this.around.quiet() ? PACE.quiet : PACE.near; }

  private show(s: { at: "starting" | "watching" | "saving" | "waiting" } | { at: "trouble"; code: ErrorCode | "no-backup"; message: string }) {
    const next: LiveState = { ...s, ...(this.link && { account: this.link.account }), ...(this.savedAt && { savedAt: this.savedAt }) }, text = JSON.stringify(next);
    if (text !== this.state) { this.state = text; this.around.show(next); }
  }

  private fail(code: ErrorCode, message: string): number {
    this.fails = code === this.failing ? this.fails + 1 : 1;
    this.failing = code;
    const lost = LOST.has(code);
    if (lost) this.link = null;
    // Trang Zalo đang tải thì chưa đủ thứ để đọc; vài lần liền mới chắc là Zalo đã đổi
    if ((code === "changed" || code === "silent") && this.fails < 4) this.show({ at: "starting" });
    else this.show({ at: "trouble", code, message });
    const { look } = this.pace, quiet = this.around.quiet();
    // Có người đang đợi ở Thư viện thì Zalo vừa mở lại là phải biết ngay; không thì cứ thưa dần
    return (lost && !quiet) || this.fails < 4 ? look : Math.min(quiet ? 5 * MINUTE : MINUTE, look * 2 ** (this.fails - 3));
  }

  private async step(): Promise<number> {
    const { around } = this, now = around.now();
    if (await around.busy()) { this.show({ at: "waiting" }); return 2 * SECOND; }

    const place = await around.place();
    if (!place) return this.fail("no-folder", "Chưa chọn nơi lưu backup.");
    if (place.id !== this.home) { this.home = place.id; this.forget(); }
    if ((await place.allowed()) !== "granted") return this.fail("permission", place.need);

    if (!this.link) {
      const wake = !around.quiet() && now - this.wokenAt > 5 * MINUTE;
      if (wake) this.wokenAt = now;
      const c = await around.connect(wake);
      if (!c.ok) return this.fail(c.code === "retry" ? "silent" : c.code, c.error);
      if (this.account !== c.value.account.id) this.forget();
      this.account = c.value.account.id;
      this.link = c.value;
      this.linkedAt = now;
      this.index = null;
    }
    const { target, account } = this.link, accountId = account.id;
    if (!this.index) {
      const index = await this.readIndex(place.open(), accountId);
      if (!index) { this.show({ at: "trouble", code: "no-backup", message: "Tài khoản này chưa có trong kho. Hãy chạy Backup hôm nay một lần trước." }); return around.quiet() ? 10 * MINUTE : 10 * SECOND; }
      this.index = index;
      // So lại từ đầu với kho: đó là phần chạy bù
      this.seen.clear();
      this.order = true;
      this.slowAt = this.slowRuns = 0;
    }

    const { base, own } = await around.choices(accountId);
    const wanted = (key: string) => !savesNothing(resolveRule(base, keysOf(key).map((k) => own[k]).find(Boolean))) && !((this.muted.get(key) ?? 0) > now);
    const get = async <C extends Command>(cmd: C, args: Commands[C]["args"]) => {
      const r = await around.ask(target, cmd, args);
      if (!r.ok) throw Object.assign(new Error(r.error), { code: r.code === "retry" ? "silent" : r.code });
      return r.value;
    };
    const today = dayOf(now, this.index.tz), floor = addDays(today, -7);

    const asked = around.now(), recent = await get("last", { accountId, since: now - 7 * DAY }), look = Math.max(this.pace.look, EASE * (around.now() - asked));
    for (const l of recent) {
      const before = this.seen.get(l.key), saved = this.index.newest.get(l.key), sign = signOf(l);
      if (before?.sign === sign || !wanted(l.key)) continue;
      this.seen.set(l.key, { sign, ts: l.ts, sending: l.state === "sending" });
      if (!before && saved?.id === l.id && l.state !== "recalled") continue;
      // Tin mới chỉ có thể nằm sau tin cuối đã biết, kể cả khi máy vừa ngủ mấy ngày
      const since = before ? dayOf(Math.min(before.ts, l.ts), this.index.tz) : saved?.day ?? floor;
      this.add(l.key, since < floor ? floor : since > today ? today : since, { ts: l.ts, after: l.state === "sending" ? now + SENDING : now });
    }

    if (now >= this.slowAt) {
      const day = this.slowRuns++ % 10 === 0;
      const reacted = await get("reacted", { accountId });
      for (const [key, ts] of Object.entries(reacted)) {
        if (ts <= (this.reacted ? this.reacted.get(key) ?? 0 : this.index.at - HOUR) || !wanted(key)) continue;
        this.add(key, today, { reacted: ts });
      }
      this.reacted = new Map(Object.entries(reacted).filter(([key]) => wanted(key)));
      const known = this.recalled ?? new Set();
      for (const r of await get("recalled", { accountId, since: now - (day ? DAY : 3 * HOUR) })) {
        if (known.has(r.id) || !wanted(r.key)) continue;
        known.add(r.id);
        this.add(r.key, dayOf(r.ts, this.index.tz), {});
      }
      this.recalled = known;
      this.slowAt = around.now() + Math.max(this.pace.slow, EASE * (around.now() - now));
    }

    if (this.linkedAt && now - this.linkedAt > SETTLE) {
      this.linkedAt = 0;
      for (const [key, since] of this.early) this.add(key, since, {});
      this.early.clear();
    }

    const due = [...this.pending].filter(([key, p]) => p.after <= now && wanted(key)).sort(([, a], [, b]) => b.ts - a.ts);
    const ready = this.lastAt + this.pace[place.kind === "local" ? "local" : "far"];
    if (!due.length || now < ready) {
      this.fails = 0;
      this.show({ at: "watching" });
      const next = due.length ? ready : Math.min(...[...this.pending].flatMap(([key, p]) => (wanted(key) ? [Math.max(p.after, ready)] : [])));
      return Math.max(SECOND / 2, Math.min(look, next - now));
    }
    return this.save(target, account, due.slice(0, CHUNK), due.length > CHUNK);
  }

  private async save(target: Target, account: Account, picked: [string, Pending][], more: boolean): Promise<number> {
    this.show({ at: "saving" });
    // Lấy ra trước: cuộc nào đổi tiếp trong lúc đang ghi thì được thêm lại
    for (const [key] of picked) this.pending.delete(key);
    const back = (key: string, p: Pending, wait = 0) => this.add(key, p.since, { ts: p.ts, after: this.around.now() + wait, tries: p.tries, reacted: p.reacted });
    let r: BatchResult;
    try {
      r = await this.around.save(target, account, { since: Object.fromEntries(picked.map(([k, p]) => [k, p.since])), reacted: Object.fromEntries(picked.flatMap(([k, p]) => (p.reacted ? [[k, p.reacted]] : []))), order: this.order });
    } catch (e) {
      for (const [key, p] of picked) back(key, p);
      throw e;
    }
    const now = this.around.now(), done = new Set(r.done), again = new Set(r.again);
    for (const key of r.blocked) { this.muted.set(key, now + MUTE); this.seen.delete(key); }
    for (const [key, p] of picked) {
      if (r.blocked.includes(key)) continue;
      if (this.linkedAt && done.has(key)) this.early.set(key, p.since);
      // Zalo có thể không báo lại là đã gửi xong, nên còn "đang gửi" thì cũng đọc lại
      if (again.has(key) || (done.has(key) && this.seen.get(key)?.sending)) { const wait = RETRY[p.tries]; if (wait) back(key, { ...p, tries: p.tries + 1 }, wait); }
      else if (!done.has(key)) back(key, p);
    }
    if (r.saved) this.savedAt = now;
    if (r.busy) { this.show({ at: "waiting" }); return 2 * SECOND; }
    if (r.error) return this.fail(r.error.code, r.error.message);
    this.fails = 0;
    this.order = false;
    this.lastAt = more ? -Infinity : now;
    if (more) return 0;
    this.show({ at: "watching" });
    return Math.min(this.pace.local, this.pace.look);
  }

  private add(key: string, since: string, { ts = 0, after = 0, tries = 0, reacted }: { ts?: number; after?: number; tries?: number; reacted?: number }) {
    const old = this.pending.get(key); // nhắn liền nhiều tin thì tin sau không được đẩy lùi tin trước
    this.pending.set(key, {
      since: old && old.since < since ? old.since : since, ts: Math.max(old?.ts ?? 0, ts),
      after: old ? Math.min(old.after, after) : after, tries, ...((reacted ?? old?.reacted) && { reacted: Math.max(reacted ?? 0, old?.reacted ?? 0) }),
    });
  }

  /** Sang kho khác hoặc tài khoản khác: những gì đang nhớ không còn đúng */
  private forget() {
    this.index = null; this.reacted = this.recalled = null; this.savedAt = undefined; this.lastAt = -Infinity;
    for (const m of [this.seen, this.pending, this.muted, this.early]) m.clear();
  }

  private async readIndex(store: Store, accountId: string) {
    const [archive, list] = await Promise.all([readJson<ArchiveInfo>(store, `${accountId}/backup.json`), readJson<ConversationIndex>(store, `${accountId}/conversations.json`)]);
    if (!archive) return null;
    const newest = new Map((list?.conversations ?? []).flatMap((c) => (c.newest ? [[c.type === "group" ? `g${c.id}` : c.id, { id: c.newest.id, day: c.newest.time.slice(0, 10) }] as const] : [])));
    return { newest, at: Date.parse(list?.updatedAt ?? "") || 0, tz: archive.timezone ?? TIMEZONE };
  }
}
