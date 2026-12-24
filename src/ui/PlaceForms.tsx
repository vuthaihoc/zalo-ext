/** Các mẫu điền một nơi lưu: thư mục, Google Drive, S3. Kho chính và bản sao dùng chung. */
import { useEffect, useState, type FormEvent } from "react";
import { send } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import { hasChromeLogin, redirectUrl } from "../storage/google.ts";
import { CHROME, connectDrive, keyFor, lastFolder, loadDrive, loadS3, originOf, placeOf, sameHome, sealSpot, signInAgain, type DriveConfig, type Kind, type Next, type SignIn, type Spot } from "../storage/place.ts";
import { checkS3, cleanConfig, type S3Config } from "../storage/s3.ts";
import { lookInto, pickHome, SUB, type Found } from "../storage/sealed.ts";
import { useStored, type Home } from "./hooks.ts";

declare global { interface Window { showDirectoryPicker(o: { id: string; mode: "readwrite" }): Promise<FileSystemDirectoryHandle> } }
export type Note = { text: string; bad?: true } | null;
export const Said = ({ note }: { note: Note }) => note && <p role="status" className={note.bad ? "bad" : "good"}>{note.text}</p>;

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

const KINDS: Partial<Record<Kind, [name: string, main: string, copy: string]>> = {
  local: ["Thư mục trên máy này", "Không cần tài khoản. Hỏng máy là mất, trừ khi có bản sao ở nơi khác.", "Chỉ đáng dùng khi thư mục nằm trên ổ cứng rời hoặc ổ mạng. Cùng một ổ đĩa thì hỏng là mất cả hai."],
  ...(__DRIVE__ && { drive: ["Google Drive", "Xem được trên điện thoại, dùng từ nhiều máy, tự ghi không cần hỏi lại quyền.", "Hỏng máy vẫn còn. Tự chép, không cần hỏi lại quyền."] as [string, string, string] }),
  s3: ["Kho S3", "AWS, Cloudflare R2, MinIO, Backblaze… Dùng được từ nhiều máy, tự ghi không cần hỏi lại quyền.", "AWS, Cloudflare R2, MinIO, Backblaze… Hỏng máy vẫn còn. Tự chép, không cần hỏi lại quyền."],
};

export interface FormProps {
  /** Mẫu này đang điền cho nơi nào */
  role: "main" | "copy";
  /** Nơi đang dùng cho vai đó, nếu cùng loại với mẫu */
  spot: Spot | null;
  /** Nơi đang dùng không còn vào được, phải cho phép hoặc đăng nhập lại */
  lost: boolean;
  /** Đang có phần giữ tạm đợi ghi vào kho chính */
  held: boolean;
  setNote: (n: Note) => void;
  enter: (s: Next, found: Found, seal: boolean | null, said: (accounts: number) => string) => Promise<void>;
  reload: () => Promise<void>;
}

/** Chọn loại nơi lưu rồi điền mẫu của loại đó */
export function PlaceForm({ first, ...props }: Omit<FormProps, "spot"> & { spot: Spot | null; first: Kind }) {
  const [picked, setPicked] = useState<Kind | null>(null), kind = picked ?? props.spot?.kind ?? first, i = props.role === "main" ? 1 : 2;
  const mine = { ...props, spot: props.spot?.kind === kind ? props.spot : null };
  // Đổi nơi lưu xong thì mẫu phải nạp lại, để không còn hiện nơi cũ
  const key = mine.spot ? placeOf(mine.spot).id : kind;
  return (
    <>
      <div className="kinds" role="radiogroup" aria-label={props.role === "main" ? "Loại nơi lưu" : "Loại nơi giữ bản sao"}>
        {(Object.entries(KINDS) as [Kind, [string, string, string]][]).map(([k, texts]) => (
          <label key={k} className="check"><input type="radio" name={`kind-${props.role}`} checked={kind === k} onChange={() => { setPicked(k); props.setNote(null); }} /><span>{texts[0]}{props.spot?.kind === k && <em> đang dùng</em>}<small>{texts[i]}</small></span></label>
        ))}
      </div>
      {kind === "local" ? <FolderForm {...mine} /> : __DRIVE__ && kind === "drive" ? <DriveForm key={key} {...mine} /> : <S3Form key={key} {...mine} />}
    </>
  );
}

/**
 * Vừa kết nối được tới một nơi: phải biết ở đó để thường hay mã hoá rồi mới dùng.
 * seal: người dùng có tích ô mã hoá không; null khi mẫu không có ô đó. now: nơi đang dùng cho cùng vai. ask: phải hỏi mật khẩu trước.
 */
export async function settle(next: Next, found: Found, seal: boolean | null, now: Spot | null): Promise<{ spot: Next; accounts: number } | { bad: string } | { ask: true }> {
  const coded = !!found.lock || found.strange.length > 0;
  if (!coded && !seal) return { spot: next, accounts: found.accounts };
  if (seal === false && now?.seal && (await sameHome(now, next))) return { bad: "Nơi này đang chứa bản mã hoá. Muốn về bản thường thì điền một thư mục khác và bỏ tích ô mã hoá, bản backup sẽ được chép sang đó." };
  if (!coded && found.accounts) return { bad: "Nơi này đang có bản backup không mã hoá. Hãy điền một thư mục khác cho bản mã hoá." };
  const key = await keyFor(found);
  return key ? sealSpot(next, key) : { ask: true };
}

const joined = (accounts: number) => (accounts ? `Ở đó đã có backup của ${accounts} tài khoản Zalo, bản sao sẽ gộp vào, không làm mất gì ở đó.` : "Bản sao sẽ nằm ở đây.");

const SealSwitch = ({ on, set, where, copy }: { on: boolean; set: (on: boolean) => void; where: string; copy: boolean }) => (
  <label className="check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>Mã hoá trước khi gửi đi
    <small>{on ? `${where} không đọc được tin nhắn, ảnh hay tên file. Đổi lại, bạn chỉ xem được bằng ZaloKeep Pro, không mở trực tiếp trên điện thoại hay phần mềm khác.${copy ? " Chỉ bản sao được mã hoá, kho chính vẫn để như cũ." : ""}` : `Đang tắt: ai vào được kho này thì đọc được tin nhắn và ảnh.`}</small></span></label>
);

function FolderForm({ role, spot, setNote, enter }: FormProps) {
  const [before, setBefore] = useState<FileSystemDirectoryHandle | null>(null);
  const use = async (folder: FileSystemDirectoryHandle, said: string) => {
    const next: Next = { kind: "local", folder }, p = placeOf(next);
    if ((await p.allowed()) !== "granted" && (await p.allow()) !== "granted") return setNote({ text: `Chrome chưa cho dùng thư mục "${folder.name}". Bấm lại nút để thử lần nữa.`, bad: true });
    await enter(next, await lookInto(p.open()), null, () => said);
  };
  const pick = async () => {
    try {
      const handle = await window.showDirectoryPicker({ id: role === "main" ? "khochat" : "khochat-ban-sao", mode: "readwrite" });
      await use(handle, role === "main" ? `Backup sẽ được lưu vào "${handle.name}". Giờ có thể vào mục Backup để chạy lần đầu.` : `Bản sao sẽ nằm ở "${handle.name}".`);
    } catch (e) {
      setNote((e as Error).name === "AbortError"
        ? { text: "Chưa chọn thư mục nào. Nếu Chrome từ chối thư mục bạn chọn (Documents, Downloads, Desktop), hãy tạo một thư mục con rồi chọn thư mục con đó.", bad: true }
        : { text: `Không chọn được thư mục: ${(e as Error).message}`, bad: true });
    }
  };
  useEffect(() => { if (role === "main" && !spot) void lastFolder().then(setBefore); }, [role, spot]);
  // Brave và vài trình duyệt khác tắt sẵn tính năng này
  if (!("showDirectoryPicker" in window)) return <p className="warn">Trình duyệt này không cho extension ghi vào thư mục trên máy. Với Brave, mở <code>brave://flags/#file-system-access-api</code>, chọn Enabled rồi khởi động lại. Hoặc dùng {__DRIVE__ && "Google Drive, "}kho S3.</p>;
  return (
    <>
      {role === "main" ? !spot && !before && <p>Chọn một thư mục trên máy, ví dụ <strong>Documents/ZaloKeep</strong>.</p> : <p className="hint">Bản sao trong thư mục chưa mã hoá được. Khi rút ổ ra thì bản sao đợi, cắm lại sẽ chép tiếp.</p>}
      <div className="row">
        {!spot && before && <button className="main" onClick={() => void use(before, `Đã quay về thư mục "${before.name}".`).catch((e) => setNote({ text: messageOf(e), bad: true }))}>Dùng lại thư mục {before.name}</button>}
        <button className={spot || before ? "" : "main"} onClick={pick}>{before && !spot ? "Chọn thư mục khác" : spot ? "Đổi thư mục" : "Chọn thư mục"}</button>
      </div>
    </>
  );
}

/** Kho chính là thư mục trên máy: Chrome đã cho ghi chưa, và có cho ghi cả khi không mở trang nào không */
export function FolderAccess({ home, held, setNote, reload }: { home: Home } & Pick<FormProps, "held" | "setNote" | "reload">) {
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

const CONSOLE = "https://console.cloud.google.com";
const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

type Own = { clientId: string; clientSecret: string; refreshToken: string };
const OWN: [keyof Own, string, string, string][] = [
  ["clientId", "Client ID", "….apps.googleusercontent.com", "Dùng nhiều máy thì điền cùng một Client ID, để các máy thấy chung một kho."],
  ["clientSecret", "Client secret", "", "Chỉ cất trong extension trên máy này."],
  ["refreshToken", "Refresh token (không bắt buộc)", "", "Để trống thì cửa sổ đăng nhập Google sẽ mở ra. Đã có sẵn refresh token của Client ID này thì dán vào đây, khỏi phải đăng nhập."],
];

function DriveForm({ role, spot, lost, held: wait, setNote, enter, reload }: FormProps) {
  const oneClick = hasChromeLogin(), copy = role === "copy", held = wait && !copy, mine = spot?.kind === "drive" ? spot : null;
  const [form, setForm] = useState<Own & { path: string }>();
  const [saved, setSaved] = useState<DriveConfig>();
  const [by, setBy] = useState<SignIn["by"]>(oneClick ? "chrome" : "own"), [seal, setSeal] = useState(copy ? !mine || !!mine.seal : !!mine?.seal);
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
  useEffect(() => {
    void loadDrive(mine?.config).then((d) => {
      const own = !!d && d.config.clientId !== CHROME;
      setSaved(mine ? d?.config : undefined);
      if (d) setBy(own || !oneClick ? "own" : "chrome");
      setForm({ clientId: own ? d.config.clientId : "", clientSecret: d?.clientSecret ?? "", refreshToken: d?.refreshToken ?? "", path: copy && !mine ? "ZaloKeep-ban-sao" : d?.config.path ?? "ZaloKeep" });
    });
  }, []); // đổi nơi lưu thì mẫu được dựng lại, xem key ở PlaceForm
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
      await enter({ kind: "drive", config, ...(above && { above: { kind: "drive", config: above } }) }, found, seal, (accounts) => `Kết nối tốt${config.email && ` với ${config.email}`}. ${copy ? joined(accounts) : accounts ? `Thư mục này đã có backup của ${accounts} tài khoản Zalo, extension sẽ lưu tiếp vào đó.` : "Backup sẽ được lưu vào đây."}${held ? " Đang ghi phần giữ tạm lên Drive." : ""}`);
    });
  };
  const again = () => void attempt("Đang đợi bạn đăng nhập Google…", async () => {
    await signInAgain(saved!);
    setNote({ text: `Đã đăng nhập lại.${held ? " Đang ghi phần giữ tạm lên Drive." : ""}` });
    if (held) void send({ to: "bg", type: "start", kind: "today" });
    await reload();
  });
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
      {lost && (saved?.clientId === CHROME
        ? <div className="note"><p><strong>Google cần bạn đăng nhập lại.</strong> {copy ? "Trong lúc chờ, backup vẫn chạy, chỉ bản sao phải đợi." : "Trong lúc chờ, tin mới vẫn được giữ tạm trên máy."}</p><button type="button" className="main" disabled={busy} onClick={again}>Đăng nhập lại</button></div>
        : <div className="note"><p><strong>Google không còn nhận lần đăng nhập trước.</strong> {form.refreshToken ? "Dán refresh token mới vào mẫu bên dưới, hoặc xoá ô đó để đăng nhập bằng cửa sổ Google." : "Đăng nhập lại để backup tiếp."} Nếu cứ khoảng 7 ngày lại bị một lần, ứng dụng của bạn còn ở chế độ Testing: mở <Out to={`${CONSOLE}/auth/audience`}>Audience</Out> và bấm <b>Publish app</b>.</p>{!form.refreshToken && <button type="button" className="main" disabled={busy} onClick={again}>Đăng nhập lại</button>}</div>)}
      {oneClick && (
        <div className="kinds by" role="radiogroup" aria-label="Cách đăng nhập Google">
          <p>Cách đăng nhập</p>
          <label className="check"><input type="radio" name="by" checked={by === "chrome"} onChange={() => { setBy("chrome"); setNote(null); }} /><span>Tài khoản Google trong Chrome<small>Bấm một nút là xong.</small></span></label>
          <label className="check"><input type="radio" name="by" checked={by === "own"} onChange={() => { setBy("own"); setNote(null); }} /><span>Client ID của riêng bạn<small>Cho người đã quen Google Cloud, hoặc khi trình duyệt không đăng nhập được bằng cách trên.</small></span></label>
        </div>
      )}
      {by === "own" && <>
        {mine ? <details><summary>Cách tạo Client ID</summary>{guide}</details> : guide}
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
      <SealSwitch on={seal} set={setSeal} where="Google và người được chia sẻ thư mục" copy={copy} />
      <p className="hint">Tin nhắn, ảnh và tệp được gửi thẳng từ máy này lên Google Drive của bạn, không qua máy chủ nào khác.</p>
      <div className="row"><button className={lost ? "" : "main"} disabled={busy}>{pasted ? (mine ? "Kiểm tra và lưu lại" : "Kiểm tra và dùng Drive") : mine ? "Đăng nhập và lưu lại" : "Đăng nhập Google và dùng Drive"}</button></div>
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

function S3Form({ role, spot, held: wait, setNote, enter }: FormProps) {
  const copy = role === "copy", held = wait && !copy, mine = spot?.kind === "s3" ? spot : null;
  const [form, setForm] = useState<S3Config>();
  const [busy, setBusy] = useState(false), [seal, setSeal] = useState(copy ? !mine || !!mine.seal : !!mine?.seal);
  // Bản sao mới thì để trống, vì kho đã điền lần trước thường chính là kho chính
  useEffect(() => { if (mine || copy) setForm(mine?.config ?? EMPTY); else void loadS3().then((c) => setForm(c ?? EMPTY)); }, []);
  if (!form) return null;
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
      await enter({ kind: "s3", config, ...above }, found, seal, (accounts) => `Kết nối tốt. ${copy ? joined(accounts) : accounts ? `Kho này đã có backup của ${accounts} tài khoản, extension sẽ lưu tiếp vào đó.` : "Backup sẽ được lưu vào đây."}${held ? " Đang ghi phần giữ tạm lên kho." : ""}`);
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
      <SealSwitch on={seal} set={setSeal} where="Nhà cung cấp kho" copy={copy} />
      <details><summary>Quyền cần cho khoá này</summary>
        <p className="hint">Dán đoạn này vào phần policy của khoá ở AWS hoặc MinIO. Với R2, chọn quyền "Object Read &amp; Write" cho đúng bucket.</p>
        <pre>{policyFor(form.bucket, form.prefix)}</pre>
      </details>
      {plain && <p className="warn">Địa chỉ http không mã hoá: ai ở giữa đường mạng cũng đọc được tin nhắn. Hãy dùng https nếu máy chủ không nằm trong mạng riêng của bạn.</p>}
      <div className="row"><button className="main" disabled={busy}>{mine ? "Kiểm tra và lưu lại" : "Kiểm tra và dùng kho này"}</button></div>
    </form>
  );
}
