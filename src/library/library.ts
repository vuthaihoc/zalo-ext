/**
 * Mục lục của kho đã lưu, để tìm và duyệt. Dựng từ các file ngày, giữ trong bộ nhớ, và cất một bản trong trình duyệt để lần sau chỉ đọc phần đổi.
 * Chỉ đọc kho, không ghi gì vào kho. Tìm bằng cách quét thẳng: 300.000 tin mất chưa tới 0,1 giây nên không cần cơ sở dữ liệu.
 */
import { conversationDirs, foldersPath, TIMEZONE, type ArchiveInfo } from "../engine/archive.ts";
import { avatarsPath } from "../engine/faces.ts";
import { stickersPath } from "../engine/stickers.ts";
import { lanes } from "../core/lanes.ts";
import { fold } from "../core/naming.ts";
import { summary } from "../core/reactions.ts";
import { stickerKey, stickerName } from "../core/stickers.ts";
import type { Avatars, ConversationInfo, DayFile, Folders, Media, MessageType, Stickers } from "../core/types.ts";
import { isAway } from "../storage/reach.ts";
import { exists, readJson, type Store } from "../storage/store.ts";
import { monthOf, readPack, rehome, type Pack } from "./pack.ts";
import type { Query } from "./query.ts";
import { cacheKey, coverOf, partOf, readCovers, readYears, writeYears, yearOf, type Cover } from "./years.ts";

type Shown = Pick<Media, "kind" | "status" | "path" | "name" | "width" | "height" | "size" | "duration">;
/** image: ảnh trong thẻ xem trước, đường dẫn trong kho */
export interface Link { url: string; title?: string; image?: string }
/** Một tin trong mục lục. Tên trường ngắn vì có hàng trăm nghìn dòng. */
export interface Row {
  id: string; t: number; /** Vị trí trong people */ f: number; k: MessageType; s: string;
  /** Bản bỏ dấu của s, chỉ có khi khác s */
  z?: string;
  m?: Shown[]; l?: Link;
  /** Chữ quanh ảnh, đã bỏ dấu */
  c?: string;
  /** Số lượt thả biểu tượng, như số Zalo hiện, và các hình nhiều nhất */
  r?: number; e?: string;
  /** Nhãn dán: khoá trong stickers.json */
  n?: string;
}
/** Bản cất trong trình duyệt của một cuộc trò chuyện trong một năm, xem years.ts */
export interface Saved { v: typeof VERSION; people: [string, string][]; days: Record<string, { at: string; rows: Row[] }> }
export const VERSION = 2;
export interface Cache { get(key: string): Promise<unknown>; put(key: string, value: unknown): Promise<void>; drop?(key: string): Promise<void> }

export interface Conv { dir: string; key: string; info: ConversationInfo; people: [string, string][]; days: Map<string, Row[]>; name: string; type: ConversationInfo["type"]; /** Những năm chưa mở, và vài điều đã biết về chúng. Ngày của những năm này có mặt trong days nhưng không có dòng nào */ asleep?: Map<string, Cover | null> }
export interface Hit { conv: Conv; day: string; row: Row; /** Với ảnh, tệp và link: tin nào có nhiều thì mỗi cái một kết quả */ item?: Shown; link?: Link; /** 0 khớp trực tiếp, 1 chỉ khớp chữ xung quanh */ rank: number }
export interface Loading { done: number; total: number }
export interface Archive { store: Store; account: string; root: string; /** Lúc tạo kho, để không lẫn mục lục của kho khác */ createdAt?: string; /** Những năm mở sẵn với mọi cuộc */ years: Set<string>; timezone: string; convs: Conv[]; byKey: Map<string, Conv>; /** File không đọc được */ broken: string[]; /** Những ngày chưa có chữ để tìm, vì đang nằm ở nơi giữ phần cũ. newest: ngày mới nhất trong số đó */ away?: { days: number; newest: string }; /** Mục Khác, ghim, nhãn trong Zalo. null khi kho chưa có */ folders: Folders | null; avatars: Avatars | null; /** Chữ và hình của nhãn dán */ stickers: Stickers | null }

/** Đổi khi nội dung của ngày đó đổi */
export const stampOf = (d: ConversationInfo["days"][string]) => d.at ?? `${d.messages}/${d.images}/${d.files}`;
const text = (r: Row) => r.z ?? r.s;

/** Các tài khoản có trong kho. */
export async function accountsIn(store: Store) {
  const names = (await store.list("")).filter((n) => /^\d+$/.test(n)), found: string[] = [];
  for (const n of names) if (await exists(store, `${n}/backup.json`)) found.push(n);
  return found;
}

export function rowsOf(file: DayFile, people: [string, string][], at: Map<string, number>): Row[] {
  const who = (uid: string) => {
    const name = file.participants[uid]?.self ? "Tôi" : file.participants[uid]?.name ?? "";
    let i = at.get(uid);
    if (i === undefined) { i = people.push([uid, name]) - 1; at.set(uid, i); } else if (name) people[i]![1] = name;
    return i;
  };
  return file.messages.map((m) => {
    const s = [m.text, m.link && !m.text.includes(m.link.url) && [m.link.title, m.link.description, m.link.url].filter(Boolean).join(" · "), m.media?.map((x) => x.name).filter((n) => n && !m.text.includes(n)).join(" ")].filter(Boolean).join("\n");
    const z = fold(s), c = m.context && fold(m.context.text), likes = m.reactions?.length ? summary(m.reactions) : null;
    return {
      id: m.id, t: m.ts, f: who(m.from), k: m.type, s, ...(z !== s && { z }), ...(c && { c }),
      ...(m.media?.length && { m: m.media.map(({ kind, status, path, name, width, height, size, duration }) => ({ kind, status, path, name, width, height, size, duration })) }),
      ...(m.link && { l: { url: m.link.url, title: m.link.title, ...(m.link.image && { image: m.link.image }) } }),
      ...(likes && { r: likes.total, e: likes.icons }),
      ...(m.sticker && { n: stickerKey(m.sticker) }),
    };
  });
}

/** Bản 1 chưa ghi mã nhãn dán: chỉ bỏ những ngày có nhãn dán để đọc lại, khỏi đọc lại cả kho */
export function upgrade(kept: Omit<Saved, "v"> & { v: number }): Saved | null {
  if (kept.v === VERSION) return kept as Saved;
  return kept.v === 1 ? { ...kept, v: VERSION, days: Object.fromEntries(Object.entries(kept.days).filter(([, d]) => !d.rows.some((r) => r.k === "sticker"))) } : null;
}

/** Ngày có tin mà chữ chưa có trong máy: nằm ở nơi giữ phần cũ, và chưa có trong gói nào */
const WAITING: Row[] = [];
/** Ngày thuộc năm chưa mở: đọc được, chỉ là chưa cần tới */
const ASLEEP: Row[] = [];
function waiting(convs: Conv[]): Pick<Archive, "away"> {
  let days = 0, newest = "";
  for (const c of convs) for (const [day, rows] of c.days) if (rows === WAITING) { days++; if (day > newest) newest = day; }
  return { away: days ? { days, newest } : undefined };
}
/** Mở sẵn tới chừng này tin, khoảng 100 MB bộ nhớ. Kho nhỏ hơn thì mở hết như thường */
const BUDGET = 200_000;
/** Mở sẵn những năm nào: năm mới nhất, rồi lùi dần tới khi đủ nhiều */
function recent(infos: ConversationInfo[], budget: number) {
  const n = new Map<string, number>(), out = new Set<string>();
  for (const i of infos) for (const [day, d] of Object.entries(i.days)) n.set(yearOf(day), (n.get(yearOf(day)) ?? 0) + d.messages);
  let sum = 0;
  for (const y of [...n.keys()].sort().reverse()) { sum += n.get(y)!; if (out.size && sum > budget) break; out.add(y); }
  return out;
}
/** Năm cuối của cuộc này luôn mở, để có tin mới nhất hiện dưới tên */
const lastYear = (i: ConversationInfo) => Object.keys(i.days).reduce((a, d) => (yearOf(d) > a ? yearOf(d) : a), "");

/** Lấy từ gói chữ những ngày đang cần của một cuộc. Trả về ngày nào không đọc được ở nơi cũ */
function take(pack: Pack, key: string, want: Iterable<string>, info: ConversationInfo, people: Saved["people"], at: Map<string, number>, put: (day: string, rows: Row[]) => void) {
  const mine = pack.convs[key], kept = mine && upgrade({ v: pack.v, ...mine }), bad: string[] = [];
  if (kept) for (const day of want) {
    const d = (kept.days as Pack["convs"][string]["days"])[day];
    if (d?.at !== stampOf(info.days[day]!)) continue;
    if (d.bad) bad.push(day); else put(day, rehome(d.rows, kept.people, people, at));
  }
  return bad;
}

/** Mở một cuộc: cần những năm nào. had là bản đang mở, ngày nào không đổi thì dùng lại */
interface Ask { info: ConversationInfo; key: string; dir: string; wanted: (year: string) => boolean; had?: Conv }
/** Một cuộc đang mở dở: đã biết cần những ngày nào, chưa đọc hết */
interface Opening extends Ask { path: string; base: string; people: Saved["people"]; at: Map<string, number>; rows: Map<string, Row[]>; asleep: NonNullable<Conv["asleep"]>; /** Trình duyệt chưa có, hoặc có bản cũ */ stale: string[]; /** Trong số đó, những ngày nằm ở nơi giữ phần cũ */ old: Set<string>; bad: Set<string> }
async function load(x: Pick<Archive, "store" | "account" | "createdAt">, cache: Cache, asks: Ask[], tick: () => void): Promise<{ convs: Conv[]; broken: string[] }> {
  const { store, account } = x, broken: string[] = [], opening: Opening[] = [], convs: Conv[] = [];
  await lanes(12, asks, async (ask) => {
    const { info: i, dir, had } = ask, people = (had?.people ?? []).map(([uid, name]): [string, string] => [uid, name]), at = new Map(people.map(([uid], n) => [uid, n]));
    const o: Opening = { ...ask, path: `${account}/conversations/${dir}`, base: cacheKey(account, x.createdAt, dir), people, at, rows: new Map(), asleep: new Map(), stale: [], old: new Set(), bad: new Set() }, want: string[] = [];
    for (const [day, d] of Object.entries(i.days)) {
      const y = yearOf(day), rows = had?.days.get(day), was = had?.info.days[day];
      if (!ask.wanted(y)) o.asleep.set(y, null);
      else if (rows && rows !== WAITING && rows !== ASLEEP && was && stampOf(was) === stampOf(d)) o.rows.set(day, rows);
      else want.push(day);
    }
    if (want.length) {
      const parts = await readYears(cache, o.base, new Set(want.map(yearOf))).catch(() => new Map<string, Saved>());
      for (const day of want) { const part = parts.get(yearOf(day)), have = part?.days[day]; if (have?.at === stampOf(i.days[day]!)) o.rows.set(day, rehome(have.rows, part!.people, people, at)); else o.stale.push(day); }
      o.stale.sort();
      if (o.stale.length) o.old = (await store.oldDays?.(o.path, o.stale)) ?? o.old;
    }
    if (o.asleep.size) { const covers = await readCovers(cache, o.base).catch(() => null); for (const y of o.asleep.keys()) o.asleep.set(y, covers?.[y] ?? had?.asleep?.get(y) ?? null); }
    opening.push(o);
  });

  // Ngày cũ nằm ở nơi khác thì lấy chữ từ gói theo tháng, không đọc từng ngày. Gói chưa có thì để đó, gather.ts lập dần ở nền
  const months = [...new Set(opening.flatMap((o) => [...o.old].map(monthOf)))].sort().reverse();
  await lanes(4, months, async (month) => {
    const pack = await readPack(store, account, month).catch(() => null);
    if (pack) for (const o of opening) for (const day of take(pack, o.key, [...o.old].filter((d) => monthOf(d) === month), o.info, o.people, o.at, (day, rows) => void o.rows.set(day, rows))) o.bad.add(day);
  });

  await lanes(12, opening, async (o) => {
    const { info: i, key, dir, had, rows, asleep, people, at } = o, wait = new Set<string>(), failed = new Set<string>();
    for (const day of o.bad) broken.push(`${dir}/${day}.json`);
    await lanes(8, o.stale.filter((d) => !rows.has(d) && !o.bad.has(d)), async (day) => {
      if (o.old.has(day)) return void wait.add(day);
      try {
        const f = await readJson<DayFile>(store, `${o.path}/${yearOf(day)}/${day}.json`);
        if (f) rows.set(day, rowsOf(f, people, at));
      } catch (e) {
        if (isAway(e)) wait.add(day); else { failed.add(yearOf(day)); broken.push(`${dir}/${day}.json`); }
      }
    });
    // Năm nào vừa đọc thêm được gì thì cất lại cả năm đó
    const fresh = new Set(o.stale.filter((d) => rows.has(d)).map(yearOf)), parts = new Map([...fresh].filter((y) => !failed.has(y)).map((y) => [y, partOf([...rows].filter(([d]) => yearOf(d) === y).map(([d, r]) => [d, stampOf(i.days[d]!), r]), people)]));
    await writeYears(cache, o.base, parts).catch(() => {}); // hết chỗ thì lần sau đọc lại, không sao
    // Ngày chưa có chữ vẫn có mặt, chỉ là chưa có dòng nào: vẫn thấy trong lịch, bấm vào thì đọc thẳng ngày đó
    const days = new Map(Object.keys(i.days).sort().flatMap((d): [string, Row[]][] => { const r = rows.get(d) ?? (asleep.has(yearOf(d)) ? ASLEEP : wait.has(d) ? WAITING : null); return r ? [[d, r]] : []; }));
    convs.push(had && !o.stale.length && had.days.size === days.size && [...days].every(([d, r]) => had.days.get(d) === r) ? { ...had, info: i, name: i.name, asleep } : { dir, key, info: i, people, name: i.name, type: i.type, days, asleep });
    tick();
  });
  return { convs, broken };
}

/** Mở kho của một tài khoản. `before` là bản đang mở, để sau một lượt backup chỉ đọc phần mới. budget: mở sẵn nhiều nhất chừng này tin */
export async function openArchive(store: Store, account: string, cache: Cache, onStep: (l: Loading) => void, before?: Archive, budget = BUDGET): Promise<Archive> {
  const root = `${account}/`, [info, folders, avatars, stickers] = await Promise.all([readJson<ArchiveInfo>(store, `${root}backup.json`), readJson<Folders>(store, foldersPath(root)).catch(() => null), readJson<Avatars>(store, avatarsPath(root)).catch(() => null), readJson<Stickers>(store, stickersPath(root)).catch(() => null)]);
  const missed: string[] = [], found: Pick<Ask, "info" | "key" | "dir">[] = [], dirs = [...(await conversationDirs(store, root)).entries()], step: Loading = { done: 0, total: dirs.length };
  const tick = () => { step.done++; onStep({ ...step }); };
  onStep(step);
  await store.peek?.(dirs.map(([, dir]) => `${root}conversations/${dir}`));
  await lanes(12, dirs, async ([key, dir]) => {
    try {
      const i = await readJson<ConversationInfo>(store, `${root}conversations/${dir}/info.json`);
      if (i) return void found.push({ info: i, key, dir });
    } catch { missed.push(`${dir}/info.json`); }
    tick();
  });
  const years = recent(found.map((f) => f.info), budget), createdAt = info?.createdAt;
  const { convs, broken } = await load({ store, account, createdAt }, cache, found.map((f): Ask => {
    const had = before?.byKey.get(f.key), last = lastYear(f.info), open = new Set(had && [...had.days.keys()].map(yearOf).filter((y) => !had.asleep?.has(y)));
    return { ...f, had, wanted: (y) => years.has(y) || y === last || open.has(y) };
  }), tick);
  convs.sort(byNewest);
  return { store, account, root, createdAt, years, timezone: info?.timezone ?? TIMEZONE, convs, byKey: new Map(convs.map((c) => [c.key, c])), broken: [...missed, ...broken], ...waiting(convs), folders, avatars, stickers };
}

/** Cần những năm nào của những cuộc nào */
export type Needed = (c: Conv, year: string) => boolean;
/** Năm mới nhất đang cần mà chưa mở */
export function hungry(a: Archive, need: Needed): string | undefined {
  let newest: string | undefined;
  for (const c of a.convs) for (const y of c.asleep?.keys() ?? []) if ((!newest || y > newest) && need(c, y)) newest = y;
  return newest;
}
const swap = (a: Archive, changed: Map<string, Conv>, broken = a.broken): Archive => { const convs = a.convs.map((c) => changed.get(c.key) ?? c); return { ...a, broken, convs, byKey: new Map(convs.map((c) => [c.key, c])), ...waiting(convs) }; };
/** Đọc thêm những năm đang cần vào bộ nhớ. Không đổi gì trên bản cũ. */
export async function wake(a: Archive, cache: Cache, need: Needed): Promise<Archive> {
  const asks = a.convs.filter((c) => [...(c.asleep?.keys() ?? [])].some((y) => need(c, y))).map((c): Ask => ({ info: c.info, key: c.key, dir: c.dir, had: c, wanted: (y) => !c.asleep?.has(y) || need(c, y) }));
  if (!asks.length) return a;
  const { convs, broken } = await load(a, cache, asks, () => {});
  return swap(a, new Map(convs.map((c) => [c.key, c])), [...new Set([...a.broken, ...broken])]);
}
/** Bỏ khỏi bộ nhớ những năm không mở sẵn mà cũng không còn cần. Trong trình duyệt vẫn còn nên mở lại rất nhanh. */
export function doze(a: Archive, need: Needed): Archive {
  const changed = new Map<string, Conv>();
  for (const c of a.convs) {
    const last = lastYear(c.info), idle = new Set([...c.days.keys()].map(yearOf).filter((y) => !a.years.has(y) && y !== last && !c.asleep?.has(y) && !need(c, y)));
    if (!idle.size) continue;
    const asleep = new Map(c.asleep);
    for (const y of idle) asleep.set(y, coverOf([...c.days].filter(([d]) => yearOf(d) === y).map(([, r]) => r), c.people));
    changed.set(c.key, { ...c, asleep, days: new Map([...c.days].map(([d, r]) => [d, idle.has(yearOf(d)) ? ASLEEP : r])) });
  }
  return changed.size ? swap(a, changed) : a;
}

/** Vừa có thêm gói chữ của mấy tháng này: điền vào những ngày đang thiếu. Không đổi gì trên bản cũ. */
export async function addWords(a: Archive, months: string[]): Promise<Archive> {
  const changed = new Map<string, Conv>(), broken = [...a.broken];
  for (const month of new Set(months)) {
    const pack = await readPack(a.store, a.account, month).catch(() => null);
    if (pack) for (const c of a.convs) {
      const now = changed.get(c.key) ?? c, want = [...now.days].filter(([d, rows]) => rows === WAITING && monthOf(d) === month).map(([d]) => d);
      if (!want.length || !pack.convs[c.key]) continue;
      const people = now.people.map(([uid, name]): [string, string] => [uid, name]), days = new Map(now.days);
      const bad = take(pack, c.key, want, now.info, people, new Map(people.map(([uid], n) => [uid, n])), (day, rows) => void days.set(day, rows));
      for (const day of bad) { days.delete(day); broken.push(`${c.dir}/${day}.json`); }
      changed.set(c.key, { ...now, people, days });
    }
  }
  return changed.size ? swap(a, changed, broken) : a;
}

/** Giống hệt thì giữ đối tượng cũ, để giao diện không phải vẽ lại */
const fresher = <T>(old: T | null, next: T | null) => (!next || JSON.stringify(old) === JSON.stringify(next) ? old : next);
/**
 * Đọc lại đúng những cuộc vừa có gì mới, giữ nguyên phần còn lại đang có trong bộ nhớ. Không đổi gì trên bản cũ.
 * around: đọc lại cả cách xếp và ảnh đại diện. Không cất vào trình duyệt: lần mở sau tự đọc bù mấy ngày này.
 */
export async function refreshArchive(a: Archive, dirs: string[], around: boolean): Promise<Archive> {
  const changed = new Map<string, Conv>();
  await lanes(8, dirs, async (dir) => {
    const key = dir.split("__")[0]!, old = a.byKey.get(key), path = `${a.root}conversations/${dir}`;
    const info = await readJson<ConversationInfo>(a.store, `${path}/info.json`).catch(() => null);
    if (!info) return; // lượt mở sau đọc lại
    const people = (old?.people ?? []).map(([uid, name]): [string, string] => [uid, name]), at = new Map(people.map(([uid], n) => [uid, n])), days = new Map(old?.days), had = old?.info.days ?? {};
    const stamps = { ...info.days };
    await lanes(8, Object.keys(info.days).filter((d) => !had[d] || stampOf(had[d]) !== stampOf(info.days[d]!)).sort(), async (day) => {
      if (old?.asleep?.has(yearOf(day))) return void days.set(day, ASLEEP); // lúc mở năm đó ra sẽ đọc
      const f = await readJson<DayFile>(a.store, `${path}/${day.slice(0, 4)}/${day}.json`).catch(() => null);
      if (f) days.set(day, rowsOf(f, people, at));
      // Chưa đọc được thì giữ dấu cũ, để lần sau biết là còn phải đọc
      else if (had[day]) stamps[day] = had[day]; else delete stamps[day];
    });
    changed.set(key, { dir, key, info: { ...info, days: stamps }, people, name: info.name, type: info.type, days: new Map([...days].sort(([x], [y]) => (x < y ? -1 : 1))), asleep: old?.asleep });
  });
  const [folders, avatars, stickers] = around ? await Promise.all([readJson<Folders>(a.store, foldersPath(a.root)).catch(() => null), readJson<Avatars>(a.store, avatarsPath(a.root)).catch(() => null), readJson<Stickers>(a.store, stickersPath(a.root)).catch(() => null)]) : [null, null, null];
  const next = { folders: fresher(a.folders, folders), avatars: fresher(a.avatars, avatars), stickers: fresher(a.stickers, stickers) };
  if (!changed.size && next.folders === a.folders && next.avatars === a.avatars && next.stickers === a.stickers) return a;
  const convs = changed.size ? [...a.convs.filter((c) => !changed.has(c.key)), ...changed.values()].sort(byNewest) : a.convs;
  return { ...a, ...next, convs, byKey: changed.size ? new Map(convs.map((c) => [c.key, c])) : a.byKey, ...(changed.size && waiting(convs)) };
}
const byNewest = (a: Conv, b: Conv) => (b.info.newest?.time ?? "").localeCompare(a.info.newest?.time ?? "");

/** images gồm cả video, files gồm cả tin nhắn thoại */
export type Want = "messages" | "images" | "files" | "links";
const SEEN = new Set(["image", "video"]);
/** Mọi đường dẫn trong một tin, kể cả gõ thẳng trong câu. Dấu câu dính ở cuối không tính. */
export function linksOf(r: Pick<Row, "s" | "l">) {
  const all = new Map<string, Link>();
  if (r.l) all.set(r.l.url, r.l);
  if (r.s.includes("://")) for (const [m] of r.s.matchAll(/https?:\/\/[^\s<>"]+/g)) { const url = m.replace(/[.,;:!?'\])}]+$/, ""); if (!all.has(url)) all.set(url, { url }); }
  return [...all.values()];
}
/** Tìm trong cả kho, hoặc một cuộc. Mới nhất trước; với ảnh thì khớp chú thích trước, khớp chữ xung quanh sau. */
export function search(archive: Archive, want: Want, q: Query, only?: string): Hit[] {
  const out: Hit[] = [], named = new Map(Object.entries(archive.stickers?.stickers ?? {}).map(([key, s]) => [key, fold(stickerName(s))]));
  for (const conv of archive.convs) {
    if (only && conv.key !== only) continue;
    const place = fold(conv.name);
    if (!q.in.every((w) => place.includes(w))) continue;
    const names = conv.people.map(([, n]) => fold(n));
    const one = q.uid === undefined ? null : conv.people.findIndex(([uid]) => uid === q.uid);
    if (one === -1) continue;
    const sender = q.from.length ? names.map((n) => q.from.some((w) => n.includes(w))) : null;
    if (sender && !sender.includes(true)) continue;
    for (const [day, rows] of conv.days) {
      if ((q.since && day < q.since) || (q.until && day > q.until)) continue;
      for (const row of rows) {
        if ((sender && !sender[row.f]) || (one !== null && row.f !== one)) continue;
        if (q.has.length && !q.has.every((h) => (h === "like" ? !!row.r : h === "link" ? !!row.l || /https?:\/\//.test(row.s) : row.m?.some((m) => m.kind === h)))) continue;
        if (want === "messages") {
          const s = row.n ? `${text(row)} ${named.get(row.n) ?? ""}` : text(row);
          if (q.words.every((w) => s.includes(w))) out.push({ conv, day, row, rank: 0 });
          continue;
        }
        const items = want === "links" ? [] : row.m?.filter((m) => (want === "images" ? SEEN.has(m.kind) && m.path : !SEEN.has(m.kind))) ?? [];
        const links = want === "links" ? linksOf(row) : [];
        if (!items.length && !links.length) continue;
        let rank = 0;
        if (q.words.length) {
          const s = text(row);
          if (!q.words.every((w) => s.includes(w))) {
            const around = `${s} ${row.c ?? ""} ${names[row.f]} ${place}`;
            if (!q.words.every((w) => around.includes(w))) continue;
            rank = 1;
          }
        }
        for (const item of items) out.push({ conv, day, row, item, rank });
        for (const link of links) out.push({ conv, day, row, link, rank });
      }
    }
  }
  return out.sort((a, b) => a.rank - b.rank || b.row.t - a.row.t);
}

export const senderOf = (h: Pick<Hit, "conv" | "row">) => h.conv.people[h.row.f]?.[1] || h.conv.people[h.row.f]?.[0] || "";
export const dayPath = (a: Pick<Archive, "root">, c: Pick<Conv, "dir">, day: string) => `${a.root}conversations/${c.dir}/${day.slice(0, 4)}/${day}.json`;
/** Số tin của một ngày, kể cả ngày chưa đọc được nội dung vì đang nằm ở bản sao */
export const countIn = (c: Pick<Conv, "info"> & { days: Map<string, { length: number }> }, day: string) => { const d = c.days.get(day); return d ? d.length || c.info.days[day]?.messages || 0 : 0; };
/** Có tin, đã quét nhưng không ai nhắn, hay chưa backup. */
export const dayState = (c: Pick<Conv, "info"> & { days: Map<string, { length: number }> }, day: string): "messages" | "quiet" | "missing" => (countIn(c, day) ? "messages" : c.info.coverage.some((r) => r.from <= day && day <= r.to) ? "quiet" : "missing");
