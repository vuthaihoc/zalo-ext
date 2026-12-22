// Dùng chung cho mọi trang của extension: chúng cùng origin nên thấy cùng một IndexedDB.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open("spike", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

const tx = async (mode, fn) => {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction("kv", mode);
      const r = fn(t.objectStore("kv"));
      t.oncomplete = () => ok(r.result);
      t.onerror = () => no(t.error);
    });
  } finally { db.close(); }
};

export const loadHandle = () => tx("readonly", (s) => s.get("root"));
export const saveHandle = (h) => tx("readwrite", (s) => s.put(h, "root"));
export const RW = { mode: "readwrite" };
export const errText = (e) => `${e?.name ?? "Error"}: ${e?.message ?? e}`;

/** Ghi một file, đọc lại, so nội dung. Không bao giờ gọi requestPermission. */
export async function writeAndVerify(dir, name, text) {
  const file = await dir.getFileHandle(name, { create: true });
  const w = await file.createWritable();
  await w.write(text);
  await w.close();
  const back = await (await file.getFile()).text();
  if (back !== text) throw new Error("đọc lại không khớp");
}
