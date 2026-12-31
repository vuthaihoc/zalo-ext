/** Lưới ảnh chỉ vẽ những hàng đang nhìn thấy và gần đó. Mọi phép tính vị trí nằm ở đây, tính từ mép trên của lưới. */
export interface Geo { cols: number; /** Cạnh một ô */ size: number; gap: number; /** Từ đầu một nhóm tới hàng ảnh đầu tiên */ head: number; /** Từ hàng cuối của một nhóm tới đầu nhóm sau */ between: number }

const pitch = (g: Geo) => g.size + g.gap;
/** Chiều cao phần ảnh của một nhóm có n ảnh */
export const heightOf = (n: number, g: Geo) => (n ? Math.ceil(n / g.cols) * pitch(g) - g.gap : 0);

/** Với mỗi nhóm: vẽ từ ảnh nào tới trước ảnh nào để phủ kín quãng top tới bottom. Luôn trọn hàng. */
export function windows(counts: number[], g: Geo, top: number, bottom: number): [number, number][] {
  let y = 0;
  return counts.map((n) => {
    const at = y + g.head, rows = Math.ceil(n / g.cols), clamp = (r: number) => Math.min(rows, Math.max(0, r));
    y = at + heightOf(n, g) + g.between;
    const from = clamp(Math.floor((top - at) / pitch(g))), to = clamp(Math.ceil((bottom - at) / pitch(g)));
    return to > from ? [from * g.cols, Math.min(n, to * g.cols)] : [0, 0];
  });
}

/** Ảnh đầu tiên của hàng đang nằm ở vị trí y, và hàng đó bị cuộn qua mất bao nhiêu. Đếm qua mọi nhóm. */
export function itemAt(counts: number[], g: Geo, y: number): { item: number; past: number } {
  let start = 0, item = 0;
  for (const n of counts) {
    const at = start + g.head, end = at + heightOf(n, g);
    if (y < end) { const row = Math.max(0, Math.floor((y - at) / pitch(g))); return { item: item + row * g.cols, past: y - at - row * pitch(g) }; }
    start = end + g.between; item += n;
  }
  return { item: Math.max(0, item - 1), past: 0 };
}

/** Mép trên của hàng có ảnh thứ item */
export function topOf(counts: number[], g: Geo, item: number): number {
  let y = 0, left = item;
  for (const n of counts) {
    if (left < n) return y + g.head + Math.floor(left / g.cols) * pitch(g);
    y += g.head + heightOf(n, g) + g.between; left -= n;
  }
  return y;
}

/** Phần tử đầu tiên còn nhìn thấy. Các phần tử xếp từ trên xuống nên tìm bằng cách chia đôi: hàm này chạy mỗi lần cuộn, hỏi vị trí của cả nghìn dòng thì giật. */
export function firstBelow(l: ArrayLike<Element>, top: number): Element | undefined {
  let a = 0, b = l.length;
  while (a < b) { const m = (a + b) >> 1; if (l[m]!.getBoundingClientRect().bottom > top) b = m; else a = m + 1; }
  return l[a];
}
