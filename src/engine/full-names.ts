/**
 * Kho mã hoá rút ngắn những tên file quá dài (xem shorten), còn trong file ngày vẫn ghi tên đầy đủ.
 * Chép từ kho đó sang nơi khác mà giữ tên rút ngắn thì đường dẫn trong file ngày trỏ vào chỗ không có. Lớp này tra file ngày để trả lại tên đầy đủ.
 */
import { lanes } from "../core/lanes.ts";
import { readJson, type FileEntry, type ListedStore } from "../storage/store.ts";

const SHORT = /~[0-9a-f]{12}(\.[^/]*)?$/, DAY = /^\d+\/conversations\/[^/]+\/\d{4}\/[^/]+\.json$/;

/** Mọi chuỗi trong file ngày trỏ tới media, dù nằm ở đâu: ảnh trong tin, trong album, trong phần trả lời */
export function* mediaIn(x: unknown): Generator<string> {
  if (typeof x === "string") { if (x.startsWith("media/")) yield x; } else if (x && typeof x === "object") for (const v of Object.values(x)) yield* mediaIn(v);
}

export function fullNames(s: ListedStore): ListedStore {
  const { kept } = s;
  if (!kept) return s;
  /** Theo file ngày; chép kho đọc danh sách vài lần, file nào chưa đổi thì khỏi đọc lại */
  const read = new Map<string, { mark: string; long: [short: string, full: string][] }>();
  const files = async (dir: string): Promise<FileEntry[]> => {
    const all = await s.files(dir);
    if (!all.some((f) => SHORT.test(f.path))) return all;
    const full = new Map<string, string>();
    await lanes(6, all.filter((f) => f.size && DAY.test(f.path)), async (f) => {
      let have = read.get(f.path);
      if (have?.mark !== f.mark) {
        const root = f.path.slice(0, f.path.indexOf("/") + 1), day = await readJson(s, f.path).catch(() => null); // file hỏng thì lúc chép sẽ báo
        have = { mark: f.mark, long: [...mediaIn(day)].map((p): [string, string] => [kept(root + p), root + p]).filter(([a, b]) => a !== b) };
        read.set(f.path, have);
      }
      for (const [a, b] of have.long) full.set(a, b);
    });
    return all.map((f) => ({ ...f, path: full.get(f.path) ?? f.path }));
  };
  return { read: (p) => s.read(p), write: (p, d) => s.write(p, d), list: (d) => s.list(d), stat: (p) => s.stat(p), ...(s.peek && { peek: (d) => s.peek!(d) }), files };
}
