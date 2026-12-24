/** Bản sao như thật, riêng quyền thư mục giả thì giữ nguyên vì nó có hàm */
const copy = (v: unknown): unknown => (!v || typeof v !== "object" ? v : typeof (v as { isSameEntry?: unknown }).isSameEntry === "function" ? v
  : Array.isArray(v) ? v.map(copy) : Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : structuredClone(v));

/** IndexedDB giả, vừa đủ cho place.ts: mỗi cơ sở dữ liệu một bảng, giữ bản sao như thật. main: bảng của "kho-chat"; sổ chép nằm ở những bảng khác */
export const fakeDb = (main: Map<string, unknown>, others = new Map<string, Map<string, unknown>>()) => ({
  open: (name: string) => {
    if (name !== "kho-chat" && !others.has(name)) others.set(name, new Map());
    const kv = name === "kho-chat" ? main : others.get(name)!;
    const r: Record<string, unknown> = {}, done = (o: Record<string, unknown>, k: string) => setTimeout(() => (o[k] as (() => void) | undefined)?.());
    r.result = {
      close: () => {},
      transaction: () => {
        // onsuccess chạy trước oncomplete, vì microtask luôn trước setTimeout
        const req = (result: unknown) => { const q: { result: unknown; onsuccess?: () => void } = { result }; queueMicrotask(() => q.onsuccess?.()); return q; };
        const t: Record<string, unknown> = { abort: () => {}, objectStore: () => ({ getAllKeys: () => req([...kv.keys()]), getAll: () => req([...kv.values()].map(copy)), get: (k: string) => req(copy(kv.get(k))), put: (v: unknown, k: string) => { kv.set(k, copy(v)); return req(k); }, delete: (k: string) => { kv.delete(k); return req(undefined); }, clear: () => { kv.clear(); return req(undefined); } }) };
        done(t, "oncomplete");
        return t;
      },
    };
    done(r, "onsuccess");
    return r;
  },
});
