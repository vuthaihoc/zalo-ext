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
import type { Query } from "./query.ts";

type Shown = Pick<Media, "kind" | "status" | "path" | "name" | "width" | "height" | "size" | "duration">;
/** Một tin trong mục lục. Tên trường ngắn vì có hàng trăm nghìn dòng. */
export interface Row {
  id: string; t: number; /** Vị trí trong people */ f: number; k: MessageType; s: string;
  /** Bản bỏ dấu của s, chỉ có khi khác s */
  z?: string;
  m?: Shown[]; l?: { url: string; title?: string };
  /** Chữ quanh ảnh, đã bỏ dấu */
  c?: string;
  /** Số lượt thả biểu tượng, như số Zalo hiện, và các hình nhiều nhất */
  r?: number; e?: string;
  /** Nhãn dán: khoá trong stickers.json */
  n?: string;
}
/** Bản cất trong trình duyệt của một cuộc trò chuyện */
export interface Saved { v: typeof VERSION; people: [string, string][]; days: Record<string, { at: string; rows: Row[] }> }
const VERSION = 2;
export interface Cache { get(key: string): Promise<unknown>; put(key: string, value: Saved): Promise<void> }

export interface Conv { dir: string; key: string; info: ConversationInfo; people: [string, string][]; days: Map<string, Row[]>; name: string; type: ConversationInfo["type"] }
export interface Hit { conv: Conv; day: string; row: Row; /** Với ảnh, tệp và link: tin nào có nhiều thì mỗi cái một kết quả */ item?: Shown; link?: { url: string; title?: string }; /** 0 khớp trực tiếp, 1 chỉ khớp chữ xung quanh */ rank: number }
export interface Loading { done: number; total: number }
export interface Archive { store: Store; account: string; root: string; timezone: string; convs: Conv[]; byKey: Map<string, Conv>; /** File không đọc được */ broken: string[]; /** Số ngày cũ đang nằm ở bản sao mà lúc mở chưa đọc được, nên chưa tìm được trong đó */ away?: { days: number; why: string }; /** Mục Khác, ghim, nhãn trong Zalo. null khi kho chưa có */ folders: Folders | null; avatars: Avatars | null; /** Chữ và hình của nhãn dán */ stickers: Stickers | null }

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
      ...(m.link && { l: { url: m.link.url, title: m.link.title } }),
      ...(likes && { r: likes.total, e: likes.icons }),
      ...(m.sticker && { n: stickerKey(m.sticker) }),
    };
  });
}

/** Bản 1 chưa ghi mã nhãn dán: chỉ bỏ những ngày có nhãn dán để đọc lại, khỏi đọc lại cả kho */
function upgrade(kept: Omit<Saved, "v"> & { v: number }): Saved | null {
  if (kept.v === VERSION) return kept as Saved;
  return kept.v === 1 ? { ...kept, v: VERSION, days: Object.fromEntries(Object.entries(kept.days).filter(([, d]) => !d.rows.some((r) => r.k === "sticker"))) } : null;
}

/** Mở kho của một tài khoản. `before` là bản đang mở, để sau một lượt backup chỉ đọc phần mới. */
export async function openArchive(store: Store, account: string, cache: Cache, onStep: (l: Loading) => void, before?: Archive): Promise<Archive> {
  const root = `${account}/`, [info, folders, avatars, stickers] = await Promise.all([readJson<ArchiveInfo>(store, `${root}backup.json`), readJson<Folders>(store, foldersPath(root)).catch(() => null), readJson<Avatars>(store, avatarsPath(root)).catch(() => null), readJson<Stickers>(store, stickersPath(root)).catch(() => null)]);
  const broken: string[] = [], convs: Conv[] = [], away = { days: 0, why: "" };
  const dirs = [...(await conversationDirs(store, root)).entries()], step: Loading = { done: 0, total: dirs.length };
  onStep(step);
  await store.peek?.(dirs.map(([, dir]) => `${root}conversations/${dir}`));
  await lanes(12, dirs, async ([key, dir]) => {
    try {
      const path = `${root}conversations/${dir}`, i = await readJson<ConversationInfo>(store, `${path}/info.json`);
      if (i) convs.push(await openConversation(i, key, dir, path));
    } catch { broken.push(`${dir}/info.json`); }
    step.done++;
    onStep({ ...step });
  });

  async function openConversation(i: ConversationInfo, key: string, dir: string, path: string): Promise<Conv> {
    const id = `${account}/${info?.createdAt ?? ""}/${dir}`, old = before?.byKey.get(key);
    const kept = await cache.get(id).catch(() => null) as Saved | null | undefined, usable = kept && upgrade(kept);
    const people: [string, string][] = usable?.people ?? [], at = new Map(people.map(([uid], n) => [uid, n]));
    const next: Saved = { v: VERSION, people, days: {} };
    const stale: string[] = [];
    for (const [day, d] of Object.entries(i.days)) {
      const have = usable?.days[day];
      if (have?.at === stampOf(d)) next.days[day] = have; else stale.push(day);
    }
    const gone: string[] = [];
    let failed = false;
    await lanes(8, stale.sort(), async (day) => {
      try {
        const f = await readJson<DayFile>(store, `${path}/${day.slice(0, 4)}/${day}.json`);
        if (f) next.days[day] = { at: stampOf(i.days[day]!), rows: rowsOf(f, people, at) };
      } catch (e) {
        if (isAway(e)) { gone.push(day); away.days++; away.why = e.message; } else { failed = true; broken.push(`${dir}/${day}.json`); }
      }
    });
    if (stale.length > gone.length && !failed) await cache.put(id, next).catch(() => {}); // hết chỗ thì lần sau đọc lại, không sao
    if (old && !stale.length) return { ...old, info: i, name: i.name };
    // Ngày chưa đọc được vẫn có mặt, chỉ là chưa có dòng nào: vẫn thấy trong lịch, bấm vào thì thử đọc lại
    return { dir, key, info: i, people, name: i.name, type: i.type, days: new Map([...Object.keys(next.days), ...gone].sort().map((d) => [d, next.days[d]?.rows ?? []])) };
  }
  convs.sort(byNewest);
  return { store, account, root, timezone: info?.timezone ?? TIMEZONE, convs, byKey: new Map(convs.map((c) => [c.key, c])), broken, ...(away.days && { away }), folders, avatars, stickers };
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
      const f = await readJson<DayFile>(a.store, `${path}/${day.slice(0, 4)}/${day}.json`).catch(() => null);
      if (f) days.set(day, rowsOf(f, people, at));
      // Chưa đọc được thì giữ dấu cũ, để lần sau biết là còn phải đọc
      else if (had[day]) stamps[day] = had[day]; else delete stamps[day];
    });
    changed.set(key, { dir, key, info: { ...info, days: stamps }, people, name: info.name, type: info.type, days: new Map([...days].sort(([x], [y]) => (x < y ? -1 : 1))) });
  });
  const [folders, avatars, stickers] = around ? await Promise.all([readJson<Folders>(a.store, foldersPath(a.root)).catch(() => null), readJson<Avatars>(a.store, avatarsPath(a.root)).catch(() => null), readJson<Stickers>(a.store, stickersPath(a.root)).catch(() => null)]) : [null, null, null];
  const next = { folders: fresher(a.folders, folders), avatars: fresher(a.avatars, avatars), stickers: fresher(a.stickers, stickers) };
  if (!changed.size && next.folders === a.folders && next.avatars === a.avatars && next.stickers === a.stickers) return a;
  const convs = changed.size ? [...a.convs.filter((c) => !changed.has(c.key)), ...changed.values()].sort(byNewest) : a.convs;
  return { ...a, ...next, convs, byKey: changed.size ? new Map(convs.map((c) => [c.key, c])) : a.byKey };
}
const byNewest = (a: Conv, b: Conv) => (b.info.newest?.time ?? "").localeCompare(a.info.newest?.time ?? "");

/** images gồm cả video, files gồm cả tin nhắn thoại */
export type Want = "messages" | "images" | "files" | "links";
const SEEN = new Set(["image", "video"]);
/** Mọi đường dẫn trong một tin, kể cả gõ thẳng trong câu. Dấu câu dính ở cuối không tính. */
export function linksOf(r: Pick<Row, "s" | "l">) {
  const all = new Map<string, { url: string; title?: string }>();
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
