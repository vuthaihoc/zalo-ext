/**
 * Định dạng file và tên file của `rclone crypt` (https://rclone.org/crypt/), kiểu tên "standard", viết bằng base64.
 * Dùng đúng định dạng có sẵn để mở được kho bằng rclone khi không còn extension.
 *
 * Khác rclone đúng một chỗ: nửa sau của nonce không ngẫu nhiên mà là dấu gắn nội dung với đường dẫn và cỡ file.
 * rclone không để ý tới dấu này nên vẫn đọc được, còn extension nhờ nó mà biết file bị đem sang chỗ khác hoặc bị cắt đúng ranh giới khối.
 * Vì vậy chỉ nên đọc kho bằng rclone, đừng ghi vào: file do rclone ghi không có dấu.
 */
import { unsafe } from "@noble/ciphers/aes.js";
import { xsalsa20poly1305 } from "@noble/ciphers/salsa.js";
import { hmac } from "@noble/hashes/hmac.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Bytes } from "../core/types.ts";

const utf8 = new TextEncoder(), strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** File không giải mã được: sai khoá, bị sửa, bị tráo hoặc bị cắt */
export class Damaged extends Error {}

export interface Keys {
  /** Nhận ra khoá mà không lộ gì về khoá */
  id: string;
  /** Mọi byte sinh ra từ mật khẩu. Cất cái này thì lần sau khỏi tính lại, xem keysFrom */
  raw: Uint8Array;
  data: Uint8Array;
  tweak: Uint8Array;
  /** Khoá AES cho tên, đã trải sẵn cho mỗi chiều */
  enc: Uint32Array;
  dec: Uint32Array;
  bind: Uint8Array;
}

/** Muối mặc định của rclone khi không đặt password2 */
const SALT = Uint8Array.of(0xa8, 0x0d, 0xf4, 0x3a, 0x8f, 0xbd, 0x03, 0x08, 0xa7, 0xca, 0xb8, 0x3e, 0x58, 0x1f, 0x86, 0xb1);
/** password là mật khẩu điền vào rclone. rclone lấy 80 byte đầu; các byte sau là của riêng ta, có thêm cũng không làm 80 byte đầu đổi. */
export const keysOf = async (password: string): Promise<Keys> => keysFrom(await scryptAsync(utf8.encode(password), SALT, { N: 16384, r: 8, p: 1, dkLen: 136 }));
export function keysFrom(k: Uint8Array): Keys {
  const name = k.slice(32, 64);
  return { raw: k, data: k.slice(0, 32), tweak: k.slice(64, 80), enc: unsafe.expandKeyLE(name), dec: unsafe.expandKeyDecLE(name), bind: k.slice(96, 128), id: bytesToHex(k.slice(128, 136)) };
}

// ---- Tên file: AES-256 kiểu EME, mỗi đoạn giữa hai dấu / mã hoá riêng. Cùng tên luôn ra cùng kết quả, nên tìm và liệt kê được. ----

const xor = (a: Uint8Array, b: Uint8Array) => { for (let i = 0; i < 16; i++) a[i]! ^= b[i]!; };
/** Nhân đôi trong GF(2^128), byte thấp đứng trước */
function double(b: Uint8Array) {
  const top = b[15]! >> 7;
  for (let i = 15; i > 0; i--) b[i] = (b[i]! << 1) | (b[i - 1]! >> 7);
  b[0] = (b[0]! << 1) ^ (top ? 135 : 0);
}
function eme(k: Keys, input: Uint8Array, open: boolean) {
  const out = new Uint8Array(input), blocks = Array.from({ length: out.length / 16 }, (_, i) => out.subarray(i * 16, i * 16 + 16));
  const aes = (b: Uint8Array) => (open ? unsafe.decryptBlock(k.dec, b) : unsafe.encryptBlock(k.enc, b));
  const l = unsafe.encryptBlock(k.enc, new Uint8Array(16)), masks = blocks.map(() => { double(l); return l.slice(); });
  const mp = k.tweak.slice();
  blocks.forEach((b, i) => { xor(b, masks[i]!); aes(b); xor(mp, b); });
  const mc = aes(mp.slice()), m = mp.slice(), first = mc.slice();
  xor(m, mc);
  xor(first, k.tweak);
  for (const b of blocks.slice(1)) { double(m); xor(b, m); xor(first, b); }
  blocks[0]!.set(first);
  blocks.forEach((b, i) => { aes(b); xor(b, masks[i]!); });
  return out;
}

export function sealName(k: Keys, name: string) {
  const plain = utf8.encode(name), pad = 16 - (plain.length % 16), b = new Uint8Array(plain.length + pad).fill(pad);
  b.set(plain);
  return btoa(String.fromCharCode(...eme(k, b, false))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
/** Số byte của tên đã mã hoá, hoặc 0 khi chắc chắn không phải tên do sealName tạo ra */
export const sealedNameBytes = (name: string) => { const n = Math.floor((name.length * 3) / 4); return /^[\w-]+$/.test(name) && n % 16 === 0 && n <= 2048 && Math.ceil((n * 4) / 3) === name.length ? n : 0; };
/** Trông như tên đã mã hoá, kể cả bằng khoá khác. Tên người dùng tự đặt cũng có thể vừa đúng độ dài, nhưng hiếm khi lẫn cả chữ hoa lẫn chữ thường. */
export const looksSealed = (name: string) => !!sealedNameBytes(name) && /[a-z]/.test(name) && /[A-Z]/.test(name);
/** null khi không phải tên do khoá này mã hoá */
export function openName(k: Keys, sealed: string): string | null {
  if (!sealedNameBytes(sealed)) return null;
  const b = eme(k, Uint8Array.from(atob(sealed.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)), true), pad = b.at(-1)!;
  if (pad < 1 || pad > 16 || !b.subarray(-pad).every((x) => x === pad)) return null;
  try { return strict.decode(b.subarray(0, -pad)) || null; } catch { return null; }
}

// ---- Nội dung: 8 byte nhận dạng, 24 byte nonce, rồi các khối 64 KB, mỗi khối kèm 16 byte xác thực ----

const MAGIC = utf8.encode("RCLONE\0\0"), HEAD = 32, TAG = 16, DATA = 65536, BLOCK = DATA + TAG;
/** Mỗi lần làm 1 MB, khoảng 20 ms, rồi nhường cho việc khác để trang không đứng hình khi gặp video lớn */
const STEP = 16;
/** Không dùng setTimeout: trang chạy ngầm bị Chrome giãn mỗi lần hẹn giờ ra tới một giây */
const breathe = () => new Promise<void>((go) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); go(); }; port2.postMessage(0); });

export const sealedSize = (size: number) => HEAD + size + Math.ceil(size / DATA) * TAG;
/** Cỡ gốc tính ngược từ cỡ file đã mã hoá; null khi không file mã hoá nào có cỡ này */
export function plainSize(sealed: number) {
  const body = sealed - HEAD, rest = body % BLOCK;
  return body < 0 || (rest > 0 && rest <= TAG) ? null : body - Math.ceil(body / BLOCK) * TAG;
}

/** Dấu gắn nội dung với đường dẫn: nửa sau của nonce */
function markOf(k: Keys, salt: Uint8Array, path: string, size: number) {
  const head = new Uint8Array(20);
  head.set(salt);
  new DataView(head.buffer).setBigUint64(12, BigInt(size), true);
  return hmac.create(sha256, k.bind).update(head).update(utf8.encode(path)).digest().subarray(0, 12);
}
/** Nonce của khối sau bằng nonce khối trước cộng 1, byte thấp đứng trước */
const next = (nonce: Uint8Array) => { for (let i = 0; i < nonce.length; i++) if ((nonce[i] = (nonce[i]! + 1) & 255)) return; };

/** Phần đầu của một file mã hoá, đã kiểm tra đúng khoá, đúng chỗ và đúng cỡ. size: cỡ gốc */
export interface Head { nonce: Uint8Array; size: number }
export function openHead(k: Keys, path: string, head: Uint8Array, sealed: number): Head {
  const size = plainSize(sealed);
  if (size === null || !MAGIC.every((x, i) => head[i] === x)) throw new Damaged("không phải file mã hoá, hoặc bị cắt bớt");
  const nonce = head.slice(8, HEAD);
  if (!markOf(k, nonce.slice(0, 12), path, size).every((x, i) => nonce[12 + i] === x)) throw new Damaged("sai khoá, hoặc file bị đem từ chỗ khác tới, hoặc bị cắt bớt");
  return { nonce, size };
}
/** Muốn các byte gốc [from, to) thì phải lấy những byte này của file mã hoá. first: số thứ tự của khối đầu */
export function sealedRange(from: number, to: number) { const first = Math.floor(from / DATA); return { first, from: HEAD + first * BLOCK, to: HEAD + Math.ceil(to / DATA) * BLOCK }; }
/** Giải mã vài khối liền nhau, bắt đầu từ khối `first`. Khối nào cũng có dấu xác thực riêng, nên đọc một đoạn vẫn biết đoạn đó còn nguyên. */
export function openBlocks(k: Keys, head: Head, first: number, blocks: Uint8Array): Bytes {
  const nonce = head.nonce.slice(), n = Math.ceil(blocks.length / BLOCK), out = new Uint8Array(Math.max(0, blocks.length - n * TAG));
  for (let i = 0, carry = first; i < nonce.length && carry; i++) { carry += nonce[i]!; nonce[i] = carry & 255; carry = Math.floor(carry / 256); }
  for (let i = 0; i < n; i++) {
    try { out.set(xsalsa20poly1305(k.data, nonce).decrypt(blocks.subarray(i * BLOCK, (i + 1) * BLOCK)), i * DATA); } catch { throw new Damaged("nội dung bị sửa"); }
    next(nonce);
  }
  return out;
}
export const HEAD_BYTES = HEAD;

export async function sealBlob(k: Keys, path: string, plain: Blob): Promise<Blob> {
  const head = new Uint8Array(HEAD), salt = crypto.getRandomValues(new Uint8Array(12)), parts: Bytes[] = [head];
  head.set(MAGIC);
  head.set(salt, 8);
  head.set(markOf(k, salt, path, plain.size), 20);
  const nonce = head.slice(8);
  for (let at = 0; at < plain.size; at += STEP * DATA) {
    if (at) await breathe();
    const from = new Uint8Array(await plain.slice(at, at + STEP * DATA).arrayBuffer()), to = new Uint8Array(sealedSize(from.length) - HEAD);
    for (let i = 0, o = 0; i < from.length; i += DATA, o += BLOCK) { to.set(xsalsa20poly1305(k.data, nonce).encrypt(from.subarray(i, i + DATA)), o); next(nonce); }
    parts.push(to);
  }
  return new Blob(parts);
}

/** Trả về nội dung chỉ khi cả file nguyên vẹn và nằm đúng chỗ. Sai một bit cũng ném Damaged. */
export async function openBlob(k: Keys, path: string, sealed: Blob, type = ""): Promise<Blob> {
  const { nonce } = openHead(k, path, new Uint8Array(await sealed.slice(0, HEAD).arrayBuffer()), sealed.size), parts: Bytes[] = [];
  for (let at = HEAD; at < sealed.size; at += STEP * BLOCK) {
    if (at > HEAD) await breathe();
    const from = new Uint8Array(await sealed.slice(at, at + STEP * BLOCK).arrayBuffer()), to = new Uint8Array(plainSize(from.length + HEAD)!);
    for (let i = 0, o = 0; i < from.length; i += BLOCK, o += DATA) {
      try { to.set(xsalsa20poly1305(k.data, nonce).decrypt(from.subarray(i, i + BLOCK)), o); } catch { throw new Damaged("nội dung bị sửa"); }
      next(nonce);
    }
    parts.push(to);
  }
  return new Blob(parts, { type });
}
