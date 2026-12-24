/**
 * Đăng nhập Google. Chỉ xin quyền drive.file: thấy được những gì extension này tạo ra, không thấy file khác trong Drive. Có hai cách:
 * - bằng tài khoản Google của Chrome, qua client của extension ghi trong manifest. Chrome giữ quyền, ở đây không cất gì;
 * - bằng Client ID của chính người dùng, đổi mã lấy quyền dài hạn (refresh token) hoặc dán sẵn refresh token. Cách này chạy được cả khi trình duyệt không đăng nhập Google.
 */
import type { ToBackground } from "../app/messages.ts";
import type { ErrorCode } from "../core/errors.ts";
import { StoreError } from "./store.ts";

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth", TOKEN = "https://oauth2.googleapis.com/token", ABOUT = "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";
const SCOPE = "https://www.googleapis.com/auth/drive.file", FULL = "https://www.googleapis.com/auth/drive";

export interface Client { clientId: string; clientSecret: string }
/** pasted: refresh token do người dùng tự dán. lost: Google không còn nhận quyền này, phải đăng nhập lại */
export interface Login extends Client { refreshToken: string; pasted?: true; lost?: true }
export interface Access { token: string; /** Dùng được tới lúc này, ms */ until: number }
/** Phải đăng nhập lại mới dùng tiếp được, chờ hay thử lại đều vô ích */
export class LostLogin extends StoreError { constructor(message: string) { super("key", message); } }

const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)));

export function cleanClient(c: Client): Client {
  const clientId = c.clientId.trim(), clientSecret = c.clientSecret.trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new StoreError("key", "Client ID không đúng dạng. Client ID kết thúc bằng .apps.googleusercontent.com");
  if (!clientSecret) throw new StoreError("key", "Chưa điền Client secret.");
  return { clientId, clientSecret };
}

interface TokenReply { access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string; error_description?: string }
async function askToken(client: Client, params: Record<string, string>, signal?: AbortSignal): Promise<TokenReply> {
  const quiet = AbortSignal.timeout(30_000);
  let r: Response;
  try {
    r = await fetch(TOKEN, { method: "POST", body: new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, ...params }), credentials: "omit", cache: "no-store", signal: signal ? AbortSignal.any([quiet, signal]) : quiet });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new StoreError("network", "Không kết nối được tới Google. Kiểm tra mạng.");
  }
  const j = (await r.json().catch(() => ({}))) as TokenReply;
  if (r.ok && j.access_token) return j;
  if (r.status >= 500 || r.status === 429) throw new StoreError("network", "Google đang bận, chưa cấp quyền được. Hãy thử lại sau.");
  if (j.error === "invalid_client") throw new LostLogin(/secret/i.test(j.error_description ?? "") ? "Client secret không đúng." : "Google không nhận Client ID này. Có thể nó đã bị xoá, hoặc vừa tạo và chưa có hiệu lực.");
  if (j.error === "invalid_grant") throw new LostLogin("Google không còn nhận lần đăng nhập trước. Hãy mở Nơi lưu và đăng nhập lại.");
  if (j.error === "unauthorized_client") throw new LostLogin("Refresh token này không phải của Client ID đã điền.");
  throw new LostLogin(`Google từ chối đăng nhập${j.error ? ` (${j.error})` : ""}.`);
}
const accessOf = (j: TokenReply): Access => ({ token: j.access_token!, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000 });

/** Lấy quyền ngắn hạn mới, không hiện gì cho người dùng. */
export const renew = async (l: Login, signal?: AbortSignal) => accessOf(await askToken(l, { grant_type: "refresh_token", refresh_token: l.refreshToken }, signal));

async function emailOf(token: string): Promise<string> {
  const about = await fetch(ABOUT, { headers: { authorization: `Bearer ${token}` }, credentials: "omit", cache: "no-store" }).then(async (r) => (await r.json()) as { user?: { emailAddress?: string } }, () => null);
  return about?.user?.emailAddress ?? "";
}

/** Dùng refresh token người dùng tự dán, không mở cửa sổ nào. Quyền rộng hơn drive.file cũng nhận. */
export async function usePasted(client: Client, refreshToken: string): Promise<{ login: Login; access: Access; email: string }> {
  const j = await askToken(client, { grant_type: "refresh_token", refresh_token: refreshToken }).catch((e: StoreError) => {
    throw /lần đăng nhập trước/.test(e.message) ? new LostLogin("Google không nhận refresh token này. Có thể nó đã hết hạn, đã bị thu quyền, hoặc chép thiếu.") : e;
  });
  if (j.scope && !j.scope.split(" ").some((s) => s === SCOPE || s === FULL)) throw new StoreError("key", "Refresh token này không có quyền dùng Google Drive. Khi tạo, hãy chọn quyền drive.file.");
  const access = accessOf(j);
  return { login: { clientId: client.clientId, clientSecret: client.clientSecret, refreshToken, pasted: true }, access, email: await emailOf(access.token) };
}

// ---- Bằng tài khoản Google của Chrome ----

/** Bản build này có client riêng của extension không. Trang chạy ngầm và trình duyệt khác có thể không có getAuthToken. */
export const hasChromeLogin = () => !!chrome.runtime.getManifest().oauth2?.client_id && !!chrome.identity?.getAuthToken;

/** Chrome chỉ báo lỗi bằng câu chữ tiếng Anh, xem identity_constants.h trong mã Chromium */
function chromeError(said: string): StoreError {
  if (/bad client id|invalid oauth2 client id/i.test(said)) return new LostLogin(`Google chưa nhận mã của bản extension này. Trong Google Cloud, mở OAuth client loại Chrome Extension và điền Item ID là ${chrome.runtime.id}, rồi đợi vài phút.`);
  if (/did not approve/i.test(said)) return new StoreError("key", "Bạn chưa cho phép extension dùng Google Drive.");
  if (/turned off browser signin/i.test(said)) return new LostLogin("Chrome đang tắt đăng nhập. Mở chrome://settings/syncSetup, bật mục cho phép đăng nhập vào Chrome rồi thử lại, hoặc dùng Client ID riêng.");
  if (/not granted|revoked|not signed in|primary user|invalid credentials/i.test(said)) return new LostLogin("Google cần bạn đăng nhập lại. Hãy mở Nơi lưu và đăng nhập.");
  if (/connection failed|unavailable|cancell?ed|could not be loaded|timed out|unexpected service response/i.test(said)) return new StoreError("network", "Không kết nối được tới Google. Kiểm tra mạng.");
  return new StoreError("key", `Trình duyệt này không đăng nhập Google cho extension được${said ? ` (${said})` : ""}. Hãy dùng Client ID riêng.`);
}

/** old: quyền Google vừa từ chối, phải bảo Chrome quên đi thì mới được cấp cái mới. ask: được mở cửa sổ hỏi người dùng. */
export async function chromeToken(old?: string, ask = false): Promise<Access> {
  if (old) await chrome.identity.removeCachedAuthToken({ token: old });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const got = chrome.identity.getAuthToken({ interactive: ask }).catch((e: Error) => { throw chromeError(e.message); });
  const quiet = new Promise<never>((_, no) => { if (!ask) timer = setTimeout(() => no(chromeError("timed out")), 30_000); });
  const r = await Promise.race([got, quiet]).finally(() => clearTimeout(timer));
  if (!r.token) throw chromeError("not granted");
  if (r.grantedScopes?.length && !r.grantedScopes.includes(SCOPE)) throw new StoreError("key", "Bạn chưa cho phép extension dùng Google Drive. Hãy đăng nhập lại và đồng ý.");
  // Chrome tự nhớ và tự thay khi gần hết hạn, nên hỏi lại sớm cũng không tốn gì
  return { token: r.token, until: Date.now() + 5 * 60_000 };
}
export async function chromeSignIn(): Promise<{ access: Access; email: string }> {
  const access = await chromeToken(undefined, true);
  return { access, email: await emailOf(access.token) };
}

/** Service worker lấy quyền hộ trang chạy ngầm, nơi Chrome không cho gọi chrome.identity */
export type TokenAnswer = { access: Access } | { code: ErrorCode; message: string; lost: boolean };
export const answerToken = (old?: string): Promise<TokenAnswer> => chromeToken(old).then((access) => ({ access }), (e: StoreError) => ({ code: e.code, message: e.message, lost: e instanceof LostLogin }));
export async function quietToken(old?: string): Promise<Access> {
  if (chrome.identity) return chromeToken(old);
  const a = await chrome.runtime.sendMessage<ToBackground, TokenAnswer | null>({ to: "bg", type: "google", old });
  if (!a) throw new StoreError("network", "Chưa hỏi được Chrome quyền dùng Google Drive. Lần chạy sau sẽ thử lại.");
  if ("access" in a) return a.access;
  throw a.lost ? new LostLogin(a.message) : new StoreError(a.code, a.message);
}

// ---- Bằng Client ID của người dùng ----

export const redirectUrl = () => chrome.identity.getRedirectURL();

/** Mở cửa sổ đăng nhập Google. hint: tài khoản đã dùng lần trước. */
export async function signIn(client: Client, hint?: string): Promise<{ login: Login; access: Access; email: string }> {
  const state = random(), verifier = random(), redirect_uri = redirectUrl();
  const challenge = url64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const url = `${AUTH}?${new URLSearchParams({
    client_id: client.clientId, redirect_uri, response_type: "code", scope: SCOPE, access_type: "offline", state, code_challenge: challenge, code_challenge_method: "S256",
    // Không có consent thì từ lần thứ hai Google không trả quyền dài hạn nữa
    prompt: hint ? "consent" : "select_account consent", ...(hint && { login_hint: hint }),
  })}`;
  const back = await chrome.identity.launchWebAuthFlow({ url, interactive: true }).catch(() => undefined);
  if (!back) throw new StoreError("key", "Chưa đăng nhập xong. Nếu Google báo redirect_uri_mismatch, hãy chép lại địa chỉ chuyển hướng ở trên vào Client.");
  const got = new URL(back).searchParams;
  if (got.get("error") === "access_denied") throw new StoreError("key", "Bạn chưa cho phép extension dùng Google Drive.");
  if (got.get("state") !== state || !got.get("code")) throw new StoreError("key", `Google không trả về kết quả đăng nhập${got.get("error") ? ` (${got.get("error")})` : ""}. Hãy thử lại.`);
  const j = await askToken(client, { grant_type: "authorization_code", code: got.get("code")!, code_verifier: verifier, redirect_uri });
  if (j.scope && !j.scope.split(" ").includes(SCOPE)) throw new StoreError("key", "Bạn chưa đánh dấu ô cho phép dùng Google Drive. Hãy đăng nhập lại và đánh dấu ô đó.");
  if (!j.refresh_token) throw new StoreError("key", "Google không cấp quyền dài hạn. Hãy thử đăng nhập lại.");
  const access = accessOf(j);
  return { login: { clientId: client.clientId, clientSecret: client.clientSecret, refreshToken: j.refresh_token }, access, email: await emailOf(access.token) };
}
