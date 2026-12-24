import { useEffect, useState, type FormEvent } from "react";
import { send, type Held, type MoveState } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import { openLedger } from "../storage/ledger.ts";
import { hasChromeLogin, redirectUrl } from "../storage/google.ts";
import { CHROME, connectDrive, keyFor, lastFolder, loadDrive, loadS3, loadSpot, originOf, placeOf, sameHome, sealSpot, signInAgain, useSpot, type DriveConfig, type Kind, type SignIn, type Spot } from "../storage/place.ts";
import { checkS3, cleanConfig, type S3Config } from "../storage/s3.ts";
import { lookInto, pickHome, SUB, type Found } from "../storage/sealed.ts";
import { useHome, useJob, useStored, type Home } from "./hooks.ts";
import { AskMove, MoveResult, Moving, survey, type Change } from "./Move.tsx";
import { OldCopy, SealCard, SealSteps, type AskSeal } from "./Seal.tsx";

declare global { interface Window { showDirectoryPicker(o: { id: string; mode: "readwrite" }): Promise<FileSystemDirectoryHandle> } }
type Note = { text: string; bad?: true } | null;
const KINDS: Partial<Record<Kind, [string, string]>> = {
  local: ["Thư mục trên máy này", "Không cần tài khoản. Hỏng máy là mất, trừ khi thư mục được sao đi nơi khác."],
  ...(__DRIVE__ && { drive: ["Google Drive", "Xem được trên điện thoại, dùng từ nhiều máy, tự ghi không cần hỏi lại quyền."] as [string, string] }),
  s3: ["Kho S3", "AWS, Cloudflare R2, MinIO, Backblaze… Dùng được từ nhiều máy, tự ghi không cần hỏi lại quyền."],
};

/** Chọn nơi lưu. Mỗi lúc dùng một nơi; đổi nơi không đụng tới dữ liệu đã lưu ở nơi cũ. */
export function PlaceSection() {
  const [home, reload] = useHome();
  const held = useStored<Held>("local", "held"), move = useStored<MoveState>("local", "move"), job = useJob();
  const [picked, setPicked] = useState<Kind | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [change, setChange] = useState<Change | null>(null), [ask, setAsk] = useState<AskSeal | null>(null);
  if (home === undefined || move === undefined || job === undefined) return null;
  if (job?.kind === "move") return <Moving job={job} />;

  const kind = picked ?? home?.place.kind ?? "local", busy = !!job;
  /** Dùng nơi này từ giờ, bỏ mọi việc chuyển kho còn dở */
  const adopt = async (spot: Spot, said: Note = { text: "Đã chuyển. Từ giờ backup được lưu vào đây." }) => {
    await useSpot(spot);
    await openLedger().clear();
    await chrome.storage.local.remove("move");
    // Ghi vào chrome.storage để các trang khác biết mà đọc lại
    await chrome.storage.local.set({ placeName: placeOf(spot).path, folderAlways: spot.kind === "local" ? null : true });
    setChange(null);
    setAsk(null);
    setPicked(null);
    setNote(said);
    await reload();
    if (held && spot.kind !== "local") void send({ to: "bg", type: "start", kind: "today" });
  };
  /** Vừa chọn xong một nơi. Khác nơi đang dùng thì hỏi có chép bản backup sang không. */
  const choose = async (spot: Spot, said: Note) => {
    const now = await loadSpot();
    if (!now || (await sameHome(now, spot))) return adopt(spot, said);
    const inside = now.kind === "local" && spot.kind === "local" ? await now.folder.resolve(spot.folder) : null;
    if (inside && /^(\d+|_logs)$/.test(inside[0] ?? "")) return setNote({ text: "Thư mục này nằm bên trong bản backup đang dùng. Hãy chọn thư mục khác.", bad: true });
    const c = await survey(now, spot);
    if (!c.any && !c.problem) return adopt(spot, said);
    setNote(null);
    setAsk(null);
    setChange(c);
  };
  /** Vừa kết nối được tới một nơi: phải biết ở đó để thường hay mã hoá rồi mới dùng. seal: người dùng có tích ô mã hoá không; null khi mẫu không có ô đó. */
  const enter: FormProps["enter"] = async (spot, found, seal, said) => {
    const now = await loadSpot(), coded = !!found.lock || found.strange.length > 0;
    if (!coded && !seal) return choose(spot, { text: said(found.accounts) });
    if (seal === false && now?.seal && (await sameHome(now, spot))) return setNote({ text: "Nơi này đang chứa bản mã hoá. Muốn về bản thường thì điền một thư mục khác và bỏ tích ô mã hoá, bản backup sẽ được chép sang đó.", bad: true });
    if (!coded && found.accounts) return setNote({ text: "Nơi này đang có bản backup không mã hoá. Hãy điền một thư mục khác cho bản mã hoá.", bad: true });
    const key = await keyFor(found);
    if (!key) { setNote(null); return setAsk({ spot, found, said }); }
    const r = await sealSpot(spot, key);
    await choose(r.spot, { text: said(r.accounts) });
  };
  /** Đổi nơi lưu xong thì mẫu phải nạp lại, để không còn hiện nơi cũ */
  const formKey = home?.place.kind === kind ? home.place.id : kind;
  const props = { home: home?.place.kind === kind ? home : null, held: !!held, setNote, enter, reload }, free = !move || (move.report?.outcome === "done" && !move.report.failed.length);
  return (
    <section>
      <p>{home ? <>Đang lưu vào <strong>{home.place.path}</strong> <span className={home.place.sealed ? "seal on" : "seal"}>{home.place.sealed ? "Có mã hoá" : "Không mã hoá"}</span>. Mỗi tài khoản Zalo có một thư mục con riêng.</> : "Tin nhắn chỉ được ghi vào nơi bạn chọn ở đây, không gửi đi đâu khác."}</p>
      {move && <MoveResult move={move} busy={busy} adopt={(s) => void adopt(s)} close={() => void chrome.storage.local.remove("move")} />}
      {change ? <AskMove change={change} busy={busy} set={setChange} adopt={(s) => void adopt(s)} />
        : free && (
          <>
            {ask && <SealSteps ask={ask} cancel={() => setAsk(null)} done={(spot, accounts) => choose(spot, { text: `${ask.found.lock || ask.found.strange.length ? "Đã mở bản mã hoá." : "Đã bật mã hoá."} ${ask.said(accounts)}` })} />}
            {/* Chỉ giấu mẫu đi, để bấm Huỷ thì những gì đã điền vẫn còn */}
            <div className="kept" hidden={!!ask}>
            <OldCopy key={`old ${home?.place.id}`} />
            {home?.place.sealed && <SealCard key={`seal ${home.place.id}`} busy={busy} />}
            <div className="kinds" role="radiogroup" aria-label="Loại nơi lưu">
              {(Object.entries(KINDS) as [Kind, [string, string]][]).map(([k, [name, about]]) => (
                <label key={k} className="check"><input type="radio" name="kind" checked={kind === k} onChange={() => { setPicked(k); setNote(null); }} /><span>{name}{home?.place.kind === k && <em> đang dùng</em>}<small>{about}</small></span></label>
              ))}
            </div>
            {kind === "local" ? <FolderForm {...props} /> : __DRIVE__ && kind === "drive" ? <DriveForm key={formKey} {...props} /> : <S3Form key={formKey} {...props} />}
            {home && <p className="hint">Đổi sang nơi khác thì được hỏi có chép bản backup đang có sang không. Dữ liệu ở nơi cũ luôn giữ nguyên.</p>}
            </div>
          </>
        )}
      {note && <p role="status" className={note.bad ? "bad" : "good"}>{note.text}</p>}
    </section>
  );
}

interface FormProps { home: Home | null; held: boolean; setNote: (n: Note) => void; enter: (s: Spot, found: Found, seal: boolean | null, said: (accounts: number) => string) => Promise<void>; reload: () => Promise<void> }

const SealSwitch = ({ on, set, where }: { on: boolean; set: (on: boolean) => void; where: string }) => (
  <label className="check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>Mã hoá trước khi gửi đi
    <small>{on ? `${where} không đọc được tin nhắn, ảnh hay tên file. Đổi lại, bạn chỉ xem được bằng ZaloKeep Pro, không mở trực tiếp trên điện thoại hay phần mềm khác.` : `Đang tắt: ai vào được kho này thì đọc được tin nhắn và ảnh.`}</small></span></label>
);

function FolderForm({ home, held, setNote, enter, reload }: FormProps) {
  /** "maybe": vừa cho phép xong, phải đợi mọi trang đóng mới biết là "lần này" hay "mỗi lần" */
  const always = useStored<boolean | "maybe">("local", "folderAlways");
  const [before, setBefore] = useState<FileSystemDirectoryHandle | null>(null);
  const use = async (folder: FileSystemDirectoryHandle, said: string) => {
    const spot: Spot = { kind: "local", folder }, p = placeOf(spot);
    if ((await p.allowed()) !== "granted" && (await p.allow()) !== "granted") return setNote({ text: `Chrome chưa cho dùng thư mục "${folder.name}". Bấm lại nút để thử lần nữa.`, bad: true });
    await enter(spot, await lookInto(p.open()), null, () => said);
  };
  const pick = async () => {
    try {
      const handle = await window.showDirectoryPicker({ id: "khochat", mode: "readwrite" });
      await use(handle, `Backup sẽ được lưu vào "${handle.name}". Giờ có thể vào mục Backup để chạy lần đầu.`);
    } catch (e) {
      setNote((e as Error).name === "AbortError"
        ? { text: "Chưa chọn thư mục nào. Nếu Chrome từ chối thư mục bạn chọn (Documents, Downloads, Desktop), hãy tạo một thư mục con rồi chọn thư mục con đó.", bad: true }
        : { text: `Không chọn được thư mục: ${(e as Error).message}`, bad: true });
    }
  };
  const allow = async () => {
    const ok = home && (await home.place.allow()) === "granted";
    if (ok) { await chrome.storage.local.set({ folderAlways: "maybe" }); if (held) void send({ to: "bg", type: "start", kind: "today" }); }
    setNote(ok ? held ? { text: "Đã có quyền ghi. Đang ghi phần giữ tạm vào thư mục." } : null : { text: "Chrome chưa cho phép ghi. Bấm lại nút để thử lần nữa, hoặc chọn thư mục khác.", bad: true });
    await reload();
  };
  useEffect(() => { if (!home) void lastFolder().then(setBefore); }, [home]);
  if (always === undefined) return null;
  // Brave và vài trình duyệt khác tắt sẵn tính năng này
  if (!("showDirectoryPicker" in window)) return <p className="warn">Trình duyệt này không cho extension ghi vào thư mục trên máy. Với Brave, mở <code>brave://flags/#file-system-access-api</code>, chọn Enabled rồi khởi động lại. Hoặc dùng {__DRIVE__ && "Google Drive, "}kho S3.</p>;
  const granted = home?.state === "granted";
  return (
    <>
      {!home && !before && <p>Chọn một thư mục trên máy, ví dụ <strong>Documents/ZaloKeep</strong>.</p>}
      <div className="row">
        {home && !granted && <button className="main" onClick={allow}>Cho phép ghi lại</button>}
        {!home && before && <button className="main" onClick={() => void use(before, `Đã quay về thư mục "${before.name}".`).catch((e) => setNote({ text: messageOf(e), bad: true }))}>Dùng lại thư mục {before.name}</button>}
        <button className={home || before ? "" : "main"} onClick={pick}>{home ? "Đổi thư mục" : before ? "Chọn thư mục khác" : "Chọn thư mục"}</button>
      </div>
      {home && !granted && <p><strong>Khi Chrome hỏi, chọn "Cho phép mỗi lần truy cập"</strong> (Allow on every visit) để tự động backup ghi được.</p>}
      {granted && always === true && <p className="good">✓ Chrome đã cho extension tự ghi, kể cả khi không mở trang nào.</p>}
      {granted && always === "maybe" && (
        <div className="note">
          <p><strong>Đã có quyền ghi.</strong> Chrome chỉ cho biết quyền này có lâu dài không khi mọi trang của extension đã đóng. Bấm nút để đóng, kiểm tra rồi tự mở lại, mất khoảng 10 giây.</p>
          <button onClick={() => void send({ to: "bg", type: "reopen" })}>Kiểm tra</button>
        </div>
      )}
      {granted && !always && (
        <div className="note">
          <p><strong>Để tự động backup ghi được, cần thêm một bước.</strong> Hiện Chrome chỉ cho ghi khi trang này hoặc bảng bên cạnh còn mở. Bấm nút dưới, extension sẽ đóng cả hai rồi mở lại trang này. Khi đó bấm "Cho phép ghi lại" và chọn "Cho phép mỗi lần truy cập".</p>
          <button onClick={() => void send({ to: "bg", type: "reopen" })}>Bắt đầu</button>
        </div>
      )}
    </>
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

function DriveForm({ home, held, setNote, enter, reload }: FormProps) {
  const oneClick = hasChromeLogin();
  const [form, setForm] = useState<Own & { path: string }>();
  const [saved, setSaved] = useState<DriveConfig>();
  const [by, setBy] = useState<SignIn["by"]>(oneClick ? "chrome" : "own"), [seal, setSeal] = useState(!!home?.place.sealed);
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
  useEffect(() => {
    void loadDrive().then((d) => {
      const own = !!d && d.config.clientId !== CHROME;
      setSaved(d?.config);
      if (d) setBy(own || !oneClick ? "own" : "chrome");
      setForm({ clientId: own ? d.config.clientId : "", clientSecret: d?.clientSecret ?? "", refreshToken: d?.refreshToken ?? "", path: d?.config.path ?? "ZaloKeep" });
    });
  }, [home?.place.id]);
  if (!form) return null;
  const pasted = by === "own" && !!form.refreshToken.trim(), lost = !!home && home.state !== "granted";
  const attempt = async (say: string, fn: () => Promise<void>) => {
    setBusy(true);
    setNote({ text: say });
    try { await fn(); } catch (x) { setNote({ text: messageOf(x), bad: true }); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void attempt(pasted ? "Đang thử đăng nhập, ghi và đọc…" : "Đang đợi bạn đăng nhập Google…", async () => {
      const { config, found } = await connectDrive(by === "chrome" ? { by } : { by, clientId: form.clientId, clientSecret: form.clientSecret, refreshToken: form.refreshToken }, form.path, seal);
      await enter({ kind: "drive", config }, found, seal, (accounts) => `Kết nối tốt${config.email && ` với ${config.email}`}. ${accounts ? `Thư mục này đã có backup của ${accounts} tài khoản Zalo, extension sẽ lưu tiếp vào đó.` : "Backup sẽ được lưu vào đây."}${held ? " Đang ghi phần giữ tạm lên Drive." : ""}`);
    });
  };
  const again = () => void attempt("Đang đợi bạn đăng nhập Google…", async () => {
    await signInAgain(saved!);
    setNote({ text: `Đã đăng nhập lại.${held ? " Đang ghi phần giữ tạm lên Drive." : ""}` });
    if (held) void send({ to: "bg", type: "start", kind: "today" });
    await reload();
  });
  const copy = () => void navigator.clipboard.writeText(redirectUrl()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  const guide = (
    <ol className="guide">
      <li>Mở <Out to={`${CONSOLE}/projectcreate`}>Google Cloud</Out>, tạo một dự án, đặt tên gì cũng được. Miễn phí, không cần thẻ.</li>
      <li>Mở trang <Out to={`${CONSOLE}/apis/library/drive.googleapis.com`}>Google Drive API</Out>, bấm <b>Enable</b>.</li>
      <li>Mở <Out to={`${CONSOLE}/auth/overview`}>Google Auth Platform</Out>, bấm <b>Get started</b>. Điền tên và email của bạn, phần Audience chọn <b>External</b>.</li>
      <li>Vào mục <Out to={`${CONSOLE}/auth/audience`}>Audience</Out>, bấm <b>Publish app</b>. Bỏ qua bước này thì cứ 7 ngày lại phải đăng nhập lại.</li>
      <li>Vào mục <Out to={`${CONSOLE}/auth/clients`}>Clients</Out>, bấm <b>Create client</b>, chọn loại <b>Web application</b>. Ở phần <b>Authorized redirect URIs</b>, thêm địa chỉ này:
        <span className="copy"><code>{redirectUrl()}</code><button type="button" onClick={copy}>{copied ? "Đã chép" : "Chép"}</button></span></li>
      <li>Bấm <b>Create</b>, rồi chép <b>Client ID</b> và <b>Client secret</b> vào hai ô dưới đây. Chép ngay, vì Google chỉ hiện Client secret một lần.</li>
    </ol>
  );
  return (
    <form className="s3" onSubmit={submit}>
      {lost && (saved?.clientId === CHROME
        ? <div className="note"><p><strong>Google cần bạn đăng nhập lại.</strong> Trong lúc chờ, tin mới vẫn được giữ tạm trên máy.</p><button type="button" className="main" disabled={busy} onClick={again}>Đăng nhập lại</button></div>
        : <div className="note"><p><strong>Google không còn nhận lần đăng nhập trước.</strong> {form.refreshToken ? "Dán refresh token mới vào mẫu bên dưới, hoặc xoá ô đó để đăng nhập bằng cửa sổ Google." : "Đăng nhập lại để backup tiếp."} Nếu cứ khoảng 7 ngày lại bị một lần, ứng dụng của bạn còn ở chế độ Testing: mở <Out to={`${CONSOLE}/auth/audience`}>Audience</Out> và bấm <b>Publish app</b>.</p>{!form.refreshToken && <button type="button" className="main" disabled={busy} onClick={again}>Đăng nhập lại</button>}</div>)}
      {home && saved && <p className="hint">Đang dùng tài khoản <strong>{saved.email}</strong>. <Out to={`https://drive.google.com/drive/folders/${saved.rootId}`}>Mở thư mục trên Drive</Out></p>}
      {oneClick && (
        <div className="kinds by" role="radiogroup" aria-label="Cách đăng nhập Google">
          <p>Cách đăng nhập</p>
          <label className="check"><input type="radio" name="by" checked={by === "chrome"} onChange={() => { setBy("chrome"); setNote(null); }} /><span>Tài khoản Google trong Chrome<small>Bấm một nút là xong.</small></span></label>
          <label className="check"><input type="radio" name="by" checked={by === "own"} onChange={() => { setBy("own"); setNote(null); }} /><span>Client ID của riêng bạn<small>Cho người đã quen Google Cloud, hoặc khi trình duyệt không đăng nhập được bằng cách trên.</small></span></label>
        </div>
      )}
      {by === "own" && <>
        {home ? <details><summary>Cách tạo Client ID</summary>{guide}</details> : guide}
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
      <SealSwitch on={seal} set={setSeal} where="Google và người được chia sẻ thư mục" />
      <p className="hint">Tin nhắn, ảnh và tệp được gửi thẳng từ máy này lên Google Drive của bạn, không qua máy chủ nào khác.</p>
      <div className="row"><button className={lost ? "" : "main"} disabled={busy}>{pasted ? (home ? "Kiểm tra và lưu lại" : "Kiểm tra và dùng Drive") : home ? "Đăng nhập và lưu lại" : "Đăng nhập Google và dùng Drive"}</button></div>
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

function S3Form({ home, held, setNote, enter }: FormProps) {
  const [form, setForm] = useState<S3Config>();
  const [busy, setBusy] = useState(false), [seal, setSeal] = useState(!!home?.place.sealed);
  useEffect(() => { void loadS3().then((c) => setForm(c ?? EMPTY)); }, []);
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
      await enter({ kind: "s3", config }, found, seal, (accounts) => `Kết nối tốt. ${accounts ? `Kho này đã có backup của ${accounts} tài khoản, extension sẽ lưu tiếp vào đó.` : "Backup sẽ được lưu vào đây."}${held ? " Đang ghi phần giữ tạm lên kho." : ""}`);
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
      <SealSwitch on={seal} set={setSeal} where="Nhà cung cấp kho" />
      <details><summary>Quyền cần cho khoá này</summary>
        <p className="hint">Dán đoạn này vào phần policy của khoá ở AWS hoặc MinIO. Với R2, chọn quyền "Object Read &amp; Write" cho đúng bucket.</p>
        <pre>{policyFor(form.bucket, form.prefix)}</pre>
      </details>
      {plain && <p className="warn">Địa chỉ http không mã hoá: ai ở giữa đường mạng cũng đọc được tin nhắn. Hãy dùng https nếu máy chủ không nằm trong mạng riêng của bạn.</p>}
      <div className="row"><button className="main" disabled={busy}>{home ? "Kiểm tra và lưu lại" : "Kiểm tra và dùng kho này"}</button></div>
    </form>
  );
}
