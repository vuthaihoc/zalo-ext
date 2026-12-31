/** Mã video trong một link YouTube, null khi không phải video */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url), host = u.hostname.replace(/^(www|m|music)\./, ""), id = host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" || host === "youtube-nocookie.com" ? u.searchParams.get("v") ?? /^\/(?:shorts|live|embed|v)\/([^/]+)/.exec(u.pathname)?.[1] ?? "" : "";
    return /^[\w-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}

const LONG = 72;
// Ký tự ẩn và ký tự đảo chiều chữ có thể làm địa chỉ trông thành một trang khác
const HIDDEN = /[\u0000-\u001f\u007f-\u00a0\u00ad\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g;
/** Địa chỉ viết cho người đọc: tên trang luôn đứng đầu, bỏ phần đuôi theo dõi, chữ có dấu không còn là %E1%BB… */
export function readable(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return url; }
  const host = u.hostname.replace(/^www\./, ""), way = u.pathname.replace(/\/$/, "");
  if (youtubeId(url)) return way.startsWith("/shorts/") ? "Video ngắn trên YouTube" : "Video trên YouTube";
  // Đường dẫn ngắn như /xem?id=12 thì phần sau dấu hỏi mới nói lên điều gì
  let rest = way + (way.length < 14 ? u.search : "");
  try { rest = decodeURIComponent(rest); } catch { /* để nguyên */ }
  rest = rest.replace(HIDDEN, "");
  return host + (rest.length > LONG ? `${rest.slice(0, LONG - 22)}…${rest.slice(-20)}` : rest);
}
