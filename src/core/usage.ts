/** Bản backup nặng bao nhiêu, chia theo loại. Chỉ nhìn đường dẫn và kích thước, không đọc nội dung file nào. */
export const KINDS = ["images", "videos", "voices", "files", "messages", "other"] as const;
export type UsedKind = (typeof KINDS)[number];
export interface Amount { files: number; bytes: number }
export interface Used extends Amount { kinds: Record<UsedKind, Amount> }

export function kindOf(path: string): UsedKind {
  const m = /^\d+\/(?:media\/(images|videos|voices|files)|conversations)\//.exec(path);
  return m ? ((m[1] as UsedKind | undefined) ?? "messages") : "other";
}

export function tally(files: Iterable<{ path: string; size: number }>): Used {
  const kinds = Object.fromEntries(KINDS.map((k) => [k, { files: 0, bytes: 0 }])) as Used["kinds"], all: Used = { files: 0, bytes: 0, kinds };
  for (const f of files) for (const a of [all, kinds[kindOf(f.path)]]) { a.files++; a.bytes += f.size; }
  return all;
}
