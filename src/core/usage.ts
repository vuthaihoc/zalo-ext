/** Bản backup nặng bao nhiêu, chia theo loại. Chỉ nhìn đường dẫn và kích thước, không đọc nội dung file nào. */
export const KINDS = ["images", "videos", "voices", "files", "messages", "other"] as const;
export type UsedKind = (typeof KINDS)[number];
export interface Amount { files: number; bytes: number }
/** Chỗ của cả tài khoản */
export interface Room { limit: number; used: number }
export interface Used extends Amount { kinds: Record<UsedKind, Amount>; /** Ảnh, video, tin thoại và tệp theo tháng gửi, để biết dọn máy thì nhẹ được bao nhiêu */ months: Record<string, Amount> }

const STAMP = /^\d+\/media\/[^/]+\/(\d{4})(\d\d)(\d\d)-\d{6}__/;
/** Ngày gửi của ảnh, video hay tệp, theo tên file */
export const sentOn = (path: string) => { const m = STAMP.exec(path); return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined; };
/** Những gì gửi trước tháng này */
export function olderThan(months: Used["months"], month: string): Amount {
  const all = { files: 0, bytes: 0 };
  for (const [m, a] of Object.entries(months)) if (m < month) { all.files += a.files; all.bytes += a.bytes; }
  return all;
}

export function kindOf(path: string): UsedKind {
  const m = /^\d+\/(?:media\/(images|videos|voices|files)|conversations)\//.exec(path);
  return m ? ((m[1] as UsedKind | undefined) ?? "messages") : "other";
}

export function tally(files: Iterable<{ path: string; size: number }>): Used {
  const kinds = Object.fromEntries(KINDS.map((k) => [k, { files: 0, bytes: 0 }])) as Used["kinds"], all: Used = { files: 0, bytes: 0, kinds, months: {} };
  for (const f of files) {
    const kind = kindOf(f.path), month = kind !== "messages" && kind !== "other" && sentOn(f.path)?.slice(0, 7);
    for (const a of [all, kinds[kind], ...(month ? [(all.months[month] ??= { files: 0, bytes: 0 })] : [])]) { a.files++; a.bytes += f.size; }
  }
  return all;
}
