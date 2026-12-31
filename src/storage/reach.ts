/**
 * Kho chính cộng với phần cũ nằm ở bản sao. Đổi kho chính thì không phải chép kho cũ về, và ảnh cũ dọn khỏi máy rồi vẫn xem được: file nào kho chính không có thì đọc từ bản sao, còn ghi thì luôn vào kho chính.
 * Phần cũ nằm ở đâu ghi trong _index: noi-luu.json khi đổi kho, da-don.json khi dọn máy. Hai file này chỉ có ở kho chính, không bao giờ được chép sang bản sao. Kho nào không có chúng thì mọi thứ như thường.
 * Ngày nào có tin thì xem info.json của cuộc đó, nên ngày mới tinh không bao giờ phải hỏi bản sao.
 */
import { AppError, type ErrorCode } from "../core/errors.ts";
import type { Bytes, ConversationInfo } from "../core/types.ts";
import { sentOn } from "../core/usage.ts";
import { fullNames } from "../engine/full-names.ts";
import { exists, partOf, readJson, StoreError, writeJson, type FileEntry, type ListedStore, type Store } from "./store.ts";

export const AWAY = "_index/noi-luu.json";
export interface Away {
  schema: "khochat/away@1";
  /** Cho người mở file này ra xem */
  note: string;
  /** Nơi giữ phần cũ. id để biết bản sao đang nối có đúng là nơi đó không */
  where: { id: string; label: string };
  /** Ngày đổi kho: từ hôm đó tin mới nằm ở kho chính */
  since: string;
  /** false khi mới lập được một phần */
  ready: boolean;
  accounts: Record<string, { conversations: number; days: number; messages: number; /** Ngày cũ nhất */ from?: string }>;
}
/** null khi kho này có đủ mọi thứ */
export const loadAway = async (main: Store) => { const a = await readJson<Away>(main, AWAY); return a?.ready ? a : null; };

export const CLEANED = "_index/da-don.json";
/** Ảnh, video, tin thoại và tệp cũ đã dọn khỏi kho chính, xem engine/clean.ts */
export interface Cleaned {
  schema: "khochat/cleaned@1"; note: string;
  where: Away["where"];
  /** Thứ gì gửi trước ngày này mà kho chính không có thì ở bản sao */
  before: string;
  /** Lần dọn gần nhất */
  at: string;
  /** Tổng cộng đã dọn */
  accounts: Record<string, { files: number; bytes: number }>;
  /** Đã chép về đủ, không còn phải đọc nhờ nơi khác */
  back?: true;
}
/** Mọi thứ kho chính không giữ mà nằm ở bản sao. where: nơi đó, null khi kho chính có đủ */
export interface Beyond { away: Away | null; cleaned: Cleaned | null; where: Away["where"] | null }
export async function loadBeyond(main: Store): Promise<Beyond> {
  const [away, was] = await Promise.all([loadAway(main), readJson<Cleaned>(main, CLEANED)]), cleaned = was && !was.back ? was : null;
  return { away, cleaned, where: away?.where ?? cleaned?.where ?? null };
}
/** Kho này vừa nhận đủ mọi thứ từ những nơi có mã trong had. Phần cũ nằm ở một trong số đó thì từ nay kho tự có đủ. Trả về true khi vừa đổi */
export async function fulfil(store: Store, had: string[]): Promise<boolean> {
  const { away, cleaned } = await loadBeyond(store), note = "Phần cũ đã được chép về đủ, kho này không còn phải đọc nhờ nơi khác.", [a, c] = [away, cleaned].map((x) => !!x && had.includes(x.where.id));
  if (a) await writeJson(store, AWAY, { ...away!, ready: false, note } satisfies Away);
  if (c) await writeJson(store, CLEANED, { ...cleaned!, back: true, note } satisfies Cleaned);
  return !!a || !!c;
}
/** Vẫn là phần cũ đó nhưng nay nằm ở nơi khác, hoặc nơi đó đã đổi địa chỉ */
export async function pointTo(store: Store, where: Away["where"]) {
  const { away, cleaned } = await loadBeyond(store);
  if (away) await writeJson(store, AWAY, { ...away, where } satisfies Away);
  if (cleaned) await writeJson(store, CLEANED, { ...cleaned, where } satisfies Cleaned);
}

/** Bản sao đang nối với kho chính */
export interface Copy { id: string; label: string; open(): ListedStore }

/** Phần cũ đang ở nơi khác mà chưa đọc được. Chỉ hỏng những gì cần tới phần đó, không phải cả lượt */
export const isAway = (e: unknown): e is AppError => e instanceof AppError && e.code === "away";
const CUT = new Set<ErrorCode>(["no-folder", "permission", "missing", "network", "key"]);
/** Vừa không vào được thì nghỉ chừng này rồi mới thử lại, để mở Thư viện lúc mất mạng không phải đợi từng ngày một */
const REST = 30_000;
/** Không thấy ảnh thì đọc lại chỉ mục, nhiều nhất chừng này một lần: có thể vừa dọn máy trong lúc Thư viện đang mở */
const AGAIN = 10_000;
const DAY = /^(\d+)\/(conversations\/[^/]+)\/\d{4}\/(\d{4}-\d\d-\d\d)\.(json|md)$/, MEDIA = /^(\d+)\/media\//;

export class Reach implements ListedStore {
  peek?: (dirs: string[]) => Promise<void>;
  private beyond: { at: number; got: Promise<Beyond> } | undefined;
  private old: ListedStore | undefined;
  private infos = new Map<string, Promise<ConversationInfo | null>>();
  /** Những file mà files() vừa báo là nằm ở nơi cũ */
  private listed = new Set<string>();
  private down: { until: number; why: AppError } | null = null;

  constructor(private main: ListedStore, private copy: Copy | null, private now: () => number = Date.now) {
    if (main.peek) this.peek = (dirs) => main.peek!(dirs);
  }

  list(dir: string) { return this.main.list(dir); }
  write(path: string, data: Bytes | string | Blob) { return this.main.write(path, data); }
  async read(path: string) {
    return (await this.main.read(path)) ?? ((await this.elsewhere(path)) ? this.ask((s) => s.read(path)) : null);
  }
  async part(path: string, from: number, to: number) {
    return (await partOf(this.main, path, from, to)) ?? ((await this.elsewhere(path)) ? this.ask((s) => partOf(s, path, from, to)) : null);
  }
  async has(path: string) {
    if (await exists(this.main, path)) return true;
    if (!(await this.elsewhere(path))) return false;
    // Bản Markdown đi cùng file ngày: ngày đó còn ở nơi cũ thì cả hai cùng ở đó
    if (path.endsWith(".md") && DAY.test(path)) return !(await exists(this.main, path.replace(/md$/, "json")));
    try { return await this.ask((s) => exists(s, path)); } catch (e) { if (isAway(e)) return false; throw e; } // ghi thêm một bản nữa cũng không sao
  }
  /** Cả hai nơi, mỗi file một lần. Dùng khi xuất cả kho ra ngoài */
  async files(dir: string): Promise<FileEntry[]> {
    const mine = await fullNames(this.main).files(dir), { away, cleaned } = await this.index();
    if (!away?.accounts[dir] && !cleaned?.accounts[dir]) return mine;
    const have = new Set(mine.map((f) => f.path)), rest = (await this.ask((s) => fullNames(s).files(dir))).filter((f) => !have.has(f.path));
    for (const f of rest) this.listed.add(f.path);
    return [...mine, ...rest];
  }

  async stat(path: string) { return (await this.main.stat(path)) ?? ((await this.elsewhere(path)) ? this.ask((s) => s.stat(path)) : null); }

  async oldDays(dir: string, days: string[]) {
    const old = new Set(days), account = dir.slice(0, dir.indexOf("/"));
    if (!days.length || !(await this.index()).away?.accounts[account]) return new Set<string>();
    // Xem danh sách của từng năm thay vì hỏi từng ngày: kho trên mạng thì mỗi lần hỏi là một lượt gọi
    for (const year of new Set(days.map((d) => d.slice(0, 4)))) for (const name of await this.main.list(`${dir}/${year}`)) if (name.endsWith(".json")) old.delete(name.slice(0, -5));
    return old;
  }

  private index() {
    if (!this.beyond) { const mine = { at: this.now(), got: loadBeyond(this.main) }; this.beyond = mine; mine.got.catch(() => { if (this.beyond === mine) this.beyond = undefined; }); }
    return this.beyond.got;
  }
  /** Kho chính không có file này: nó có nằm ở nơi cũ không? */
  private async elsewhere(path: string) {
    if (this.listed.has(path)) return true;
    const day = DAY.exec(path), account = (day ?? MEDIA.exec(path))?.[1];
    if (!account) return false;
    if (!day) {
      const old = ({ away, cleaned }: Beyond) => !!away?.accounts[account] || (!!cleaned?.accounts[account] && (sentOn(path) ?? "9") < cleaned.before);
      if (old(await this.index())) return true;
      if (this.now() - this.beyond!.at < AGAIN) return false;
      this.beyond = undefined;
      return old(await this.index());
    }
    if (!(await this.index()).away?.accounts[account]) return false;
    const at = `${account}/${day[2]}/info.json`, info = this.infos.get(at) ?? readJson<ConversationInfo>(this.main, at);
    this.infos.set(at, info);
    info.catch(() => this.infos.delete(at));
    return !!(await info)?.days[day[3]!];
  }
  private async ask<T>(fn: (old: ListedStore) => Promise<T>): Promise<T> {
    const where = (await this.index()).where!;
    if (this.copy?.id !== where.id) throw new StoreError("away", `Đang ở ${where.label}, mà nơi đó chưa được nối. Hãy thêm nơi đó làm bản sao.`);
    if (this.down && this.now() < this.down.until) throw this.down.why;
    try {
      const got = await fn((this.old ??= this.copy.open()));
      this.down = null;
      return got;
    } catch (e) {
      if (!(e instanceof AppError) || !CUT.has(e.code)) throw e;
      this.old = undefined; // có thể đã nhớ một kết nối hỏng
      const why = new StoreError("away", `Đang ở ${where.label}, ${e.code === "network" ? "cần có mạng" : `chưa mở được: ${e.message}`}`);
      this.down = { until: this.now() + REST, why };
      throw why;
    }
  }
}
