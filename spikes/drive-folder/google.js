import { API, AUTH, FOLDER, SCOPE, TOKEN } from "./config.js";

/** Rút gọn id để nhật ký dán ra ngoài không lộ id đầy đủ. */
export const short = (id) => (id ? `${id.slice(0, 5)}…${id.slice(-3)} (${id.length} ký tự)` : id);
export const errText = (e) => (e?.message ?? String(e)).replace(/[\w-]{25,}/g, short).slice(0, 400);

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function clientId() {
  const { clientId } = await chrome.storage.local.get("clientId");
  if (!clientId) throw new Error("Chưa nhập Client ID.");
  return clientId;
}

/**
 * Mở luồng OAuth và đọc kết quả ở cả query lẫn fragment.
 * `shape` chỉ ghi tên tham số và vị trí, không bao giờ ghi token hay code.
 */
async function flow(params, options) {
  const state = crypto.randomUUID();
  const url = `${AUTH}?${new URLSearchParams({
    client_id: await clientId(), redirect_uri: chrome.identity.getRedirectURL(), scope: SCOPE, state, ...params,
  })}`;
  const back = await chrome.identity.launchWebAuthFlow({ url, ...options });
  if (!back) throw new Error("launchWebAuthFlow không trả về URL.");
  const u = new URL(back);
  const query = Object.fromEntries(u.searchParams);
  const hash = Object.fromEntries(new URLSearchParams(u.hash.slice(1)));
  const got = { ...query, ...hash };
  const shape = { query: Object.keys(query), fragment: Object.keys(hash), state: got.state === undefined ? "không trả về" : got.state === state ? "khớp" : "SAI" };
  if (shape.state === "SAI") throw new Error("state trả về không khớp.");
  if (got.error) throw Object.assign(new Error(`Google trả về: ${got.error}`), { shape });
  return { got, shape };
}

const keep = (token, expires) =>
  chrome.storage.session.set({ token, exp: Date.now() + (Number(expires) || 3600) * 1000 });

/** Chọn thư mục. mode "token": nhận token ngay; mode "code": đổi mã bằng PKCE, không có client_secret. */
export async function pickFolder({ mode, foldersOnly }) {
  const params = { prompt: "consent", trigger_onepick: "true", allow_folder_selection: "true", response_type: mode };
  if (foldersOnly) params.mimetypes = FOLDER;
  let verifier;
  if (mode === "code") {
    verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    Object.assign(params, {
      access_type: "offline", code_challenge_method: "S256",
      code_challenge: b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
    });
  }
  const { got, shape } = await flow(params, { interactive: true });
  const ids = (got.picked_file_ids ?? "").split(",").filter(Boolean);
  let exchange;
  if (got.access_token) await keep(got.access_token, got.expires_in);
  else if (got.code) {
    const r = await fetch(TOKEN, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "authorization_code", code: got.code, code_verifier: verifier ?? "", client_id: await clientId(), redirect_uri: chrome.identity.getRedirectURL() }),
    });
    const j = await r.json();
    exchange = { http: r.status, error: j.error, error_description: j.error_description, refresh_token: j.refresh_token ? "có" : "không" };
    if (j.access_token) await keep(j.access_token, j.expires_in);
  }
  return { ids, shape, scope: got.scope, exchange, hasToken: !!(got.access_token || exchange?.http === 200) };
}

/** Lấy token mới mà không hiện gì. Thử không kèm tài khoản trước; nếu lỗi thì kèm login_hint. */
export async function silentToken() {
  const { email } = await chrome.storage.local.get("email");
  const tries = [];
  for (const hint of email ? [null, email] : [null]) {
    try {
      const { got, shape } = await flow(
        { prompt: "none", response_type: "token", ...(hint && { login_hint: hint }) },
        { interactive: false, abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 15000 },
      );
      if (!got.access_token) throw Object.assign(new Error("Không có access_token."), { shape });
      await keep(got.access_token, got.expires_in);
      return { how: hint ? "kèm login_hint" : "không kèm login_hint", expires_in: got.expires_in, tries };
    } catch (e) {
      tries.push(`${hint ? "kèm" : "không kèm"} login_hint: ${errText(e)}`);
    }
  }
  throw new Error(tries.join(" | "));
}

async function call(path, init = {}) {
  const { token } = await chrome.storage.session.get("token");
  if (!token) throw new Error("Chưa có token.");
  const r = await fetch(API + path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(`HTTP ${r.status}: ${j.error?.errors?.[0]?.reason ?? ""} ${j.error?.message ?? ""}`.trim());
  }
  return r;
}
const json = async (path, init) => (await call(path, init)).json();
const ALL = "supportsAllDrives=true";

export const drive = {
  email: async () => (await json("/drive/v3/about?fields=user(emailAddress)")).user?.emailAddress,
  meta: (id) => json(`/drive/v3/files/${id}?${ALL}&fields=id,name,mimeType,ownedByMe,isAppAuthorized,driveId,capabilities(canAddChildren,canListChildren)`),
  children: async (id) => (await json(`/drive/v3/files?${new URLSearchParams({
    q: `'${id}' in parents and trashed=false`, fields: "files(id,name,mimeType,appProperties)", pageSize: "100",
    supportsAllDrives: "true", includeItemsFromAllDrives: "true",
  })}`)).files,
  mkdir: (name, parent) => json(`/drive/v3/files?${ALL}&fields=id,parents`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent], appProperties: { k: name } }),
  }),
  create: (name, parent, text, type = "text/plain") => {
    const b = `khochat${crypto.randomUUID()}`;
    const meta = JSON.stringify({ name, parents: [parent], appProperties: { k: name } });
    return json(`/upload/drive/v3/files?uploadType=multipart&${ALL}&fields=id,parents`, {
      method: "POST", headers: { "Content-Type": `multipart/related; boundary=${b}` },
      body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: ${type}; charset=UTF-8\r\n\r\n${text}\r\n--${b}--`,
    });
  },
  update: (id, text, type = "application/json") => json(`/upload/drive/v3/files/${id}?uploadType=media&${ALL}&fields=id,modifiedTime`, {
    method: "PATCH", headers: { "Content-Type": `${type}; charset=UTF-8` }, body: text,
  }),
  read: async (id) => (await call(`/drive/v3/files/${id}?alt=media&${ALL}`)).text(),
};
