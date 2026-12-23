/**
 * Đăng nhập Google bằng Client ID của chính người dùng. Chỉ xin quyền drive.file: thấy được những gì extension này tạo ra, không thấy file khác trong Drive.
 * Dùng cách đổi mã lấy quyền dài hạn (refresh token), nên tự backup được mà không cần trình duyệt còn đăng nhập Google.
 */
import { StoreError } from "./store.ts";

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth", TOKEN = "https://oauth2.googleapis.com/token", ABOUT = "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";
const SCOPE = "https://www.googleapis.com/auth/drive.file";

export interface Client { clientId: string; clientSecret: string }
/** lost: Google không còn nhận quyền này, phải đăng nhập lại */
export interface Login extends Client { refreshToken: string; lost?: true }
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
  throw new LostLogin(`Google từ chối đăng nhập${j.error ? ` (${j.error})` : ""}.`);
}
const accessOf = (j: TokenReply): Access => ({ token: j.access_token!, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000 });

/** Lấy quyền ngắn hạn mới, không hiện gì cho người dùng. */
export const renew = async (l: Login, signal?: AbortSignal) => accessOf(await askToken(l, { grant_type: "refresh_token", refresh_token: l.refreshToken }, signal));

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
  const about = await fetch(ABOUT, { headers: { authorization: `Bearer ${access.token}` }, credentials: "omit", cache: "no-store" }).then(async (r) => (await r.json()) as { user?: { emailAddress?: string } }, () => null);
  return { login: { clientId: client.clientId, clientSecret: client.clientSecret, refreshToken: j.refresh_token }, access, email: about?.user?.emailAddress ?? "" };
}
