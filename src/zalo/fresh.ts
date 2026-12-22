/**
 * Tin cũ vừa nhờ Zalo tải. Zalo trả lời trước khi ghi xuống máy, và hàng đợi ghi của nó có thể chậm hoặc kẹt,
 * nên phải tự giữ: tin nào Zalo đã đưa thì lần đọc sau phải có.
 * Chỉ bỏ khi bên lưu báo đã ghi xong. Đọc rồi mà ghi hỏng thì vẫn phải còn, vì Zalo coi là đã tải nên không tải lại.
 */
export interface Row { msgId: string | number; sendDttm: string | number }

const inside = (m: Row, from: number, to: number) => Number(m.sendDttm) >= from && Number(m.sendDttm) < to;

export class Fresh<T extends Row> {
  private held = new Map<string, Map<string, T>>();

  add(key: string, rows: T[]) {
    const mine = this.held.get(key) ?? new Map<string, T>();
    for (const m of rows) if (m?.msgId && Number(m.sendDttm)) mine.set(String(m.msgId), m);
    if (mine.size) this.held.set(key, mine);
  }

  of(key: string): T[] { return [...(this.held.get(key)?.values() ?? [])]; }

  /** Tin trong [from, to) đã nằm trong kho */
  drop(key: string, from: number, to: number) {
    const mine = this.held.get(key);
    if (!mine) return;
    for (const [id, m] of mine) if (inside(m, from, to)) mine.delete(id);
    if (!mine.size) this.held.delete(key);
  }

  /** Trộn tin đang giữ vào những tin đọc được trên máy, trong khoảng [from, to). Bản trên máy được ưu tiên. */
  merge(key: string, local: T[], from: number, to: number): T[] {
    const have = new Set(local.map((m) => String(m.msgId))), more = this.of(key).filter((m) => inside(m, from, to) && !have.has(String(m.msgId)));
    return more.length ? [...local, ...more].sort((a, b) => Number(a.sendDttm) - Number(b.sendDttm)) : local;
  }
}
