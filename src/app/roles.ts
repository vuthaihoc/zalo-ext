/** Chọn một nơi làm kho chính hay bản sao thì phải làm gì, tuỳ nơi đó đang có gì. Chỉ xem, không đổi gì; việc làm thật nằm ở engine/shift.ts. */
import { messageOf } from "../core/errors.ts";
import { holdsOld, sameArchive } from "../engine/leave.ts";
import { accountsOf } from "../engine/move.ts";
import { inside, placeOf, tooClose, type Around, type Conn } from "../storage/place.ts";
import { loadBeyond, type Beyond } from "../storage/reach.ts";
import type { ListedStore } from "../storage/store.ts";

type Open = (c: Conn) => ListedStore;
const byDefault: Open = (c) => placeOf(c.spot).open();
const idOf = (c: Conn) => placeOf(c.spot).id, labelOf = (c: Conn) => placeOf(c.spot).label;

export type AsMain =
  /** Dùng luôn: chưa có kho chính, hoặc kho chính còn trống */
  | { way: "now" }
  /** Đang là bản sao. thin: kho chính cũ chỉ giữ phần mới nên không ở lại làm bản sao */
  | { way: "swap"; thin: boolean }
  /** same: ở đó đã có backup của cùng tài khoản nên sẽ gộp. leave: để nguyên tin cũ thì chúng nằm ở nơi nào, null là không để lại được. second: nơi làm bản sao sau khi đổi */
  | { way: "ask"; same: boolean; leave: Conn | null; second: Conn | null; /** Tin cũ được chép ra từ nơi này */ from: Conn }
  /** Không vào được kho chính cũ, nên chỉ có thể dùng luôn nơi mới */
  | { way: "only"; lost: string }
  | { way: "no"; why: string };
export type AsCopy =
  | { way: "now"; /** Kho chính cần ghi lại địa chỉ mới của nơi giữ phần cũ */ point: boolean }
  /** Đang có bản sao khác */
  | { way: "replace"; point: boolean }
  /** from đang giữ thứ kho chính không có: chép phần đó sang trước rồi mới thay. some: nơi mới cũng có phần cũ rồi, chỉ chép phần còn thiếu */
  | { way: "chain"; from: Conn; what: Beyond; some: boolean }
  | { way: "no"; why: string };

/** Kho chính cũ ở lại làm bản sao được không. Vừa bật mã hoá thì không giữ bản thường trên mạng, vì như vậy vẫn còn nguyên một bản đọc được */
export const mayStay = async (old: Conn, next: Conn) => !(next.spot.seal && !old.spot.seal && old.spot.kind !== "local") && !(await tooClose(old, next));
/** Nằm lọt trong phần dữ liệu của kho kia */
const buried = async (a: Conn, b: Conn) => { for (const p of [await inside(a.spot, b.spot), await inside(b.spot, a.spot)]) if (p && /^(\d+|_logs|_index)(\/|$)/.test(p)) return true; return false; };
/** Phần cũ của nơi này nằm ở một nơi thứ ba thì phải lấy về trước đã */
const elsewhere = (c: Conn, b: Beyond, ok: (Conn | null)[]) => (b.where && !ok.some((x) => x && idOf(x) === b.where!.id) ? `Phần cũ của ${labelOf(c)} đang nằm ở ${b.where.label}. Nối nơi đó rồi chép sang đây trước.` : null);
const sight = <T>(p: Promise<T>) => p.then((value) => ({ value, lost: null }), (e: unknown) => ({ value: null, lost: messageOf(e) }));

export async function asMain({ main, copy }: Around, to: Conn, open: Open = byDefault): Promise<AsMain> {
  if (!main || main.id === to.id) return { way: "now" };
  const theirs = await loadBeyond(open(to)), old = await sight(Promise.all([loadBeyond(open(main)), accountsOf(open(main))]));
  const far = elsewhere(to, theirs, [main, copy]);
  if (copy?.id === to.id) {
    if (far) return { way: "no", why: far };
    return old.value ? { way: "swap", thin: !!old.value[0].where } : { way: "only", lost: old.lost! };
  }
  if (copy && (await tooClose(copy, to))) return { way: "no", why: `Nằm chung chỗ với bản sao ở ${labelOf(copy)}. Gỡ vai trò bản sao trước đã.` };
  if (await buried(main, to)) return { way: "no", why: "Nằm lọt trong phần dữ liệu của kho chính." };
  if (!old.value) return { way: "only", lost: old.lost! };
  const [beyond, accounts] = old.value;
  if (!accounts.length && !beyond.where) return { way: "now" };
  if (far) return { way: "no", why: far };
  if (beyond.where && (!copy || idOf(copy) !== beyond.where.id)) return { way: "no", why: `Kho chính đang để phần cũ ở ${beyond.where.label}. Đặt nơi đó làm bản sao trước đã.` };
  const second = copy ?? ((await mayStay(main, to)) ? main : null), there = await accountsOf(open(to));
  return { way: "ask", same: there.some((a) => accounts.includes(a)), leave: second, second, from: copy && (beyond.where || theirs.where?.id === idOf(copy)) ? copy : main };
}

export async function asCopy({ list, main, copy }: Around, to: Conn, open: Open = byDefault): Promise<AsCopy> {
  if (!main) return { way: "no", why: "Chọn kho chính trước đã." };
  if (await tooClose(main, to)) return { way: "no", why: "Nằm chung chỗ với kho chính, nên hỏng một là mất cả hai." };
  const old = await sight(loadBeyond(open(main)));
  if (!old.value) return { way: "no", why: `Chưa đọc được kho chính: ${old.lost}` };
  const far = elsewhere(to, await loadBeyond(open(to)), [main, copy]), { where } = old.value;
  if (far) return { way: "no", why: far };
  const way = copy && copy.id !== to.id ? "replace" as const : "now" as const;
  if (!where) return { way, point: false };
  // Hai thư mục khác nhau vẫn có thể trùng tên, nên trùng mã thì chưa chắc là đúng nơi đó
  const same = list.filter((c) => c.id !== main.id && idOf(c) === where.id), from = same.find((c) => c.id === copy?.id) ?? same.find((c) => c.id !== to.id) ?? same[0];
  const what = old.value, alike = (c: Conn) => sameArchive(open(main), open(c), what);
  if (from?.id === to.id) return { way, point: idOf(to) !== where.id };
  // Nơi đang giữ còn vào được thì luôn chép từ đó sang: nơi mới có khi là bản chép từ lâu, xem thử vài ngày không biết chắc là đủ
  const there = !!from && !!(await sight(alike(from))).value;
  if (!there && (await holdsOld(open(main), open(to), what))) return { way, point: idOf(to) !== where.id };
  return from ? { way: "chain", from, what, some: await alike(to) } : { way: "no", why: `Kho chính đang để phần cũ ở ${where.label}. Nối nơi đó rồi đặt làm bản sao.` };
}

/** Gỡ một nơi, hoặc thôi cho nó làm bản sao: lý do không được, null là được */
export async function mustKeep({ main, copy }: Around, c: Conn, open: Open = byDefault): Promise<string | null> {
  if (main?.id === c.id) return "Đây là kho chính. Đặt nơi khác làm kho chính trước đã.";
  if (copy?.id !== c.id || !main) return null;
  const old = await sight(loadBeyond(open(main)));
  if (!old.value) return `Chưa đọc được kho chính, nên chưa biết nơi này có giữ thứ gì mà kho chính không có. ${old.lost}`;
  return old.value.where ? "Nơi này đang giữ những thứ kho chính không có. Đặt nơi khác làm bản sao, extension sẽ chép phần đó sang trước." : null;
}
/** Chép từ nơi này sang được những nơi nào */
export async function sendTo({ list }: Around, from: Conn): Promise<Conn[]> {
  const out: Conn[] = [];
  for (const c of list) if (c.id !== from.id && !(await buried(from, c)) && (await inside(from.spot, c.spot)) !== "") out.push(c);
  return out;
}
