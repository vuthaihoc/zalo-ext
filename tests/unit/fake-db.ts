/** IndexedDB giả, vừa đủ cho place.ts: một bảng, giữ bản sao như thật */
export const fakeDb = (kv: Map<string, unknown>) => ({
  open: () => {
    const r: Record<string, unknown> = {}, done = (o: Record<string, unknown>, k: string) => setTimeout(() => (o[k] as (() => void) | undefined)?.());
    r.result = {
      close: () => {},
      transaction: () => {
        const t: Record<string, unknown> = { objectStore: () => ({ get: (k: string) => ({ result: structuredClone(kv.get(k)) }), put: (v: unknown, k: string) => { kv.set(k, structuredClone(v)); return { result: k }; }, delete: (k: string) => { kv.delete(k); return {}; } }) };
        done(t, "oncomplete");
        return t;
      },
    };
    done(r, "onsuccess");
    return r;
  },
});
