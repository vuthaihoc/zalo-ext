/**
 * Khoá của kho mã hoá. Mã khôi phục là khoá thật: máy tạo ngẫu nhiên, và cũng là mật khẩu điền vào rclone.
 * Mật khẩu của người dùng chỉ để mở mã đó, được khoá lại trong file KEY_FILE ở gốc kho. Đổi mật khẩu là viết lại file này, không đụng tới dữ liệu.
 */
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { AppError } from "../core/errors.ts";
import type { Bytes } from "../core/types.ts";
import { keysOf, type Keys } from "./rclone.ts";

export const KEY_FILE = "_khochat-khoa.json";
const SCHEMA = "khochat/key@1", FORMAT = "rclone-crypt";

export interface KeyFile {
  schema: typeof SCHEMA;
  /** Của khoá nào, xem Keys.id */
  id: string;
  format: typeof FORMAT;
  nameEncoding: "base64";
  /** Tên dài hơn chừng này byte thì được rút ngắn trước khi mã hoá. Ghi ở đây để máy nào cũng rút giống nhau. */
  maxName: number;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  /** Mã khôi phục, khoá bằng mật khẩu: 12 byte iv rồi AES-256-GCM */
  sealed: string;
}

/** Những gì máy này giữ để dùng một kho mã hoá mà không hỏi mật khẩu nữa. raw: xem Keys.raw. file: bản của file khoá trong kho. */
export interface Seal { code: string; raw: Uint8Array; file: KeyFile }

// ---- Mã khôi phục: 26 ký tự ngẫu nhiên (130 bit) và 2 ký tự kiểm tra ----

/** Base32 kiểu Crockford, không có I, L, O, U cho khỏi nhầm */
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ", RANDOM = 26, LENGTH = 28;
/** 1021 là số nguyên tố, nên gõ sai một ký tự luôn bị phát hiện, đảo hai ký tự cạnh nhau cũng vậy */
const check = (code: string) => { let n = 0; for (const c of code) n = (n * 32 + LETTERS.indexOf(c)) % 1021; return LETTERS[n >> 5]! + LETTERS[n & 31]!; };

export function newCode() {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(RANDOM)), (x) => LETTERS[x & 31]).join("");
  return code + check(code);
}
/** Để hiện cho người dùng: 7 nhóm 4 ký tự */
export const showCode = (code: string) => code.match(/.{4}/g)!.join("-");
/** Đọc mã người dùng gõ: chữ thường, thừa thiếu gạch nối, gõ nhầm O với 0, I hay L với 1 đều nhận. null khi không phải mã khôi phục. */
export function readCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1");
  return code.length === LENGTH && [...code].every((c) => LETTERS.includes(c)) && check(code.slice(0, RANDOM)) === code.slice(RANDOM) ? code : null;
}

// ---- Mật khẩu ----

/** Mức OWASP khuyên cho scrypt, khoảng 1,3 giây một lần thử */
const COST = { N: 2 ** 17, r: 8, p: 1 };
export const MIN_PASSWORD = 12;
const COMMON = /mat ?khau|password|qwerty(uiop)?|asdfgh(jkl)?|iloveyou|anhyeuem|emyeuanh|zalo(keep)?|backup|admin/gi;
/** Vì sao mật khẩu này quá dễ đoán; null khi dùng được. Ai lấy được file khoá thì dò mật khẩu bao lâu cũng được, nên phải chặn từ đầu. */
export function weakness(password: string): string | null {
  const p = password.normalize("NFC").trim();
  if ([...p].length < MIN_PASSWORD) return `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự.`;
  if (/^[\d\s./+-]+$/.test(p)) return "Mật khẩu chỉ có số thì dễ bị dò ra. Hãy thêm chữ.";
  if (new Set(p.toLowerCase()).size < 5 || p.replace(COMMON, "").replace(/[\d\s]/g, "").length < 4) return "Mật khẩu này quá dễ đoán. Hãy dùng vài từ không liên quan tới nhau.";
  return null;
}

const utf8 = new TextEncoder();
const toText = (b: Uint8Array) => btoa(String.fromCharCode(...b)), toBytes = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** Bàn phím và hệ điều hành khác nhau gõ dấu tiếng Việt ra các byte khác nhau, nên phải đưa về một kiểu */
async function lockOf(password: string, f: Omit<KeyFile, "sealed">) {
  const raw = await scryptAsync(utf8.encode(password.normalize("NFC").trim()), toBytes(f.kdf.salt), { N: f.kdf.N, r: f.kdf.r, p: f.kdf.p, dkLen: 32 });
  // Các phần không mã hoá của file cũng được xác thực, để sửa chúng là mở không ra
  const about = utf8.encode(JSON.stringify([f.schema, f.id, f.format, f.nameEncoding, f.maxName, f.kdf.name, f.kdf.N, f.kdf.r, f.kdf.p, f.kdf.salt]));
  return { key: await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]), about };
}

/** Viết file khoá mới: lúc bật mã hoá, và mỗi lần đổi mật khẩu */
export async function lockCode(code: string, password: string, maxName = 175, cost = COST): Promise<KeyFile> {
  const weak = weakness(password);
  if (weak) throw new AppError("key", weak);
  const salt = toText(crypto.getRandomValues(new Uint8Array(16))), iv = crypto.getRandomValues(new Uint8Array(12));
  const f: Omit<KeyFile, "sealed"> = { schema: SCHEMA, id: (await keysOf(code)).id, format: FORMAT, nameEncoding: "base64", maxName, kdf: { name: "scrypt", ...cost, salt } };
  const { key, about } = await lockOf(password, f);
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: about }, key, utf8.encode(code)));
  return { ...f, sealed: toText(new Uint8Array([...iv, ...box])) };
}

/** Khoá một mã bằng mật khẩu, và giữ lại những gì máy này cần */
export async function newSeal(code: string, password: string, maxName?: number, cost?: typeof COST): Promise<Seal> {
  const file = await lockCode(code, password, maxName, cost);
  return { code, raw: (await keysOf(code)).raw, file };
}

/** Mở bằng mật khẩu hoặc mã khôi phục */
export async function unlockCode(f: KeyFile, typed: string): Promise<{ code: string; keys: Keys }> {
  const code = readCode(typed), keys = code && (await keysOf(code));
  if (keys && keys.id === f.id) return { code, keys };
  try {
    const { key, about } = await lockOf(typed, f), box = toBytes(f.sealed);
    const inside = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.slice(0, 12), additionalData: about }, key, box.slice(12))), its = await keysOf(inside);
    if (its.id === f.id) return { code: inside, keys: its };
  } catch { /* sai mật khẩu thì AES-GCM báo lỗi ở đây */ }
  throw new AppError("key", "Không mở được. Kiểm tra lại mật khẩu, hoặc dùng mã khôi phục.");
}

const broken = () => new AppError("key", `File ${KEY_FILE} trong kho bị hỏng. Hãy lấy lại bản cũ của file này, hoặc mở kho bằng rclone và mã khôi phục.`);
/** Đọc file khoá lấy từ kho. Kho có thể do người khác ghi được, nên không tin số nào trong đó. */
export function readKeyFile(text: string): KeyFile {
  let f: Partial<KeyFile> | null = null;
  try { f = JSON.parse(text) as Partial<KeyFile>; } catch { /* báo ở dưới */ }
  if (!f || typeof f !== "object" || typeof f.schema !== "string" || !f.schema.startsWith("khochat/key@")) throw broken();
  if (f.schema !== SCHEMA || f.format !== FORMAT || f.nameEncoding !== "base64") throw new AppError("key", "Kho này được mã hoá bằng một bản ZaloKeep Pro mới hơn. Hãy cập nhật extension.");
  const k = f.kdf, whole = (x: unknown, from: number, to: number) => Number.isInteger(x) && (x as number) >= from && (x as number) <= to;
  // N quá lớn sẽ làm treo máy
  const good = k?.name === "scrypt" && whole(k.N, 2 ** 14, 2 ** 20) && Number.isInteger(Math.log2(k.N)) && whole(k.r, 1, 16) && whole(k.p, 1, 4) && typeof k.salt === "string"
    && whole(f.maxName, 40, 255) && /^[0-9a-f]{16}$/.test(String(f.id)) && [k.salt, f.sealed].every((s) => typeof s === "string" && /^[\w+/]+=*$/.test(s) && s.length < 400);
  if (!good) throw broken();
  return f as KeyFile;
}
