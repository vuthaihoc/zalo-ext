/** Mã bịa, chỉ dùng cho test */
export const CODE = "K7MF2Q9XT4WB8N3HRC6VJ5YPDG3J", OTHER = "ZZZZZZZZZZZZZZZZZZZZZZZZZZ";
/** Nội dung bịa nhưng không lặp lại theo khối, để đọc lệch khối là biết */
export const noise = (n: number) => { const b = new Uint8Array(n); let x = 7; for (let i = 0; i < n; i++) b[i] = (x = (x * 1103515245 + 12345) >>> 0) >> 16; return b; };
/** Mức nhẹ nhất mà extension còn nhận, để test khỏi đợi hơn một giây cho mỗi lần thử mật khẩu */
export const LIGHT = { N: 2 ** 14, r: 8, p: 1 };
export const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
export const base64 = (b: Uint8Array | string) => btoa(String.fromCharCode(...(typeof b === "string" ? new TextEncoder().encode(b) : b)));
