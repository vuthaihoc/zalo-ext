/**
 * Gói chữ của tin cũ, mỗi tháng một file nén, để tìm được trong phần cũ mà không phải đọc từng ngày ở nơi cũ.
 * Nằm trong _index nên chỉ có ở kho chính. Mỗi ngày trong gói mang dấu của info.json; ngày nào sau đó đổi thì dấu lệch, và ngày đó đã nằm ở kho chính, nên gói không bao giờ phải sửa theo.
 * Mất hay hỏng gói nào thì lập lại được, xem gather.ts.
 */
import type { Store } from "../storage/store.ts";
import type { Row, Saved } from "./library.ts";

/** bad: ngày này ở nơi cũ không đọc được */
export type PackDays = Record<string, { at: string; rows: Row[]; bad?: true }>;
export interface Pack {
  schema: "khochat/words@1";
  /** Kiểu của các dòng, như Saved.v */
  v: number;
  convs: Record<string, { people: Saved["people"]; days: PackDays }>;
}
/** Tháng nào đã xong với đúng những ngày nào, để lần sau khỏi mở từng gói ra xem */
export interface Shelfmark { schema: "khochat/words@1"; months: Record<string, string> }

export const monthOf = (day: string) => day.slice(0, 7);
export const packPath = (account: string, month: string) => `_index/${account}/chu/${month}.json.gz`;
export const marksPath = (account: string) => `_index/${account}/chu.json`;

const through = (b: Blob, by: CompressionStream | DecompressionStream) => new Response(b.stream().pipeThrough(by as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>));
export const gzip = (text: string) => through(new Blob([text]), new CompressionStream("gzip")).blob();
export const gunzip = (b: Blob) => through(b, new DecompressionStream("gzip")).text();

/** null khi chưa có, hoặc file hỏng: coi như chưa có rồi lập lại */
export async function readPack(store: Store, account: string, month: string): Promise<Pack | null> {
  const b = await store.read(packPath(account, month));
  if (!b) return null;
  try { const p = JSON.parse(await gunzip(b)) as Pack; return p.schema === "khochat/words@1" ? p : null; } catch { return null; }
}
export const writePack = async (store: Store, account: string, month: string, pack: Pack) => store.write(packPath(account, month), await gzip(JSON.stringify(pack)));

/** Đưa các dòng sang danh sách người khác: mỗi dòng chỉ ghi người gửi là số thứ mấy trong danh sách */
export function rehome(rows: Row[], from: Saved["people"], people: Saved["people"], at: Map<string, number>): Row[] {
  const known = new Map<number, number>();
  return rows.map((r) => {
    let i = known.get(r.f);
    if (i === undefined) {
      const [uid, name] = from[r.f] ?? ["", ""], have = at.get(uid);
      if (have === undefined) { i = people.push([uid, name]) - 1; at.set(uid, i); } else { i = have; if (!people[i]![1]) people[i]![1] = name; }
      known.set(r.f, i);
    }
    return i === r.f ? r : { ...r, f: i };
  });
}
