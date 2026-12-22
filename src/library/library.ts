/**
 * Mục lục của kho đã lưu, để tìm và duyệt. Dựng từ các file ngày, giữ trong bộ nhớ, và cất một bản trong trình duyệt để lần sau chỉ đọc phần đổi.
 * Chỉ đọc kho, không ghi gì vào kho. Tìm bằng cách quét thẳng: 300.000 tin mất chưa tới 0,1 giây nên không cần cơ sở dữ liệu.
 */
import { conversationDirs, TIMEZONE, type ArchiveInfo } from "../engine/archive.ts";
import { fold } from "../core/naming.ts";
import type { ConversationInfo, DayFile, Media, MessageType } from "../core/types.ts";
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
}
/** Bản cất trong trình duyệt của một cuộc trò chuyện */
export interface Saved { v: typeof VERSION; people: [string, string][]; days: Record<string, { at: string; rows: Row[] }> }
const VERSION = 1;
export interface Cache { get(key: string): Promise<unknown>; put(key: string, value: Saved): Promise<void> }

export interface Conv { dir: string; key: string; info: ConversationInfo; people: [string, string][]; days: Map<string, Row[]>; name: string; type: ConversationInfo["type"] }
export interface Hit { conv: Conv; day: string; row: Row; /** Với ảnh và tệp: tin nào có nhiều thì mỗi cái một kết quả */ item?: Shown; /** 0 khớp trực tiếp, 1 chỉ khớp chữ xung quanh */ rank: number }
export interface Loading { done: number; total: number }
export interface Archive { store: Store; account: string; root: string; timezone: string; convs: Conv[]; byKey: Map<string, Conv>; /** File không đọc được */ broken: string[] }

const stampOf = (d: ConversationInfo["days"][string]) => d.at ?? `${d.messages}/${d.images}/${d.files}`;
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
    const z = fold(s), c = m.context && fold(m.context.text);
    return {
      id: m.id, t: m.ts, f: who(m.from), k: m.type, s, ...(z !== s && { z }), ...(c && { c }),
      ...(m.media?.length && { m: m.media.map(({ kind, status, path, name, width, height, size, duration }) => ({ kind, status, path, name, width, height, size, duration })) }),
      ...(m.link && { l: { url: m.link.url, title: m.link.title } }),
    };
  });
}

async function pool<T>(list: T[], size: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => { while (i < list.length) await fn(list[i++]!); }));
}

/** Mở kho của một tài khoản. `before` là bản đang mở, để sau một lượt backup chỉ đọc phần mới. */
export async function openArchive(store: Store, account: string, cache: Cache, onStep: (l: Loading) => void, before?: Archive): Promise<Archive> {
  const root = `${account}/`, info = await readJson<ArchiveInfo>(store, `${root}backup.json`);
  const broken: string[] = [], convs: Conv[] = [];
  const dirs = [...(await conversationDirs(store, root)).entries()], step: Loading = { done: 0, total: dirs.length };
  onStep(step);
  await pool(dirs, 12, async ([key, dir]) => {
    try {
      const path = `${root}conversations/${dir}`, i = await readJson<ConversationInfo>(store, `${path}/info.json`);
      if (i) convs.push(await openConversation(i, key, dir, path));
    } catch { broken.push(`${dir}/info.json`); }
    step.done++;
    onStep({ ...step });
  });

  async function openConversation(i: ConversationInfo, key: string, dir: string, path: string): Promise<Conv> {
    const id = `${account}/${info?.createdAt ?? ""}/${dir}`, old = before?.byKey.get(key);
    const kept = await cache.get(id).catch(() => null) as Saved | null | undefined, usable = kept?.v === VERSION ? kept : null;
    const people: [string, string][] = usable?.people ?? [], at = new Map(people.map(([uid], n) => [uid, n]));
    const next: Saved = { v: VERSION, people, days: {} };
    const stale: string[] = [];
    for (const [day, d] of Object.entries(i.days)) {
      const have = usable?.days[day];
      if (have?.at === stampOf(d)) next.days[day] = have; else stale.push(day);
    }
    let failed = false;
    await pool(stale.sort(), 8, async (day) => {
      try {
        const f = await readJson<DayFile>(store, `${path}/${day.slice(0, 4)}/${day}.json`);
        if (f) next.days[day] = { at: stampOf(i.days[day]!), rows: rowsOf(f, people, at) };
      } catch { failed = true; broken.push(`${dir}/${day}.json`); }
    });
    if (stale.length && !failed) await cache.put(id, next).catch(() => {}); // hết chỗ thì lần sau đọc lại, không sao
    if (old && !stale.length) return { ...old, info: i, name: i.name };
    return { dir, key, info: i, people, name: i.name, type: i.type, days: new Map(Object.keys(next.days).sort().map((d) => [d, next.days[d]!.rows])) };
  }
  convs.sort((a, b) => (b.info.newest?.time ?? "").localeCompare(a.info.newest?.time ?? ""));
  return { store, account, root, timezone: info?.timezone ?? TIMEZONE, convs, byKey: new Map(convs.map((c) => [c.key, c])), broken };
}

export type Want = "messages" | "images" | "files";
/** Tìm trong cả kho, hoặc một cuộc. Mới nhất trước; với ảnh thì khớp chú thích trước, khớp chữ xung quanh sau. */
export function search(archive: Archive, want: Want, q: Query, only?: string): Hit[] {
  const out: Hit[] = [];
  for (const conv of archive.convs) {
    if (only && conv.key !== only) continue;
    const place = fold(conv.name);
    if (!q.in.every((w) => place.includes(w))) continue;
    const names = conv.people.map(([, n]) => fold(n));
    const sender = q.from.length ? names.map((n) => q.from.some((w) => n.includes(w))) : null;
    if (sender && !sender.includes(true)) continue;
    for (const [day, rows] of conv.days) {
      if ((q.since && day < q.since) || (q.until && day > q.until)) continue;
      for (const row of rows) {
        if (sender && !sender[row.f]) continue;
        if (q.has.length && !q.has.every((h) => (h === "link" ? !!row.l || /https?:\/\//.test(row.s) : row.m?.some((m) => m.kind === h)))) continue;
        if (want === "messages") {
          const s = text(row);
          if (q.words.every((w) => s.includes(w))) out.push({ conv, day, row, rank: 0 });
          continue;
        }
        const items = want === "images" ? row.m?.filter((m) => m.kind === "image" && m.path) : row.m?.filter((m) => m.kind !== "image");
        const link = want === "files" && row.l;
        if (!items?.length && !link) continue;
        let rank = 0;
        if (q.words.length) {
          const s = text(row);
          if (!q.words.every((w) => s.includes(w))) {
            const around = `${s} ${row.c ?? ""} ${names[row.f]} ${place}`;
            if (!q.words.every((w) => around.includes(w))) continue;
            rank = 1;
          }
        }
        for (const item of items ?? []) out.push({ conv, day, row, item, rank });
        if (link && !items?.length) out.push({ conv, day, row, rank });
      }
    }
  }
  return out.sort((a, b) => a.rank - b.rank || b.row.t - a.row.t);
}

export const senderOf = (h: Pick<Hit, "conv" | "row">) => h.conv.people[h.row.f]?.[1] || h.conv.people[h.row.f]?.[0] || "";
export const dayPath = (a: Pick<Archive, "root">, c: Pick<Conv, "dir">, day: string) => `${a.root}conversations/${c.dir}/${day.slice(0, 4)}/${day}.json`;
/** Có tin, đã quét nhưng không ai nhắn, hay chưa backup. */
export const dayState = (c: Pick<Conv, "info"> & { days: Map<string, { length: number }> }, day: string): "messages" | "quiet" | "missing" => (c.days.get(day)?.length ? "messages" : c.info.coverage.some((r) => r.from <= day && day <= r.to) ? "quiet" : "missing");
