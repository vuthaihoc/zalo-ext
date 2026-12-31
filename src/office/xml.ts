/** Đọc XML vừa đủ cho file Office. Tên bỏ phần trước dấu hai chấm, vì mỗi phần mềm đặt một kiểu. Không hiểu DTD nên không thể bị bắt nở phình ra. XML bị cắt giữa chừng thì được phần đọc tới đó. */
export interface Node { name: string; at: Record<string, string>; kids: Node[]; text: string }

const bare = (n: string) => n.slice(n.indexOf(":") + 1);
const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const plain = (s: string) => (s.includes("&") ? s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, x, d, n) => { if (n) return NAMED[n] ?? all; const c = x ? parseInt(x, 16) : Number(d); return c <= 0x10ffff ? String.fromCodePoint(c) : ""; }) : s);

export function parseXml(s: string): Node {
  const top: Node = { name: "", at: {}, kids: [], text: "" }, open = [top];
  for (const m of s.matchAll(/<!\[CDATA\[([^]*?)\]\]>|<[!?][^>]*>|<\/[^>]*>|<([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g)) {
    const now = open.at(-1)!;
    if (m[1] !== undefined) now.text += m[1];
    else if (m[4] !== undefined) now.text += plain(m[4]);
    else if (m[2] !== undefined) {
      const x: Node = { name: bare(m[2]), at: {}, kids: [], text: "" };
      for (const a of m[3]!.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) x.at[a[1]!.startsWith("xmlns") ? a[1]! : bare(a[1]!)] = plain(a[2] ?? a[3]!);
      now.kids.push(x);
      if (!m[3]!.endsWith("/")) open.push(x);
    } else if (m[0].startsWith("</") && open.length > 1) open.pop();
  }
  return top;
}

export const kid = (n: Node | undefined, ...path: string[]) => path.reduce<Node | undefined>((x, name) => x?.kids.find((k) => k.name === name), n);
export const kidsOf = (n: Node | undefined, name: string) => n?.kids.filter((k) => k.name === name) ?? [];
/** Mọi thẻ tên này ở bất cứ đâu bên trong. skip: không đi vào những thẻ này */
export function* deep(n: Node | undefined, name: string, skip?: Set<string>): Generator<Node> {
  for (const k of n?.kids ?? []) { if (skip?.has(k.name)) continue; if (k.name === name) yield k; yield* deep(k, name, skip); }
}
/** Ô bật tắt của Word: có thẻ là bật, trừ khi ghi rõ là tắt */
export const flag = (n: Node | undefined) => !!n && !/^(0|false|off|none)$/.test(n.at.val ?? "1");
