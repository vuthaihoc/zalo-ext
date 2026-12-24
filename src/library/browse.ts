/** Phần tính cho giao diện Thư viện: lọc bằng nút, xem trước, danh sách người, nhóm kết quả. Không đụng tới Chrome hay kho. */
import { addDays } from "../core/day.ts";
import type { Folders } from "../core/types.ts";
import { senderOf, type Archive, type Conv, type Hit, type Row } from "./library.ts";
import type { Query } from "./query.ts";

/** Bộ lọc chọn bằng nút. since, until tính cả hai đầu */
export interface Filters { conv?: string; who?: string; since?: string; until?: string; /** Chỉ tin có người thích, nhiều nhất trước */ liked?: true }

/** Ghép bộ lọc chọn bằng nút với câu người dùng gõ; khoảng ngày thì lấy phần chung. */
export function combine(q: Query, f: Filters): Query {
  const out: Query = { ...q }, since = [q.since, f.since].filter(Boolean).sort().at(-1), until = [q.until, f.until].filter(Boolean).sort()[0];
  if (since) out.since = since;
  if (until) out.until = until;
  if (f.who !== undefined) out.uid = f.who;
  if (f.liked && !q.has.includes("like")) out.has = [...q.has, "like"];
  return out;
}

export const PRESETS: [string, (today: string) => Pick<Filters, "since" | "until">][] = [
  ["Hôm nay", (d) => ({ since: d, until: d })],
  ["7 ngày qua", (d) => ({ since: addDays(d, -6), until: d })],
  ["30 ngày qua", (d) => ({ since: addDays(d, -29), until: d })],
  ["Tháng này", (d) => ({ since: `${d.slice(0, 7)}-01`, until: d })],
  ["Tháng trước", (d) => { const end = addDays(`${d.slice(0, 7)}-01`, -1); return { since: `${end.slice(0, 7)}-01`, until: end }; }],
  ["Năm nay", (d) => ({ since: `${d.slice(0, 4)}-01-01`, until: d })],
];

/** Tin mới nhất của một cuộc, để hiện dưới tên như trong Zalo. */
export function latest(c: Pick<Conv, "days">): Row | null {
  for (const day of [...c.days.keys()].reverse()) { const r = c.days.get(day)!.at(-1); if (r) return r; }
  return null;
}

export interface Person { uid: string; name: string; count: number }
/** Người đã nhắn, nhiều tin nhất trước. Một người có thể đổi tên giữa các nhóm: lấy tên ở nơi họ nhắn nhiều nhất. */
export function peopleIn(convs: Pick<Conv, "days" | "people">[]): Person[] {
  const all = new Map<string, Person & { best: number }>();
  for (const c of convs) {
    const n = new Array<number>(c.people.length).fill(0);
    for (const rows of c.days.values()) for (const r of rows) if (r.k !== "system") n[r.f]!++;
    c.people.forEach(([uid, name], i) => {
      if (!n[i]) return;
      const p = all.get(uid) ?? { uid, name: "", count: 0, best: 0 };
      if (name && n[i]! > p.best) { p.name = name; p.best = n[i]!; }
      p.count += n[i]!;
      all.set(uid, p);
    });
  }
  return [...all.values()].map(({ uid, name, count }) => ({ uid, name: name || uid, count })).sort((a, b) => b.count - a.count);
}

/** Đuôi tệp hoặc tên miền của một kết quả, để lọc nhanh. */
export function facetOf(h: Pick<Hit, "item" | "link">) {
  if (h.link) { try { return new URL(h.link.url).hostname.replace(/^www\./, ""); } catch { return ""; } }
  if (h.item?.kind === "voice") return "thoại";
  return /\.([a-z0-9]{1,6})$/i.exec(h.item?.name ?? h.item?.path ?? "")?.[1]?.toLowerCase() ?? "";
}
/** Những đuôi tệp, tên miền gặp nhiều nhất. Chỉ có một loại thì không cần lọc. */
export function facets(hits: Hit[], max = 8): [string, number][] {
  const n = new Map<string, number>();
  for (const h of hits) { const f = facetOf(h); if (f) n.set(f, (n.get(f) ?? 0) + 1); }
  return n.size < 2 ? [] : [...n].sort((a, b) => b[1] - a[1]).slice(0, max);
}

export type Sort = "recent" | "most" | "name";
/** Cuộc đã ghim trong Zalo đứng đầu khi xếp theo mới nhất, như Zalo. */
export const sorted = (convs: Conv[], by: Sort, pinned?: Set<string>) => (by === "recent" ? (pinned?.size ? [...convs.filter((c) => pinned.has(c.key)), ...convs.filter((c) => !pinned.has(c.key))] : convs) : [...convs].sort((a, b) => (by === "most" ? b.info.totals.messages - a.info.totals.messages : a.name.localeCompare(b.name, "vi"))));

export function overview(a: Pick<Archive, "convs">) {
  const t = { conversations: 0, messages: 0, images: 0, files: 0, from: "", to: "" };
  for (const { info: i } of a.convs) {
    if (!i.totals.messages) continue;
    t.conversations++; t.messages += i.totals.messages; t.images += i.totals.images; t.files += i.totals.files;
    const from = i.oldest?.time.slice(0, 10), to = i.newest?.time.slice(0, 10);
    if (from && (!t.from || from < t.from)) t.from = from;
    if (to && to > t.to) t.to = to;
  }
  return t;
}

/** Nhiều lượt thích nhất trước; bằng nhau thì mới hơn trước. */
export const byLikes = (hits: Hit[]) => [...hits].sort((a, b) => (b.row.r ?? 0) - (a.row.r ?? 0) || b.row.t - a.row.t);

export const ORDERS = { date: "Ngày gửi", size: "Dung lượng", sender: "Người gửi", type: "Loại tệp", likes: "Lượt thích" } as const;
/** Cách xếp danh sách ảnh và video. up: tăng dần */
export interface Order { by: keyof typeof ORDERS; up: boolean }
/** Chiều hợp lý khi vừa chọn: mới nhất, nặng nhất, nhiều nhất trước; chữ thì từ A */
export const startUp = (by: Order["by"]) => by === "sender" || by === "type";
const letters = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });
/** Bằng nhau thì mới hơn trước. Không biết dung lượng thì luôn đứng cuối. */
export function ordered(hits: Hit[], { by, up }: Order): Hit[] {
  const way = up ? 1 : -1, size = (h: Hit) => h.item?.size, newer = (a: Hit, b: Hit) => b.row.t - a.row.t;
  const text = by === "sender" ? new Map(hits.map((h) => [h, senderOf(h)])) : by === "type" ? new Map(hits.map((h) => [h, facetOf(h)])) : null;
  if (text) return [...hits].sort((a, b) => way * letters.compare(text.get(a)!, text.get(b)!) || newer(a, b));
  if (by === "size") return [...hits].sort((a, b) => Number(size(a) === undefined) - Number(size(b) === undefined) || way * ((size(a) ?? 0) - (size(b) ?? 0)) || newer(a, b));
  if (by === "likes") return [...hits].sort((a, b) => way * ((a.row.r ?? 0) - (b.row.r ?? 0)) || newer(a, b));
  return [...hits].sort((a, b) => way * (a.row.t - b.row.t));
}

export interface Label { id: string; name: string; color: string }
/** Các cuộc trò chuyện được xếp thế nào trong Zalo. Chỉ kể những nhãn có cuộc nằm trong kho. */
export function shelve(folders: Folders | null, convs: Pick<Conv, "key">[]) {
  const have = new Set(convs.map((c) => c.key)), only = (list: string[] | null | undefined) => new Set(list?.filter((k) => have.has(k)));
  const labels: (Label & { keys: Set<string> })[] = (folders?.labels ?? []).map((l) => ({ id: l.id, name: l.name, color: /^#[0-9a-f]{3,8}$/i.test(l.color) ? l.color : "", keys: only(l.conversations) })).filter((l) => l.keys.size);
  return { other: only(folders?.other), pinned: only(folders?.pinned), labels, labelsOf: (key: string): Label[] => labels.filter((l) => l.keys.has(key)) };
}
export type Shelves = ReturnType<typeof shelve>;
