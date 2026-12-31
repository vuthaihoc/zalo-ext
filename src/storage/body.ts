import { StoreError, type Part } from "./store.ts";

/**
 * Nội dung một file kho vừa trả về. null: xin lại file đó, rồi gọi lần nữa với again.
 *
 * Với file lớn, blob() phải mượn chỗ trên ổ đĩa. Ổ còn ít chỗ thì Chrome từ chối, và báo "Failed to fetch" y như lúc mất mạng
 * (đo trong extension ở Chrome 157, ổ 388 GB: file 40 MB hỏng khi còn 3,3 GB, được khi còn 12 GB). Vì vậy lần sau đọc thẳng vào bộ nhớ.
 * Không đọc vào bộ nhớ ngay từ đầu, để video lớn không chiếm bộ nhớ khi ổ còn chỗ. Mất mạng thật thì lần xin lại sẽ báo.
 */
export async function bodyOf(r: Response, again: boolean, from: string, stop?: AbortSignal): Promise<Blob | null> {
  let b: Blob;
  try { b = again ? new Blob([await r.arrayBuffer()]) : await r.blob(); } catch {
    stop?.throwIfAborted();
    if (!again) return null;
    throw new StoreError("network", `Mất kết nối khi đang đọc từ ${from}.`);
  }
  // Hết cả chỗ trong bộ nhớ thì Blob vẫn tạo được, tới lúc đọc mới hỏng
  if (again) await b.slice(-1).arrayBuffer().catch(() => { throw new StoreError("full", "Ổ đĩa máy này gần đầy nên Chrome không đọc được file lớn. Hãy dọn bớt ổ đĩa rồi thử lại."); });
  return b;
}

/** Lời xin một đoạn file, và cách đọc câu trả lời. Máy chủ không hiểu thì trả về cả file, lúc đó tự cắt. null: file rỗng, hoặc from đã quá cuối file. */
export const rangeOf = (from: number, to: number) => ({ range: `bytes=${from}-${to - 1}` });
export async function partIn(r: Response, from: number, to: number, where: string, stop?: AbortSignal): Promise<Part | null> {
  if (r.status === 416) return null;
  const size = Number(/\/(\d+)$/.exec(r.headers.get("content-range") ?? "")?.[1]);
  let b: Blob;
  try { b = await r.blob(); } catch { stop?.throwIfAborted(); throw new StoreError("network", `Mất kết nối khi đang đọc từ ${where}.`); }
  if (r.status !== 206) return b.size ? { data: b.slice(from, to), size: b.size } : null;
  if (!size) throw new StoreError("other", `${where[0]!.toUpperCase()}${where.slice(1)} trả lời thiếu cỡ file.`);
  return { data: b, size };
}
