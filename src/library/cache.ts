import type { Cache } from "./library.ts";

/** Mục lục cất trong trình duyệt. Mất cũng không sao, dựng lại từ kho. */
export async function openCache(): Promise<Required<Cache> & { clear(): Promise<void>; find(prefix: string): Promise<string[]> }> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("kho-chat-library", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("conversations");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
    const t = db.transaction("conversations", mode, { durability: "relaxed" }), r = fn(t.objectStore("conversations"));
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => no(t.error);
  });
  return {
    get: (key) => run("readonly", (s) => s.get(key)),
    put: async (key, value) => { await run("readwrite", (s) => s.put(value, key)); },
    drop: async (key) => { await run("readwrite", (s) => s.delete(key)); },
    find: async (prefix) => (await run("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`)))) as string[],
    clear: async () => { await run("readwrite", (s) => s.clear()); },
  };
}
