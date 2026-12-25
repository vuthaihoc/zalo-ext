/** Các mẫu để nối một nơi lưu: thư mục, Google Drive, S3. Nối chỉ là thử vào được và nhớ địa chỉ, dùng nó vào việc gì thì chọn sau. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { send } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import { hasChromeLogin, redirectUrl } from "../storage/google.ts";
import { CHROME, connectDrive, keyFor, loadDrive, originOf, placeOf, sameHome, sealSpot, type Conn, type Kind, type Next, type SignIn, type Spot } from "../storage/place.ts";
import { checkS3, cleanConfig, type S3Config } from "../storage/s3.ts";
import { lookInto, pickHome, SUB, type Found } from "../storage/sealed.ts";
import { readTicket, type Own, type Ticket } from "../storage/ticket.ts";
import { useStored, type Home } from "./hooks.ts";

declare global { interface Window { showDirectoryPicker(o: { id: string; mode: "readwrite" }): Promise<FileSystemDirectoryHandle> } }
export type Note = { text: string; bad?: true } | null;
/** Lời báo kết quả. Có thể nằm ngoài tầm nhìn vì trang dài, nên cuộn tới nó */
export function Said({ note }: { note: Note }) {
  const at = useRef<HTMLParagraphElement>(null);
  useEffect(() => { at.current?.scrollIntoView({ block: "nearest" }); }, [note]); // Chrome mới trả về Promise, không để lọt ra làm hàm dọn dẹp
  return note && <p ref={at} role="status" className={note.bad ? "bad" : "good"}>{note.text}</p>;
}

/** Đầu khung của một nơi lưu: tên vai, có mã hoá không, nằm ở đâu, và tài khoản Google nào đang giữ */
export function Head({ title, spot }: { title: string; spot?: Spot }) {
  const place = spot && placeOf(spot);
  return (
    <>
      <div className="head"><h2>{title}</h2>{place && <span className={place.sealed ? "seal on" : "seal"}>{place.sealed ? "Có mã hoá" : "Không mã hoá"}</span>}</div>
      {place && <p><strong>{place.kind === "local" && "Thư mục "}{place.path}</strong></p>}
      {spot?.kind === "drive" && <p className="hint">Tài khoản Google: <strong>{spot.config.email}</strong>. <Out to={`https://drive.google.com/drive/folders/${spot.config.rootId}`}>Mở thư mục trên Drive</Out></p>}
    </>
  );
}

/** first: chưa có kho chính. more: nối thêm, thường là để làm bản sao */
export const KINDS: Partial<Record<Kind, [name: string, first: string, more: string]>> = {
  local: ["Thư mục trên máy này", "Không cần tài khoản. Hỏng máy là mất, trừ khi có bản sao ở nơi khác.", "Chỉ đáng dùng khi thư mục nằm trên ổ cứng rời hoặc ổ mạng. Cùng một ổ đĩa thì hỏng là mất cả hai."],
  ...(__DRIVE__ && { drive: ["Google Drive", "Xem được trên điện thoại, dùng từ nhiều máy, tự ghi không cần hỏi lại quyền.", "Hỏng máy vẫn còn. Tự ghi, không cần hỏi lại quyền."] as [string, string, string] }),
  s3: ["Kho S3", "AWS, Cloudflare R2, MinIO, Backblaze… Dùng được từ nhiều máy, tự ghi không cần hỏi lại quyền.", "AWS, Cloudflare R2, MinIO, Backblaze… Hỏng máy vẫn còn. Tự ghi, không cần hỏi lại quyền."],
};

export interface FormProps {
  /** Nơi đang sửa. null là nối nơi mới */
  spot: Spot | null;
  /** Đọc được từ chuỗi xác thực, để điền sẵn vào mẫu */
  ticket?: Ticket | null;
  /** Những nơi đã nối */
  list: Conn[];
  setNote: (n: Note) => void;
  /** Đã thử vào được. seal: xem settle */
  enter: (s: Next, found: Found, seal: boolean | null) => Promise<void>;
}

/** Chọn loại nơi lưu rồi điền mẫu của loại đó. Đang sửa một nơi thì loại đã rõ */
export function PlaceForm({ first, ...props }: FormProps & { first: Kind }) {
  const [picked, setPicked] = useState<Kind | "ticket">(first), [ticket, setTicket] = useState<Ticket | null>(null), kind = props.spot?.kind ?? picked;
  const pick = (k: Kind | "ticket") => { setPicked(k); setTicket(null); props.setNote(null); };
  const use = (t: Ticket) => { setTicket(t); setPicked(t.kind); props.setNote({ text: `Đã điền theo chuỗi. Xem lại ${t.kind === "s3" ? "địa chỉ và thư mục" : "tên thư mục"}, sửa nếu cần, rồi bấm nút ở cuối mẫu.` }); };
  return (
    <>
      {!props.spot && (
        <div className="kinds" role="radiogroup" aria-label="Loại nơi lưu">
          {(Object.entries(KINDS) as [Kind, [string, string, string]][]).map(([k, texts]) => (
            <label key={k} className="check"><input type="radio" name="kind" checked={kind === k} onChange={() => pick(k)} /><span>{texts[0]}<small>{texts[props.list.length ? 2 : 1]}</small></span></label>
          ))}
          <label className="check"><input type="radio" name="kind" checked={kind === "ticket"} onChange={() => pick("ticket")} /><span>Từ chuỗi xác thực<small>Chép từ thẻ của một nơi đã nối, ở máy này hay máy khác. Mẫu được điền sẵn, bạn vẫn sửa được.</small></span></label>
        </div>
      )}
      {kind === "ticket" ? <TicketForm use={use} setNote={props.setNote} /> : kind === "local" ? <FolderForm {...props} /> : __DRIVE__ && kind === "drive" ? <DriveForm {...props} ticket={ticket} /> : <S3Form {...props} ticket={ticket} />}
    </>
  );
}

/** Dán đúng thì sang luôn mẫu đã điền sẵn, khỏi phải bấm */
function TicketForm({ use, setNote }: { use: (t: Ticket) => void; setNote: FormProps["setNote"] }) {
  const [text, setText] = useState("");
  const read = (text: string) => { const t = readTicket(text); if (!__DRIVE__ && t.kind === "drive") throw new Error("Bản extension này không lưu được lên Google Drive."); return t; };
  const type = (value: string) => { setText(value); setNote(null); let t; try { t = read(value); } catch { return; } use(t); };
  const submit = (e: FormEvent) => { e.preventDefault(); try { use(read(text)); } catch (x) { setNote({ text: messageOf(x), bad: true }); } };
  return (
    <form className="s3" onSubmit={submit}>
      <label>Chuỗi xác thực
        <input type="password" value={text} placeholder="zalokeep1_…" required autoFocus autoComplete="off" spellCheck={false} onChange={(e) => type(e.target.value)} />
        <small>Lấy ở thẻ của nơi đã nối, bấm "Chép chuỗi xác thực". Chỉ dán chuỗi của chính bạn: backup sẽ được gửi tới kho ghi trong đó.</small>
      </label>
      <div className="row"><button className="main">Điền vào mẫu</button></div>
    </form>
  );
}

/**
 * Vừa kết nối được tới một nơi: phải biết ở đó để thường hay mã hoá rồi mới dùng.
 * seal: người dùng có tích ô mã hoá không; null khi mẫu không có ô đó. list: những nơi đã nối. ask: phải hỏi mật khẩu trước.
 */
export async function settle(next: Next, found: Found, seal: boolean | null, list: Conn[]): Promise<{ spot: Next; accounts: number } | { bad: string } | { ask: true }> {
  const coded = !!found.lock || found.strange.length > 0;
  if (!coded && !seal) return { spot: next, accounts: found.accounts };
  if (seal === false) for (const c of list) if (c.spot.seal && (await sameHome(c.spot, next))) return { bad: "Nơi này đang chứa bản mã hoá. Muốn có bản thường thì điền một thư mục khác và bỏ tích ô mã hoá, rồi chép sang đó." };
  if (!coded && found.accounts) return { bad: "Nơi này đang có bản backup không mã hoá. Hãy điền một thư mục khác cho bản mã hoá." };
  const key = await keyFor(found);
  return key ? sealSpot(next, key) : { ask: true };
}

const SealSwitch = ({ on, set, where, more }: { on: boolean; set: (on: boolean) => void; where: string; /** Đã nối nơi khác */ more: boolean }) => (
  <label className="check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>Mã hoá trước khi gửi đi
    <small>{on ? `${where} không đọc được tin nhắn, ảnh hay tên file. Đổi lại, bạn chỉ xem được bằng ZaloKeep Pro, không mở trực tiếp trên điện thoại hay phần mềm khác.${more ? " Chỉ nơi này được mã hoá, những nơi khác vẫn để như cũ." : ""}` : `Đang tắt: ai vào được kho này thì đọc được tin nhắn và ảnh.`}</small></span></label>
);

function FolderForm({ list, setNote, enter }: FormProps) {
  const pick = async () => {
    try {
      const folder = await window.showDirectoryPicker({ id: list.length ? "khochat-ban-sao" : "khochat", mode: "readwrite" }), next: Next = { kind: "local", folder }, p = placeOf(next);
      if ((await p.allowed()) !== "granted" && (await p.allow()) !== "granted") return setNote({ text: `Chrome chưa cho dùng thư mục "${folder.name}". Bấm lại nút để thử lần nữa.`, bad: true });
      await enter(next, await lookInto(p.open()), null);
    } catch (e) {
      setNote((e as Error).name === "AbortError"
        ? { text: "Chưa chọn thư mục nào. Nếu Chrome từ chối thư mục bạn chọn (Documents, Downloads, Desktop), hãy tạo một thư mục con rồi chọn thư mục con đó.", bad: true }
        : { text: `Không dùng được thư mục này: ${messageOf(e)}`, bad: true });
    }
  };
  // Brave và vài trình duyệt khác tắt sẵn tính năng này
  if (!("showDirectoryPicker" in window)) return <p className="warn">Trình duyệt này không cho extension ghi vào thư mục trên máy. Với Brave, mở <code>brave://flags/#file-system-access-api</code>, chọn Enabled rồi khởi động lại. Hoặc dùng {__DRIVE__ && "Google Drive, "}kho S3.</p>;
  return (
    <>
      {list.length ? <p className="hint">Thư mục trên máy thì chưa mã hoá được. Dùng ổ rời làm bản sao thì khi rút ổ ra, bản sao đợi, cắm lại sẽ chép tiếp.</p> : <p>Chọn một thư mục trên máy, ví dụ <strong>Documents/ZaloKeep</strong>.</p>}
      <div className="row"><button className="main" onClick={pick}>Chọn thư mục</button></div>
    </>
  );
}

/** Kho chính là thư mục trên máy: Chrome đã cho ghi chưa, và có cho ghi cả khi không mở trang nào không */
export function FolderAccess({ home, held, setNote, reload }: { home: Home; /** Đang có phần giữ tạm đợi ghi */ held: boolean; setNote: (n: Note) => void; reload: () => Promise<void> }) {
  /** "maybe": vừa cho phép xong, phải đợi mọi trang đóng mới biết là "lần này" hay "mỗi lần" */
  const always = useStored<boolean | "maybe">("local", "folderAlways");
  const allow = async () => {
    const ok = (await home.place.allow()) === "granted";
    if (ok) { await chrome.storage.local.set({ folderAlways: "maybe" }); if (held) void send({ to: "bg", type: "start", kind: "today" }); }
    setNote(ok ? held ? { text: "Đã có quyền ghi. Đang ghi phần giữ tạm vào thư mục." } : null : { text: "Chrome chưa cho phép ghi. Bấm lại nút để thử lần nữa, hoặc chọn thư mục khác.", bad: true });
    await reload();
  };
  if (always === undefined) return null;
  if (home.state !== "granted") return (
    <div className="note">
      <p><strong>Khi Chrome hỏi, chọn "Cho phép mỗi lần truy cập"</strong> (Allow on every visit) để tự động backup ghi được.</p>
      <button className="main" onClick={allow}>Cho phép ghi lại</button>
    </div>
  );
  if (always === true) return <p className="good">✓ Chrome đã cho extension tự ghi, kể cả khi không mở trang nào.</p>;
  if (always === "maybe") return (
    <div className="note">
      <p><strong>Đã có quyền ghi.</strong> Chrome chỉ cho biết quyền này có lâu dài không khi mọi trang của extension đã đóng. Bấm nút để đóng, kiểm tra rồi tự mở lại, mất khoảng 10 giây.</p>
      <button onClick={() => void send({ to: "bg", type: "reopen" })}>Kiểm tra</button>
    </div>
  );
  return (
    <div className="note">
      <p><strong>Để tự động backup ghi được, cần thêm một bước.</strong> Hiện Chrome chỉ cho ghi khi trang này hoặc bảng bên cạnh còn mở. Bấm nút dưới, extension sẽ đóng cả hai rồi mở lại trang này. Khi đó bấm "Cho phép ghi lại" và chọn "Cho phép mỗi lần truy cập".</p>
      <button onClick={() => void send({ to: "bg", type: "reopen" })}>Bắt đầu</button>
    </div>
  );
}

export const CONSOLE = "https://console.cloud.google.com";
export const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

const OWN: [keyof Own, string, string, string][] = [
  ["clientId", "Client ID", "….apps.googleusercontent.com", "Dùng nhiều máy thì điền cùng một Client ID, để các máy thấy chung một kho."],
  ["clientSecret", "Client secret", "", "Chỉ cất trong extension trên máy này."],
  ["refreshToken", "Refresh token (không bắt buộc)", "", "Để trống thì cửa sổ đăng nhập Google sẽ mở ra. Đã có sẵn refresh token của Client ID này thì dán vào đây, khỏi phải đăng nhập."],
];

function DriveForm({ spot, ticket, list, setNote, enter }: FormProps) {
  const oneClick = hasChromeLogin(), mine = spot?.kind === "drive" ? spot : null, from = ticket?.kind === "drive" ? ticket : null;
  const [form, setForm] = useState<Own & { path: string }>();
  const [by, setBy] = useState<SignIn["by"]>(oneClick && !from?.own ? "chrome" : "own"), [seal, setSeal] = useState(mine ? !!mine.seal : from ? from.seal : list.length > 0);
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
  useEffect(() => {
    if (from?.own) return setForm({ ...from.own, path: from.path });
    void loadDrive(mine?.config).then((d) => {
      const own = !!d && d.config.clientId !== CHROME;
      if (mine) setBy(own || !oneClick ? "own" : "chrome");
      setForm({ clientId: own ? d.config.clientId : "", clientSecret: d?.clientSecret ?? "", refreshToken: d?.refreshToken ?? "", path: mine?.config.path ?? from?.path ?? (list.some((c) => c.spot.kind === "drive") ? "ZaloKeep-ban-sao" : "ZaloKeep") });
    });
  }, []);
  if (!form) return null;
  const pasted = by === "own" && !!form.refreshToken.trim();
  const attempt = async (say: string, fn: () => Promise<void>) => {
    setBusy(true);
    setNote({ text: say });
    try { await fn(); } catch (x) { setNote({ text: messageOf(x), bad: true }); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void attempt(pasted ? "Đang thử đăng nhập, ghi và đọc…" : "Đang đợi bạn đăng nhập Google…", async () => {
      const { config, found, above } = await connectDrive(by === "chrome" ? { by } : { by, clientId: form.clientId, clientSecret: form.clientSecret, refreshToken: form.refreshToken }, form.path, seal);
      await enter({ kind: "drive", config, ...(above && { above: { kind: "drive", config: above } }) }, found, seal);
    });
  };
  const copyUrl = () => void navigator.clipboard.writeText(redirectUrl()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  const guide = (
    <ol className="guide">
      <li>Mở <Out to={`${CONSOLE}/projectcreate`}>Google Cloud</Out>, tạo một dự án, đặt tên gì cũng được. Miễn phí, không cần thẻ.</li>
      <li>Mở trang <Out to={`${CONSOLE}/apis/library/drive.googleapis.com`}>Google Drive API</Out>, bấm <b>Enable</b>.</li>
      <li>Mở <Out to={`${CONSOLE}/auth/overview`}>Google Auth Platform</Out>, bấm <b>Get started</b>. Điền tên và email của bạn, phần Audience chọn <b>External</b>.</li>
      <li>Vào mục <Out to={`${CONSOLE}/auth/audience`}>Audience</Out>, bấm <b>Publish app</b>. Bỏ qua bước này thì cứ 7 ngày lại phải đăng nhập lại.</li>
      <li>Vào mục <Out to={`${CONSOLE}/auth/clients`}>Clients</Out>, bấm <b>Create client</b>, chọn loại <b>Web application</b>. Ở phần <b>Authorized redirect URIs</b>, thêm địa chỉ này:
        <span className="copy"><code>{redirectUrl()}</code><button type="button" onClick={copyUrl}>{copied ? "Đã chép" : "Chép"}</button></span></li>
      <li>Bấm <b>Create</b>, rồi chép <b>Client ID</b> và <b>Client secret</b> vào hai ô dưới đây. Chép ngay, vì Google chỉ hiện Client secret một lần.</li>
    </ol>
  );
  return (
    <form className="s3" onSubmit={submit}>
      {from?.email && !pasted && <p className="hint">Hãy đăng nhập bằng <strong>{from.email}</strong>: tài khoản khác không thấy thư mục này.{!from.own && !oneClick && " Nơi này trước đây đăng nhập bằng tài khoản Google trong Chrome, còn trình duyệt này không có cách đó. Dùng Client ID riêng thì không thấy được backup cũ."}</p>}
      {oneClick && (
        <div className="kinds by" role="radiogroup" aria-label="Cách đăng nhập Google">
          <p>Cách đăng nhập</p>
          <label className="check"><input type="radio" name="by" checked={by === "chrome"} onChange={() => { setBy("chrome"); setNote(null); }} /><span>Tài khoản Google trong Chrome<small>Bấm một nút là xong.</small></span></label>
          <label className="check"><input type="radio" name="by" checked={by === "own"} onChange={() => { setBy("own"); setNote(null); }} /><span>Client ID của riêng bạn<small>Cho người đã quen Google Cloud, hoặc khi trình duyệt không đăng nhập được bằng cách trên.</small></span></label>
        </div>
      )}
      {by === "own" && <>
        {mine || from?.own ? <details><summary>Cách tạo Client ID</summary>{guide}</details> : guide}
        {OWN.map(([k, label, example, help]) => (
          <label key={k}>{label}
            <input type={k === "clientId" ? "text" : "password"} value={form[k]} placeholder={example} required={k !== "refreshToken"} autoComplete="off" spellCheck={false} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            <small>{help}</small>
          </label>
        ))}
      </>}
      <label>Tên thư mục trên Drive
        <input value={form.path} placeholder="ZaloKeep" autoComplete="off" spellCheck={false} onChange={(e) => setForm({ ...form, path: e.target.value })} />
        <small>Extension tự tạo thư mục này và chỉ xin quyền với những gì nó tạo ra, không thấy các file khác trong Drive. Tạo xong, bạn kéo nó đi chỗ khác hay đổi tên đều được.</small>
      </label>
      <SealSwitch on={seal} set={setSeal} where="Google và người được chia sẻ thư mục" more={list.length > 0} />
      <p className="hint">Tin nhắn, ảnh và tệp được gửi thẳng từ máy này lên Google Drive của bạn, không qua máy chủ nào khác.</p>
      <div className="row"><button className="main" disabled={busy}>{pasted ? (mine ? "Kiểm tra và lưu lại" : "Kiểm tra và nối") : mine ? "Đăng nhập và lưu lại" : "Đăng nhập Google và nối"}</button></div>
    </form>
  );
}

const EMPTY: S3Config = { endpoint: "", region: "", bucket: "", prefix: "", accessKeyId: "", secretAccessKey: "" };
const FIELDS: [keyof S3Config, string, string, string?][] = [
  ["endpoint", "Địa chỉ máy chủ", "https://<mã tài khoản>.r2.cloudflarestorage.com", "Để trống nếu dùng AWS."],
  ["region", "Vùng", "ap-southeast-1", "Cần với AWS. R2 và MinIO để trống được."],
  ["bucket", "Bucket", "my-bucket"],
  ["prefix", "Thư mục trong bucket", "ca-nhan/zalo", "Để trống thì lưu ngay ở gốc bucket."],
  ["accessKeyId", "Access key", ""],
  ["secretAccessKey", "Secret key", "", "Chỉ cất trong extension trên máy này. Nên tạo khoá riêng, chỉ có quyền với thư mục trên."],
];

/** Quyền vừa đủ cho khoá của extension: đọc, ghi trong đúng thư mục, không có quyền xoá */
function policyFor(bucket: string, prefix: string) {
  const b = `arn:aws:s3:::${bucket.trim() || "my-bucket"}`, dir = prefix.trim().replace(/^\/+|\/+$/g, "");
  return JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      { Effect: "Allow", Action: "s3:ListBucket", Resource: b, ...(dir && { Condition: { StringLike: { "s3:prefix": [`${dir}/*`] } } }) },
      { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject", "s3:AbortMultipartUpload"], Resource: `${b}/${dir ? `${dir}/` : ""}*` },
    ],
  }, null, 2);
}

function S3Form({ spot, ticket, list, setNote, enter }: FormProps) {
  const mine = spot?.kind === "s3" ? spot : null, from = ticket?.kind === "s3" ? ticket : null;
  const [form, setForm] = useState<S3Config>(mine?.config ?? from?.config ?? EMPTY);
  const [busy, setBusy] = useState(false), [seal, setSeal] = useState(mine ? !!mine.seal : from ? from.seal : list.length > 0);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let clean: S3Config;
    try { clean = cleanConfig(form); } catch { return setNote({ text: "Địa chỉ máy chủ không hợp lệ. Ví dụ đúng: https://s3.example.com", bad: true }); }
    // Phải xin quyền ngay trong cú bấm, trước mọi việc khác
    const ok = await chrome.permissions.request({ origins: [originOf(clean)] }).catch(() => false);
    if (!ok) return setNote({ text: `Chrome chưa cho extension kết nối tới ${new URL(clean.endpoint).host}. Bấm lại và chọn Cho phép.`, bad: true });
    setBusy(true);
    setNote({ text: "Đang thử ghi và đọc…" });
    try {
      const here = await checkS3(clean), { config, found } = await pickHome(here, seal, () => checkS3({ ...here.config, prefix: `${here.config.prefix}${SUB}/` }));
      setForm(config);
      const above = found !== here.found && here.found.accounts ? { above: { kind: "s3" as const, config: here.config } } : {};
      await enter({ kind: "s3", config, ...above }, found, seal);
    } catch (x) { setNote({ text: messageOf(x), bad: true }); } finally { setBusy(false); }
  };
  const plain = /^http:\/\//i.test(form.endpoint.trim()) && !/^http:\/\/(localhost|127\.|\[::1\])/i.test(form.endpoint.trim());
  return (
    <form className="s3" onSubmit={submit}>
      {FIELDS.map(([k, label, example, help]) => (
        <label key={k}>{label}
          <input type={k === "secretAccessKey" ? "password" : "text"} value={form[k]} placeholder={example} required={k === "bucket" || k === "accessKeyId" || k === "secretAccessKey"} autoComplete="off" spellCheck={false} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          {help && <small>{help}</small>}
        </label>
      ))}
      <SealSwitch on={seal} set={setSeal} where="Nhà cung cấp kho" more={list.length > 0} />
      <details><summary>Quyền cần cho khoá này</summary>
        <p className="hint">Dán đoạn này vào phần policy của khoá ở AWS hoặc MinIO. Với R2, chọn quyền "Object Read &amp; Write" cho đúng bucket.</p>
        <pre>{policyFor(form.bucket, form.prefix)}</pre>
      </details>
      {plain && <p className="warn">Địa chỉ http không mã hoá: ai ở giữa đường mạng cũng đọc được tin nhắn. Hãy dùng https nếu máy chủ không nằm trong mạng riêng của bạn.</p>}
      <div className="row"><button className="main" disabled={busy}>{mine ? "Kiểm tra và lưu lại" : "Kiểm tra và nối"}</button></div>
    </form>
  );
}
