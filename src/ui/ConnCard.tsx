/** Thẻ của một nơi đã nối: vào được không, ở đó có gì, đang dùng vào việc gì, và đổi được những gì. */
import { useEffect, useState, type ReactNode } from "react";
import { send, type CopyState, type Held } from "../app/messages.ts";
import { asCopy, asMain, mustKeep, sendTo, type AsCopy, type AsMain } from "../app/roles.ts";
import { messageOf } from "../core/errors.ts";
import { accountsOf } from "../engine/move.ts";
import { CHROME, loadHomes, placeOf, signInAgain, ticketOf, tooClose, type Around, type Conn, type Role } from "../storage/place.ts";
import { pointTo, type Beyond } from "../storage/reach.ts";
import { writeTicket } from "../storage/ticket.ts";
import { partOf } from "./beyond.ts";
import { CopyStatus } from "./CopyStatus.tsx";
import { number, useStored, when } from "./hooks.ts";
import { CONSOLE, Head, KINDS, Out, type Note } from "./PlaceForms.tsx";
import { begin, drop, reach, take } from "./roles.ts";
import { useTask } from "./Seal.tsx";

type Access = { at: "wait" } | /** Chưa có quyền vào */ { at: "ask" } | { at: "bad"; why: string } | { at: "ok"; accounts: number; /** Chung chỗ với kho chính */ near: boolean };
/** Chỉ hỏi quyền và liệt kê thư mục gốc, không đếm cả kho */
async function look(c: Conn, main: Conn | null, signal: AbortSignal): Promise<Access> {
  const p = placeOf(c.spot);
  try {
    if ((await p.allowed()) !== "granted") return { at: "ask" };
    return { at: "ok", accounts: (await accountsOf(p.open(signal))).length, near: !!main && main.id !== c.id && (await tooClose(main, c)) };
  } catch (e) { return { at: "bad", why: messageOf(e) }; }
}

type Open = { do: "main"; how: Exclude<AsMain, { way: "now" | "no" }> } | { do: "copy"; how: Exclude<AsCopy, { way: "no" }> } | { do: "send"; to: Conn[] } | { do: "ticket" } | { do: "drop" };
const name = (c: Conn) => placeOf(c.spot).label;
const Name = (c: Conn) => { const l = name(c); return l[0]!.toUpperCase() + l.slice(1); };
const BARE = "không được mã hoá: ai mở được nơi đó thì đọc được tin nhắn.";

export function ConnCard({ conn, homes, beyond, busy, form, edit, setNote, children }: {
  conn: Conn; homes: Around; /** Phần cũ của kho chính đang nằm ở đâu */ beyond: Beyond | null; /** Đang có lượt chạy */ busy: boolean;
  /** Mẫu đang sửa kết nối này: nằm trong thẻ, thế chỗ các nút */ form: ReactNode; edit: () => void; setNote: (n: Note) => void; /** Phần riêng của kho chính */ children?: ReactNode;
}) {
  const role: Role | null = homes.main?.id === conn.id ? "main" : homes.copy?.id === conn.id ? "copy" : null, { spot } = conn, place = placeOf(spot);
  const [access, setAccess] = useState<Access>({ at: "wait" }), [again, setAgain] = useState(0), [open, setOpen] = useState<Open | null>(null), task = useTask();
  const state = useStored<CopyState>("local", "copy"), held = useStored<Held>("local", "held");
  useEffect(() => { const stop = new AbortController(); void look(conn, homes.main, stop.signal).then((a) => { if (!stop.signal.aborted) setAccess(a); }); return () => stop.abort(); }, [conn, again]);
  if (state === undefined || held === undefined) return null;

  const run = (fn: () => Promise<void>) => void task.run(async () => { setNote(null); await fn(); }), off = busy || task.busy, close = () => { setOpen(null); task.say(""); };
  /** Đổi xong thì thẻ này nhảy sang chỗ của vai trò mới, nên lời nhắn nằm ở đầu danh sách chứ không nằm trong thẻ */
  const done = (text: string) => { setOpen(null); setNote({ text }); };
  const ready = async () => { await reach([conn]); for (const c of [homes.main, homes.copy]) await reach([c]).catch(() => {}); return loadHomes(); };

  const toMain = () => run(async () => {
    const how = await asMain(await ready(), conn);
    if (how.way === "no") throw new Error(how.why);
    if (how.way !== "now") return setOpen({ do: "main", how });
    await take({ main: conn.id });
    done(`Từ giờ backup được lưu vào ${name(conn)}.`);
  });
  const useCopy = async (how: Extract<AsCopy, { way: "now" | "replace" }>) => {
    if (how.point) await pointTo(placeOf(homes.main!.spot).open(), { id: place.id, label: place.label });
    await take({ copy: conn.id });
    done(`Từ giờ ${name(conn)} là bản sao, mỗi ngày tự nhận phần mới.`);
  };
  const toCopy = () => run(async () => {
    const how = await asCopy(await ready(), conn);
    if (how.way === "no") throw new Error(how.why);
    if (how.way === "now" && !(homes.main!.spot.seal && !spot.seal)) return useCopy(how);
    setOpen({ do: "copy", how });
  });
  const toSend = () => run(async () => { const to = await sendTo(homes, conn); if (!to.length) throw new Error("Chưa có nơi nào chép sang được. Hãy nối thêm một nơi ở cuối trang."); setOpen({ do: "send", to }); });
  const toDrop = () => run(async () => { const why = await mustKeep(await loadHomes(), conn); if (why) throw new Error(why); setOpen({ do: "drop" }); });
  const goCopy = (o: { force?: true; forget?: true } = {}) => run(async () => { await reach([homes.main, conn]); await send({ to: "bg", type: "copy", ...o }); });
  const backup = () => run(async () => { await reach([conn]); await send({ to: "bg", type: "start", kind: "today" }); });
  const signIn = () => run(async () => {
    if (spot.kind === "drive") await signInAgain(spot.config); else await reach([conn]);
    if (role === "main" && held) { setNote({ text: "Vào lại được rồi. Đang ghi phần giữ tạm vào đây." }); void send({ to: "bg", type: "start", kind: "today" }).catch(() => {}); }
    await chrome.storage.local.set({ placeAt: Date.now() });
  });

  const only = !!beyond?.where && role !== "main" && beyond.where.id === place.id, ok = access.at === "ok";
  const buttons = (
    <>
      {role === "main" && <button disabled={off} onClick={backup}>Backup hôm nay</button>}
      {role === "main" && spot.kind === "local" && <button title="Bỏ khỏi máy ảnh, video và tệp cũ mà bản sao đã giữ" onClick={() => { location.hash = "usage/clean"; }}>Dọn máy…</button>}
      {role === null && <button className={homes.copy || !ok || access.near ? "" : "main"} disabled={off || !ok || access.near} onClick={toCopy}>Đặt làm bản sao</button>}
      {role !== "main" && <button disabled={off || !ok} onClick={toMain}>Đặt làm kho chính</button>}
      {homes.list.length > 1 && <button disabled={off || !ok} onClick={toSend}>Chép sang…</button>}
    </>
  );
  // Chép hỏng thì khung của bản sao nói rõ hơn; thư mục của kho chính có hướng dẫn riêng
  const showCopy = !form && role === "copy" && homes.main && (ok || access.at === "wait" || !!state?.error);
  return (
    <section className="daily" aria-label={place.path}>
      <Head title={role === "main" ? "Kho chính" : role === "copy" ? "Bản sao" : KINDS[spot.kind]![0]} spot={spot} />
      {children}
      {access.at === "ask" && !form && !showCopy && !(role === "main" && spot.kind === "local") && (
        <div className="note">
          <p><strong>{place.need}</strong>{role === "main" && " Trong lúc chờ, tin mới vẫn được giữ tạm trên máy."}</p>
          {spot.kind === "drive" && spot.config.clientId !== CHROME && <p>Nếu cứ khoảng 7 ngày lại bị một lần, ứng dụng của bạn còn ở chế độ Testing: mở <Out to={`${CONSOLE}/auth/audience`}>Audience</Out> và bấm <b>Publish app</b>.</p>}
          <button className="main" disabled={task.busy} onClick={signIn}>{spot.kind === "drive" ? "Đăng nhập lại" : "Cho phép lại"}</button>
        </div>
      )}
      {access.at === "bad" && !showCopy && <><p className="bad" role="alert"><strong>Không vào được.</strong> {access.why}</p><div className="row"><button disabled={task.busy} onClick={() => { setAccess({ at: "wait" }); setAgain(again + 1); }}>Thử lại</button></div></>}
      {role === null && access.at === "wait" && <p className="hint">Đang thử kết nối…</p>}
      {role === null && ok && <p>Dùng được, {access.accounts ? `đang có backup${access.accounts > 1 ? ` của ${number(access.accounts)} tài khoản Zalo` : ""}.` : "còn trống."}</p>}
      {role === null && only && <p className="warn">{partOf(beyond!)} của kho chính chỉ có ở đây. Đặt nơi này làm bản sao thì mới xem được.</p>}
      {role === null && ok && access.near && <p className="hint">Nằm chung chỗ với kho chính, nên không làm bản sao được: hỏng một là mất cả hai.</p>}

      {form ? <div className="edit">{form}</div>
        : open ? <Steps {...{ open, conn, homes, state, close, off, run, useCopy, done }} />
        : showCopy ? <CopyStatus {...{ state, beyond, only, spot }} main={homes.main!.spot} busy={off} go={goCopy} promote={toMain}>{buttons}</CopyStatus>
        : <div className="row">{buttons}</div>}
      {task.busy && !open && !form && <p className="hint" role="status">Đang xem các nơi lưu…</p>}
      {task.said}
      {!open && !form && (spot.kind !== "local" || role !== "main") && (
        <div className="row links">
          {spot.kind !== "local" && <button className="link" disabled={task.busy} onClick={() => { setNote(null); edit(); }}>Sửa kết nối</button>}
          {spot.kind !== "local" && <button className="link" disabled={task.busy} onClick={() => { setNote(null); task.say(""); setOpen({ do: "ticket" }); }}>Chép chuỗi xác thực</button>}
          {role !== "main" && <button className="link" disabled={off} onClick={toDrop}>Gỡ kết nối</button>}
        </div>
      )}
    </section>
  );
}

type StepProps<T> = { open: T; conn: Conn; homes: Around; state: CopyState | null; close: () => void; /** Đang bận, chưa bấm được */ off: boolean; run: (fn: () => Promise<void>) => void; useCopy: (how: Extract<AsCopy, { way: "now" | "replace" }>) => Promise<void>; done: (text: string) => void };
/** Hỏi lại trước khi làm */
function Steps(p: StepProps<Open>) {
  const { open } = p;
  return open.do === "main" ? <MainSteps {...p} open={open.how} /> : open.do === "copy" ? <CopySteps {...p} open={open.how} /> : open.do === "send" ? <SendSteps {...p} open={open.to} /> : open.do === "ticket" ? <TicketSteps {...p} open={null} /> : <DropSteps {...p} open={null} />;
}
function Buttons({ act, go, off, close, children }: { act: string; go: () => void; off: boolean; close: () => void; children?: ReactNode }) {
  return <div className="row"><button className="main" disabled={off} onClick={go}>{act}</button>{children}<button onClick={close}>Huỷ</button></div>;
}

function MainSteps({ open: how, conn, homes, state, close, off, run, done }: StepProps<Exclude<AsMain, { way: "now" | "no" }>>) {
  const old = homes.main!, far = how.way === "ask" && !!how.leave && how.leave.spot.kind !== "local", [way, setWay] = useState<"leave" | "all">(far ? "leave" : "all");
  const ask = <p><strong>Đặt {name(conn)} làm kho chính?</strong> Từ giờ backup được lưu vào đây, và Thư viện đọc từ đây.</p>;
  if (how.way === "only") return (
    <>
      {ask}
      <p className="warn">Không vào được kho chính cũ: {how.lost} Nên không chép nốt phần mới từ đó sang được.</p>
      {homes.copy?.id === conn.id && <p className="hint">{state?.done ? `Bản sao này chép xong lần cuối lúc ${when(state.done)}. Tin mới hơn chỉ có ở kho chính cũ.` : "Bản sao này chưa chép xong lần nào, nên còn thiếu."}</p>}
      <p className="hint">{Name(old)} ở lại danh sách. Vào lại được thì bấm "Chép sang…" ở đó để gộp phần còn thiếu vào đây.</p>
      <Buttons act="Dùng luôn nơi này" off={off} close={close} go={() => run(async () => { await take({ main: conn.id }); done(`Từ giờ backup được lưu vào ${name(conn)}.`); })} />
    </>
  );
  if (how.way === "swap") return (
    <>
      {ask}
      <p>Phần mới được chép nốt sang đây trước. {how.thin ? `${Name(old)} chỉ giữ phần mới nên không thành bản sao: muốn vậy thì phải chép hết phần cũ sang đó. Nó ở lại danh sách, bạn đặt làm bản sao sau cũng được.` : `Xong thì ${name(old)} thành bản sao.`}</p>
      <Buttons act="Đổi vai" off={off} close={close} go={() => run(async () => { await begin({ do: "swap", to: conn.id }); close(); })} />
    </>
  );
  const { leave, second, from } = how, choice = (value: typeof way, title: string, about: string) => <label className="check"><input type="radio" name="old" checked={way === value} onChange={() => setWay(value)} /><span>{title}<small>{about}</small></span></label>;
  return (
    <>
      {ask}
      {how.same && <p>Ở đây đã có backup của tài khoản Zalo này. Tin của hai nơi được gộp lại, không mất tin nào.</p>}
      <p>Còn tin cũ đang ở {name(from)} thì sao?</p>
      <div className="kinds" role="radiogroup" aria-label="Làm gì với tin cũ">
        {leave && choice("leave", "Để nguyên ở đó, không chép", `Đổi được ngay. Thư viện vẫn xem được tin cũ, lấy từ ${name(leave)}${far ? " nên cần có mạng" : ""}.${leave !== from ? " Phần nào ở đó chưa có thì được chép nốt sang trước." : ""}`)}
        {choice("all", "Chép hết sang đây", `Tin cũ và tin mới nằm chung một chỗ. Nhiều ảnh, video thì chép lâu và tốn chỗ.${conn.spot.seal && !from.spot.seal ? " Bản chép sang được mã hoá." : ""}`)}
      </div>
      {way === "leave" && leave && <p className="warn">Tin cũ chỉ có ở {name(leave)}, nên đừng xoá nơi đó.</p>}
      <p className="hint">{second?.id === old.id ? `${Name(old)} thành bản sao, mỗi ngày tự nhận phần mới. ` : `${Name(old)} vẫn còn nguyên và ở lại danh sách, nhưng không tự nhận tin mới nữa. ${second ? `Bản sao vẫn là ${name(second)}. ` : conn.spot.seal && !old.spot.seal ? "Bản ở đó chưa mã hoá, nên không giữ làm bản sao. " : ""}`}Không xoá gì ở nơi nào.</p>
      {old.spot.seal && !conn.spot.seal && <p className="warn">Bản ở đây {BARE}</p>}
      <Buttons act={way === "all" ? "Chép rồi đổi" : "Đổi kho chính"} off={off} close={close} go={() => run(async () => { await reach([homes.main, homes.copy, conn]); await begin({ do: "main", to: conn.id, old: way }); close(); })} />
    </>
  );
}

function CopySteps({ open: how, conn, homes, close, off, run, useCopy }: StepProps<Exclude<AsCopy, { way: "no" }>>) {
  const bare = !!homes.main?.spot.seal && !conn.spot.seal, other = homes.copy && homes.copy.id !== conn.id ? homes.copy : null;
  return (
    <>
      <p><strong>{other ? "Thay bản sao" : "Đặt làm bản sao"}?</strong> Kho chính được chép sang đây, rồi mỗi ngày tự nhận phần mới.{other && ` ${Name(other)} vẫn còn nguyên và ở lại danh sách, nhưng không tự nhận tin mới nữa.`}</p>
      {how.way === "chain" && <p className="warn">{how.some ? <>Ở đây đã có backup này nhưng có thể chưa đủ. Extension so với {name(how.from)} và chép nốt phần còn thiếu trước, đủ rồi mới thay.</> : <>{partOf(how.what)} chỉ có ở {name(how.from)}. Phần đó được chép sang đây trước, đủ rồi mới thay.</>}</p>}
      {bare && <p className="warn">Bản ở đây {BARE}</p>}
      <Buttons act={how.way === "chain" ? "Chép rồi thay" : other ? "Thay bản sao" : "Đặt làm bản sao"} off={off} close={close}
        go={() => run(async () => { if (how.way !== "chain") return useCopy(how); await reach([how.from, homes.main, conn]); await begin({ do: "copy", from: how.from.id, to: conn.id }); close(); })} />
    </>
  );
}

function SendSteps({ open: list, conn, homes, close, off, run }: StepProps<Conn[]>) {
  const [id, set] = useState(list[0]!.id), to = list.find((c) => c.id === id) ?? list[0]!, note = (c: Conn) => [homes.main?.id === c.id && "Kho chính", homes.copy?.id === c.id && "Bản sao", c.spot.seal && "Có mã hoá"].filter(Boolean).join(", ");
  return (
    <>
      <p><strong>Chép từ {name(conn)} sang đâu?</strong> Chép một lần, không đổi vai trò nào. Nơi nhận đang có gì thì giữ nguyên, trùng ngày thì gộp tin lại.</p>
      <div className="kinds" role="radiogroup" aria-label="Nơi nhận">{list.map((c) => <label key={c.id} className="check"><input type="radio" name="to" checked={to.id === c.id} onChange={() => set(c.id)} /><span>{Name(c)}<small>{note(c)}</small></span></label>)}</div>
      {conn.spot.seal && !to.spot.seal && <p className="warn">Bản ở {name(to)} sẽ {BARE}</p>}
      {to.id === homes.main?.id && <p className="hint">Dùng cách này để lấy lại ảnh đã dọn khỏi máy, hoặc bù những gì kho chính bị mất.</p>}
      <Buttons act="Chép" off={off} close={close} go={() => run(async () => { await reach([conn, to]); await begin({ do: "send", from: conn.id, to: to.id }); close(); })} />
    </>
  );
}

/** Chuỗi có khoá bên trong, nên nói rõ trước khi chép */
function TicketSteps({ conn, close, run, done }: StepProps<null>) {
  const { spot } = conn;
  if (spot.kind === "local") return null;
  return (
    <>
      <p><strong>Chép chuỗi xác thực của {name(conn)}?</strong> Ở máy khác, hoặc khi muốn thêm một thư mục khác trong cùng kho, bấm "Nối thêm nơi lưu", chọn "Từ chuỗi xác thực" rồi dán vào. Mẫu được điền sẵn, bạn sửa thư mục nếu cần.</p>
      {spot.kind === "s3" ? <p className="warn">Trong chuỗi có cả Secret key. Ai có chuỗi này thì đọc và ghi được vào kho, nên đừng gửi cho người khác.</p>
        : spot.config.clientId !== CHROME ? <p className="warn">Trong chuỗi có Client secret và quyền đăng nhập Google. Ai có chuỗi này thì vào được các thư mục ZaloKeep Pro đã tạo trên Drive của bạn, nên đừng gửi cho người khác.</p>
          : <p className="hint">Chuỗi chỉ có tên thư mục và email, không có quyền đăng nhập. Dán xong bạn vẫn phải đăng nhập Google bằng {spot.config.email}.</p>}
      {spot.seal && <p className="hint">Mật khẩu mã hoá không nằm trong chuỗi. Nối ở máy khác thì cần gõ mật khẩu hoặc mã khôi phục.</p>}
      <Buttons act="Chép chuỗi" off={false} close={close} go={() => run(async () => { await navigator.clipboard.writeText(writeTicket(await ticketOf(spot))); done(`Đã chép chuỗi xác thực của ${name(conn)}.`); })} />
    </>
  );
}

function DropSteps({ conn, homes, close, off, run, done }: StepProps<null>) {
  const copy = homes.copy?.id === conn.id, { path } = placeOf(conn.spot);
  return (
    <>
      <p><strong>Gỡ kết nối này?</strong> ZaloKeep Pro chỉ quên địa chỉ{conn.spot.kind === "local" ? "" : " và cách đăng nhập"} trên máy này. Những gì đã lưu ở đó vẫn còn nguyên, bạn tự xoá nếu không cần nữa.{copy && " Bạn sẽ không còn bản sao nào."}</p>
      {conn.spot.seal && <p className="hint">Muốn mở lại nó trên máy khác thì vẫn cần mật khẩu hoặc mã khôi phục.</p>}
      <Buttons act="Gỡ kết nối" off={off} close={close} go={() => run(async () => { await drop(conn, copy); done(`Đã gỡ. Những gì đã lưu vẫn còn nguyên ở ${path}.`); })}>
        {copy && <button disabled={off} onClick={() => run(async () => { await take({ copy: null }); done(`${Name(conn)} thôi làm bản sao, nhưng vẫn ở lại danh sách.`); })}>Chỉ thôi làm bản sao</button>}
      </Buttons>
    </>
  );
}
