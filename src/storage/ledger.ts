/** Sổ chép kho: file nào đã sang nơi mới, để dừng giữa chừng rồi chạy tiếp mà không chép lại từ đầu. Nằm trong IndexedDB. Chuyển kho và bản sao mỗi bên một sổ. */
export interface Row {
  /** Dấu và cỡ của file gốc lúc chép; khác đi nghĩa là file gốc vừa đổi */
  mark: string; size: number;
  /** false: đã định ghi nhưng chưa biết có ghi xong không */
  ok: boolean;
  /** Cỡ của file ở nơi kia, khi nó khác file gốc: bản sao còn giữ những tin mà kho chính đã mất */
  there?: number;
  /** Chỉ nơi kia có, kho chính không giữ: phần cũ ở lại đó, hoặc đã dọn khỏi máy. ok false là đã mất ở nơi kia và người dùng đã biết */
  far?: true;
}
export interface Ledger { all(): Promise<Map<string, Row>>; put(path: string, row: Row): Promise<unknown>; /** Ghi nhiều dòng một lần */ putAll(rows: Iterable<[path: string, row: Row]>): Promise<unknown>; clear(): Promise<unknown> }

const TABLE = "files";
const open = (name: string) => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

export function openLedger(name: "kho-chat-move" | "kho-chat-copy" = "kho-chat-move"): Ledger {
  let db: Promise<IDBDatabase> | undefined;
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => () => T) => {
    const d = await (db ??= open(name));
    return new Promise<T>((ok, no) => {
      const t = d.transaction(TABLE, mode), value = fn(t.objectStore(TABLE));
      t.oncomplete = () => ok(value());
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  return {
    all: () => tx("readonly", (s) => { const k = s.getAllKeys(), v = s.getAll(); return () => new Map(k.result.map((key, i) => [String(key), v.result[i] as Row])); }),
    put: (path, row) => tx("readwrite", (s) => { s.put(row, path); return () => {}; }),
    putAll: (rows) => tx("readwrite", (s) => { for (const [path, row] of rows) s.put(row, path); return () => {}; }),
    clear: () => tx("readwrite", (s) => { s.clear(); return () => {}; }),
  };
}
