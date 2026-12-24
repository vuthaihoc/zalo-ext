/** Các màn hình của kho mã hoá: đặt mật khẩu, cất mã khôi phục, mở kho có sẵn, và những việc làm được khi kho đang mã hoá. */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { messageOf } from "../core/errors.ts";
import { accountsOf } from "../engine/move.ts";
import { KEY_FILE, MIN_PASSWORD, newCode, newSeal, readCode, showCode, unlockCode, weakness, type Seal } from "../seal/key.ts";
import { keysOf, openName } from "../seal/rclone.ts";
import { recoveryText, type Where } from "../seal/recovery.ts";
import { changePassword, dropOld, loadKept, loadOld, placeOf, sealSpot, type Kept, type Next, type Spot } from "../storage/place.ts";
import { lookInto, SUB, type Found } from "../storage/sealed.ts";
import { copy } from "./Move.tsx";

const day = (at: number) => new Date(at).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });

// ---- Mật khẩu ----

/** Mười âm tiết ngẫu nhiên, khoảng 62 bit: đủ dài để không dò được, mà vẫn đọc và chép tay được */
function easyPassword(): string {
  const b = "bcdghklmnprstvx", v = "aeiou";
  // Bỏ các số lẻ ở cuối để chữ nào cũng có cơ hội như nhau
  const pick = (from: string) => { for (;;) { const n = crypto.getRandomValues(new Uint8Array(1))[0]!; if (n < 256 - (256 % from.length)) return from[n % from.length]!; } };
  return Array.from({ length: 5 }, () => pick(b) + pick(v) + pick(b) + pick(v)).join("-");
}

function Secret({ label, value, set, show, fresh, help }: { label: string; value: string; set: (s: string) => void; show: boolean; fresh?: boolean; help?: string }) {
  return (
    <label>{label}
      <input type={show ? "text" : "password"} value={value} required autoComplete={fresh ? "new-password" : "off"} spellCheck={false} autoCapitalize="off" onChange={(e) => set(e.target.value)} />
      {help && <small>{help}</small>}
    </label>
  );
}

/** Chạy một việc hơi lâu: khoá nút trong lúc chờ, hỏng thì nói vì sao */
export function useTask() {
  const [busy, setBusy] = useState(false), [said, say] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    say("");
    try { await fn(); } catch (e) { say(messageOf(e)); } finally { setBusy(false); }
  };
  return { busy, say, run, said: said && <p className="bad" role="alert">{said}</p> };
}

function PasswordForm({ title, about, action, note, use, cancel }: { title: string; about?: string; action: string; note: string; use: (password: string) => Promise<void>; cancel: () => void }) {
  const [one, setOne] = useState(""), [two, setTwo] = useState(""), [show, setShow] = useState(false), task = useTask();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad = weakness(one) ?? (one !== two ? "Hai ô chưa giống nhau." : null);
    if (bad) return task.say(bad);
    void task.run(() => use(one));
  };
  const make = () => { const p = easyPassword(); setOne(p); setTwo(p); setShow(true); task.say(""); };
  return (
    <form className="daily s3" onSubmit={submit}>
      <h2>{title}</h2>
      {about && <p>{about}</p>}
      <Secret label="Mật khẩu" value={one} set={setOne} show={show} fresh help={`Ít nhất ${MIN_PASSWORD} ký tự. Đừng dùng lại mật khẩu Zalo, email hay ngân hàng.`} />
      <Secret label="Nhập lại" value={two} set={setTwo} show={show} fresh />
      <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /><span>Hiện mật khẩu</span></label>
      <p className="hint">{note}</p>
      {task.said}
      <div className="row">
        <button className="main" disabled={task.busy}>{task.busy ? "Đang làm…" : action}</button>
        <button type="button" disabled={task.busy} onClick={make}>Tạo giúp tôi</button>
        <button type="button" disabled={task.busy} onClick={cancel}>Huỷ</button>
      </div>
    </form>
  );
}

// ---- Mã khôi phục ----

/** Kho này viết thế nào trong lệnh rclone */
const whereOf = (s: Spot): Where => ({ path: placeOf(s).path, ...(s.kind === "s3" ? { remote: `s3:${s.config.bucket}/${s.config.prefix}`.replace(/\/$/, ""), setup: 'kho S3 của bạn trong đó với tên "s3"' }
  : s.kind === "drive" ? { remote: `drive:${s.config.path}`, setup: 'Google Drive của bạn trong đó với tên "drive"' } : { remote: `/duong-dan-toi/${s.folder.name}`, setup: "" }) });

export function saveText(text: string, name: string) {
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Code({ code, spot }: { code: string; spot: Spot }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <div className="code"><code>{showCode(code)}</code><small>Mã khôi phục ZaloKeep Pro, {placeOf(spot).path}</small></div>
      <div className="row">
        <button type="button" onClick={() => void navigator.clipboard.writeText(showCode(code)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}>{copied ? "Đã chép" : "Chép"}</button>
        <button type="button" onClick={() => saveText(recoveryText(code, whereOf(spot), day(Date.now())), "ZaloKeep-ma-khoi-phuc.txt")}>Tải file .txt</button>
        <button type="button" onClick={() => print()}>In</button>
      </div>
      <p className="warn"><strong>Mất máy mà không còn mật khẩu và mã này thì bản mã hoá coi như mất.</strong> Không ai mở giúp được, kể cả tác giả ZaloKeep Pro.</p>
      <p className="hint">Cất ở nơi khác với bản backup: trình quản lý mật khẩu, hoặc in ra giấy. Ai có mã này đọc được toàn bộ backup.</p>
    </>
  );
}

function KeepCode({ code, spot, use, cancel }: { code: string; spot: Spot; use: () => Promise<void>; cancel: () => void }) {
  const [end, setEnd] = useState(""), task = useTask();
  const right = end.toUpperCase().replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1") === code.slice(-4);
  return (
    <form className="daily s3" onSubmit={(e) => { e.preventDefault(); if (right) void task.run(use); else task.say("Bốn ký tự cuối chưa đúng. Xem lại mã bạn vừa cất."); }}>
      <h2>Cất mã khôi phục</h2>
      <Code code={code} spot={spot} />
      <label>Gõ lại 4 ký tự cuối để chắc là bạn đã cất
        <input value={end} required autoComplete="off" spellCheck={false} maxLength={6} onChange={(e) => setEnd(e.target.value)} />
      </label>
      {task.said}
      <div className="row"><button className="main" disabled={task.busy}>{task.busy ? "Đang bật…" : "Bật mã hoá"}</button><button type="button" disabled={task.busy} onClick={cancel}>Huỷ</button></div>
    </form>
  );
}

// ---- Bật mã hoá cho một nơi vừa chọn, hoặc mở một kho đã mã hoá ----

export interface AskSeal { /** Chưa có seal */ spot: Next; found: Found; said: (accounts: number) => string }
type Step = { at: "open" } | { at: "lost" } | { at: "reuse"; kept: Kept } | { at: "password"; /** Kho đã có mã, chỉ thiếu file khoá */ code?: string } | { at: "code"; code: string; password: string };

export function SealSteps({ ask: { spot, found }, done, cancel }: { ask: AskSeal; done: (spot: Next, accounts: number) => Promise<void>; cancel: () => void }) {
  const [step, go] = useState<Step | null>(found.lock ? { at: "open" } : found.strange.length ? { at: "lost" } : null);
  useEffect(() => { if (!step) void loadKept().then(([kept]) => go(kept ? { at: "reuse", kept } : { at: "password" }), () => go({ at: "password" })); }, [step]);
  if (!step) return null;
  const finish = async (seal: Seal) => { const r = await sealSpot(spot, seal); await done(r.spot, r.accounts); }, { label } = placeOf(spot);

  if (step.at === "open") return (
    <Ask title={`Bản backup ở ${label} được mã hoá`} name="Mật khẩu hoặc mã khôi phục" action="Mở bản backup" cancel={cancel}
      use={async (typed) => { const { code, keys } = await unlockCode(found.lock!, typed); await finish({ code, raw: keys.raw, file: found.lock! }); }}>
      <p>Nhập một lần, máy này sẽ nhớ và không hỏi lại.</p>
    </Ask>
  );
  if (step.at === "lost") return (
    <Ask title={`Bản mã hoá ở ${label} đã mất file khoá`} name="Mã khôi phục" action="Tiếp tục" cancel={cancel}
      use={async (typed) => {
        const code = readCode(typed), keys = code && (await keysOf(code));
        if (!keys) throw new Error("Đây chưa phải mã khôi phục đúng. Mã có 28 ký tự, chia thành 7 nhóm.");
        if (!found.strange.some((n) => openName(keys, n) !== null)) throw new Error("Mã này gõ đúng, nhưng không phải của bản mã hoá ở đây.");
        go({ at: "password", code });
      }}>
      <p>Trong kho không còn file <code>{KEY_FILE}</code>, nên không dùng mật khẩu được. Có mã khôi phục thì vẫn mở được, rồi đặt mật khẩu mới.</p>
    </Ask>
  );
  if (step.at === "reuse") return <Reuse kept={step.kept} use={() => finish(step.kept)} fresh={() => go({ at: "password" })} cancel={cancel} />;
  if (step.at === "password") return (
    <PasswordForm title={`Đặt mật khẩu cho bản mã hoá ở ${label}`} about={!step.code && placeOf(spot).path.endsWith(`/${SUB}`) ? `Chỗ bạn chọn đang có bản backup thường, nên bản mã hoá nằm riêng trong thư mục con ${SUB}.` : undefined} action={step.code ? "Mở bản backup" : "Tiếp tục"} cancel={cancel}
      note="Bạn chỉ cần mật khẩu này khi mở bản backup trên máy khác. Hằng ngày extension tự chạy, không hỏi."
      use={async (password) => { if (step.code) await finish(await newSeal(step.code, password)); else go({ at: "code", code: newCode(), password }); }} />
  );
  return <KeepCode code={step.code} spot={spot} cancel={cancel} use={async () => finish(await newSeal(step.code, step.password))} />;
}

function Ask({ title, name, action, use, cancel, children }: { title: string; name: string; action: string; use: (typed: string) => Promise<void>; cancel: () => void; children: ReactNode }) {
  const [typed, set] = useState(""), [show, setShow] = useState(false), task = useTask();
  return (
    <form className="daily s3" onSubmit={(e) => { e.preventDefault(); void task.run(() => use(typed)); }}>
      <h2>{title}</h2>
      {children}
      <Secret label={name} value={typed} set={set} show={show} />
      <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /><span>Hiện chữ đang gõ</span></label>
      {task.said}
      <div className="row"><button className="main" disabled={task.busy}>{task.busy ? "Đang mở…" : action}</button><button type="button" disabled={task.busy} onClick={cancel}>Huỷ</button></div>
    </form>
  );
}

function Reuse({ kept, use, fresh, cancel }: { kept: Kept; use: () => Promise<void>; fresh: () => void; cancel: () => void }) {
  const task = useTask();
  return (
    <section className="daily">
      <h2>Dùng lại mật khẩu đã đặt?</h2>
      <p>Máy này đã có mật khẩu và mã khôi phục từ ngày {day(kept.at)}. Dùng chung thì bạn chỉ phải nhớ và cất một bộ.</p>
      {task.said}
      <div className="row"><button className="main" disabled={task.busy} onClick={() => void task.run(use)}>{task.busy ? "Đang bật…" : "Dùng chung"}</button><button disabled={task.busy} onClick={fresh}>Đặt mật khẩu mới</button><button disabled={task.busy} onClick={cancel}>Huỷ</button></div>
    </section>
  );
}

// ---- Khi kho đang dùng được mã hoá ----

type Sealed = Spot & { seal: Seal };
const sealed = (s: Spot | null): s is Sealed => !!s?.seal;
/** Mỗi khoá một khung: kho chính và bản sao dùng chung khoá thì chỉ có một */
export function SealCards({ main, copy: second, ...rest }: { main: Spot | null; copy: Spot | null; /** Đang có lượt chạy */ busy: boolean; reload: () => Promise<void> }) {
  const same = sealed(main) && sealed(second) && main.seal.file.id === second.seal.file.id;
  return (
    <>
      {sealed(main) && <SealCard key={main.seal.file.id} spot={main} main about={same ? "Dùng chung cho kho chính và bản sao." : sealed(second) ? "Dùng cho kho chính." : undefined} {...rest} />}
      {sealed(second) && !same && <SealCard key={second.seal.file.id} spot={second} about="Dùng cho bản sao." {...rest} />}
    </>
  );
}

function SealCard({ spot, main, about: whom, busy, reload }: { spot: Sealed; main?: true; about?: string; busy: boolean; reload: () => Promise<void> }) {
  const [open, set] = useState<"password" | "code" | null>(null), [good, setGood] = useState(""), task = useTask();
  if (open === "password") return <PasswordForm title="Đổi mật khẩu" action="Đổi mật khẩu" about={whom} note="Mã khôi phục giữ nguyên, dữ liệu không phải ghi lại. Máy khác đang dùng kho này vẫn chạy tiếp, không phải nhập lại." cancel={() => set(null)}
    use={async (p) => { await changePassword(p, spot.seal.file.id).finally(reload); set(null); setGood("Đã đổi mật khẩu. Mã khôi phục vẫn như cũ."); }} />;
  if (open === "code") return <section className="daily s3"><h2>Mã khôi phục</h2><Code code={spot.seal.code} spot={spot} /><div className="row"><button className="main" onClick={() => set(null)}>Xong</button></div></section>;
  const show = (what: "password" | "code") => { setGood(""); task.say(""); set(what); };
  const out = () => void task.run(async () => {
    setGood("");
    const folder = await window.showDirectoryPicker({ id: "khochat-xuat", mode: "readwrite" }).catch((e: Error) => { if (e.name === "AbortError") return null; throw e; });
    if (!folder) return;
    const next: Spot = { kind: "local", folder };
    if ((await lookInto(placeOf(next).open())).lock) throw new Error("Thư mục này đang chứa bản mã hoá. Hãy chọn một thư mục trống.");
    const r = await copy(spot, next, true);
    if (r) throw new Error(typeof r === "string" ? r : "Thư mục này đã có bản backup của chính tài khoản Zalo này. Hãy chọn một thư mục trống.");
  });
  const rows: [string, string, string, () => void, boolean?][] = [
    ["Mật khẩu", "Dùng khi mở kho trên máy khác", "Đổi mật khẩu", () => show("password")],
    ["Mã khôi phục", "Dùng khi quên mật khẩu", "Xem lại mã", () => show("code")],
    ...(main ? [["Bản thường", "Chép cả kho ra một thư mục, mở được không cần extension", "Xuất bản thường", out, busy || task.busy] as [string, string, string, () => void, boolean]] : []),
  ];
  return (
    <section className="daily">
      <h2>Mật khẩu và mã khôi phục</h2>
      {whom && <p>{whom}</p>}
      <ul className="sealing">{rows.map(([name, about, action, act, off]) => <li key={name}><span>{name}<small>{about}</small></span><button disabled={off} onClick={act}>{action}</button></li>)}</ul>
      {task.said}
      {good && <p className="good" role="status">{good}</p>}
      <p className="hint">Mục lục Thư viện và khoá trên máy này không mã hoá. Hãy đặt mật khẩu cho máy tính và bật mã hoá ổ đĩa (BitLocker, FileVault).</p>
    </section>
  );
}

const HOW: Record<Spot["kind"], string> = {
  s3: "Nếu bucket có bật versioning thì xoá thường chỉ giấu file đi, phải xoá cả các phiên bản cũ.",
  drive: "File xoá trên Drive còn nằm trong Thùng rác 30 ngày. Muốn mất ngay thì dọn Thùng rác.",
  local: "Xoá xong nhớ dọn cả Thùng rác của máy.",
};
/** Bật mã hoá mà bản thường vẫn nằm trên mạng thì chưa bảo vệ được gì. Nhắc cho tới khi không còn thấy bản đó nữa. */
export function OldCopy() {
  const [old, setOld] = useState<Spot | null>(null), [left, setLeft] = useState<string[] | null>(null), [gone, setGone] = useState(false), task = useTask();
  const look = async (s: Spot) => {
    const p = placeOf(s);
    if ((await p.allowed()) !== "granted" && (await p.allow().catch(() => "denied")) !== "granted") throw new Error(`Chưa xem được ${p.label}. ${p.need}`);
    const found = await accountsOf(p.open());
    if (!found.length) { await dropOld(); setGone(true); }
    setLeft(found);
  };
  useEffect(() => { void loadOld().then(async (s) => { setOld(s); if (s && (await placeOf(s).allowed()) === "granted") await look(s); }).catch(() => {}); }, []);
  if (!old) return null;
  const { path } = placeOf(old);
  if (gone) return <p className="good" role="status">✓ Không còn bản chưa mã hoá ở {path}.</p>;
  return (
    <section className="daily">
      <h2 className="warn">Bản cũ chưa mã hoá vẫn còn ở {path}</h2>
      <p>Còn bản đó thì ai vào được kho vẫn đọc được tin nhắn. ZaloKeep Pro không bao giờ xoá file backup, nên bạn cần tự xoá{left?.length ? <>: {left.map((a) => <span key={a}>thư mục <code>{a}</code>, </span>)}và thư mục <code>_logs</code></> : " các thư mục tên toàn số và thư mục _logs ở đó"}. Hãy mở Thư viện xem thử bản mới trước khi xoá.</p>
      <p className="hint">{HOW[old.kind]} Máy khác còn đang lưu vào chỗ cũ thì chuyển hết các máy rồi mới xoá.</p>
      {task.said}
      <div className="row"><button disabled={task.busy} onClick={() => void task.run(() => look(old))}>{task.busy ? "Đang xem…" : "Kiểm tra lại"}</button></div>
    </section>
  );
}
