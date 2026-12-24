/**
 * Mục lục cất trong trình duyệt, mỗi cuộc mỗi năm một phần. Kho nhiều năm thì Thư viện chỉ mở vài năm gần đây, năm nào cần mới lấy phần của năm đó ra.
 * Kèm một tờ bìa ghi mỗi năm có những ai nhắn, để danh sách người vẫn đủ khi năm đó chưa mở.
 */
import { rehome } from "./pack.ts";
import { upgrade, VERSION, type Cache, type Row, type Saved } from "./library.ts";

export const yearOf = (day: string) => day.slice(0, 4);
/** Chỗ cất của một cuộc. Bản trước 0.20 cất cả cuộc ở đúng tên này */
export const cacheKey = (account: string, createdAt: string | undefined, dir: string) => `${account}/${createdAt ?? ""}/${dir}`;
export const yearKey = (base: string, year: string) => `${base}#${year}`;
const coverKey = (base: string) => `${base}#`;

/** Vài điều cần biết về một năm mà không phải mở năm đó ra */
export interface Cover { people: [uid: string, name: string, count: number][]; /** Có tin được thả biểu tượng */ liked?: true }
export type Covers = Record<string, Cover>;

export function coverOf(rows: Iterable<Row[]>, people: Saved["people"]): Cover {
  const n = new Array<number>(people.length).fill(0);
  let liked = false;
  for (const day of rows) for (const r of day) { if (r.k !== "system") n[r.f]!++; if (r.r) liked = true; }
  return { people: people.flatMap(([uid, name], i): Cover["people"] => (n[i] ? [[uid, name, n[i]!]] : [])), ...(liked && { liked: true as const }) };
}
/** Phần của một năm, với danh sách người riêng của năm đó */
export function partOf(days: Iterable<[day: string, at: string, rows: Row[]]>, from: Saved["people"]): Saved {
  const people: Saved["people"] = [], at = new Map<string, number>();
  return { v: VERSION, people, days: Object.fromEntries([...days].map(([day, stamp, rows]) => [day, { at: stamp, rows: rehome(rows, from, people, at) }])) };
}

export const readCovers = async (cache: Cache, base: string) => ((await cache.get(coverKey(base))) as { years: Covers } | undefined)?.years ?? null;
export async function writeYears(cache: Cache, base: string, parts: Map<string, Saved>) {
  if (!parts.size) return;
  const years = { ...(await readCovers(cache, base)) };
  for (const [year, part] of parts) { await cache.put(yearKey(base, year), part); years[year] = coverOf(Object.values(part.days).map((d) => d.rows), part.people); }
  await cache.put(coverKey(base), { years });
}
/** Lấy phần của những năm này. Gặp bản cất kiểu cũ thì chia ra luôn, khỏi phải đọc lại cả kho */
export async function readYears(cache: Cache, base: string, years: Iterable<string>): Promise<Map<string, Saved>> {
  const want = [...years], out = new Map<string, Saved>();
  await Promise.all(want.map(async (y) => { const got = (await cache.get(yearKey(base, y))) as Saved | undefined, usable = got && upgrade(got); if (usable) out.set(y, usable); }));
  if (out.size === want.length || (await readCovers(cache, base))) return out;
  const whole = (await cache.get(base)) as Saved | undefined, usable = whole && upgrade(whole);
  if (!usable) return out;
  const split = new Map<string, [string, string, Row[]][]>();
  for (const [day, d] of Object.entries(usable.days)) { const y = yearOf(day), l = split.get(y); if (l) l.push([day, d.at, d.rows]); else split.set(y, [[day, d.at, d.rows]]); }
  const parts = new Map([...split].map(([y, days]) => [y, partOf(days, usable.people)]));
  await writeYears(cache, base, parts).then(() => cache.drop?.(base)).catch(() => {}); // hết chỗ thì lần sau chia lại
  for (const y of want) { const p = parts.get(y); if (p) out.set(y, p); }
  return out;
}
