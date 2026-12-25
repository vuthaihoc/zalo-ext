/** Mục Nơi lưu: những nơi đã nối, mỗi nơi một thẻ. Nối, chọn vai trò và chép là ba việc riêng. Không việc nào xoá dữ liệu ở đâu. */
import { useEffect, useState } from "react";
import { openPage } from "../app/go.ts";
import { send, type Held, type LastRun, type MoveState } from "../app/messages.ts";
import { assign, connect, placeOf, type Conn, type Next } from "../storage/place.ts";
import { loadBeyond, type Beyond } from "../storage/reach.ts";
import { partOf } from "./beyond.ts";
import { ConnCard } from "./ConnCard.tsx";
import { useHome, useHomes, useJob, useStored, when } from "./hooks.ts";
import { MoveResult, Moving } from "./Move.tsx";
import { FolderAccess, PlaceForm, Said, settle, type FormProps, type Note } from "./PlaceForms.tsx";
import { OldCopy, SealCards, SealSteps, type AskSeal } from "./Seal.tsx";

/** Phần cũ nằm ở đâu, khi kho chính chỉ giữ phần mới. null khi không có, hoặc chưa đọc được kho chính */
function useBeyond(main: Conn | null | undefined) {
  const [beyond, set] = useState<Beyond | null>(null), cleaned = useStored<{ at: number }>("local", "cleaned")?.at;
  useEffect(() => {
    let alive = true;
    void (async () => {
      const p = main && placeOf(main.spot), b = p && (await p.allowed()) === "granted" ? await loadBeyond(p.open()) : null;
      if (alive) set(b);
    })().catch(() => {});
    return () => { alive = false; };
  }, [main, cleaned]);
  return beyond;
}

export function PlaceSection() {
  const [home, reloadHome] = useHome(), [homes, reloadHomes] = useHomes(), beyond = useBeyond(homes?.main);
  const held = useStored<Held>("local", "held"), move = useStored<MoveState>("local", "move"), last = useStored<LastRun>("local", "lastRun"), job = useJob();
  /** Mã của nơi đang sửa, "new" là đang nối nơi mới */
  const [form, setForm] = useState<string | null>(null), [note, setNote] = useState<Note>(null), [ask, setAsk] = useState<AskSeal | null>(null);
  if (home === undefined || !homes || move === undefined || job === undefined || last === undefined) return null;
  if (job?.kind === "move") return <Moving job={job} />;

  const reload = async () => { await Promise.all([reloadHome(), reloadHomes()]); }, { list, main, copy } = homes, busy = !!job;
  /** Đã vào được: nhớ nơi này. Chưa có kho chính thì đây là kho chính, còn lại để người dùng chọn */
  const add = async (next: Next, accounts: number, said = "") => {
    const c = await connect(next), had = list.some((x) => x.id === c.id), wait = !!held && c.spot.kind !== "local" && (!main || c.id === main.id);
    setForm(null);
    setAsk(null);
    if (!main) {
      await assign({ main: c.id });
      await send({ to: "bg", type: "roles", main: true });
      setNote({ text: `${said}${accounts ? `Ở đây đã có backup của ${accounts} tài khoản Zalo, extension sẽ lưu tiếp vào đó.` : "Backup sẽ được lưu vào đây. Giờ có thể vào mục Backup để chạy lần đầu."}` });
    } else {
      await chrome.storage.local.set({ placeAt: Date.now() });
      setNote({ text: `${said}${had ? "Đã lưu kết nối." : "Đã nối, chưa lưu gì vào đó. Giờ chọn dùng nơi này vào việc gì."}` });
      if (c.id === copy?.id) void send({ to: "bg", type: "copy" }).catch(() => {});
    }
    if (wait) void send({ to: "bg", type: "start", kind: "today" }).catch(() => {});
    await reload();
  };
  const enter: FormProps["enter"] = async (next, found, seal) => {
    const r = await settle(next, found, seal, list);
    if ("bad" in r) return setNote({ text: r.bad, bad: true });
    setNote(null);
    if ("ask" in r) return setAsk({ spot: next, found });
    await add(r.spot, r.accounts);
  };
  const savedAt = last && last.outcome !== "failed" ? Date.parse(last.finishedAt) : 0, close = () => { setNote(null); setForm(null); };
  const fill = (spot: FormProps["spot"]) => <PlaceForm first={!main ? "local" : __DRIVE__ && main.spot.kind !== "drive" ? "drive" : "s3"} {...{ spot, list, setNote, enter }} />;
  const said = <Said note={note} />, shut = <button className="link" onClick={close}>Thôi, đóng mẫu này</button>;
  const card = (c: Conn) => (
    <ConnCard key={c.id} conn={c} {...{ homes, beyond, busy, setNote }} form={form === c.id && <>{fill(c.spot)}{said}{shut}</>} edit={() => setForm(c.id)}>
      {c.id === main?.id && home && (
        <>
          <p className="hint">{savedAt > 0 && `Lưu lần cuối ${when(savedAt)}. `}{home.place.sealed ? "Chỉ xem được bằng ZaloKeep Pro." : "Mở được ảnh và tin nhắn bằng phần mềm khác."} Mỗi tài khoản Zalo có một thư mục con riêng.</p>
          {job ? <p className="hint" role="status">Đang backup. <button className="link" onClick={() => void openPage("backup")}>Xem</button></p>
            : last?.outcome === "failed" && <p className="warn">Lượt backup gần nhất chưa xong. <button className="link" onClick={() => void openPage("backup")}>Xem vì sao</button></p>}
          {home.place.kind === "local" && <FolderAccess home={home} held={!!held} setNote={setNote} reload={reload} />}
        </>
      )}
    </ConnCard>
  );
  const others = list.filter((c) => c !== main && c !== copy);
  return (
    <section>
      {!main && <p>Tin nhắn chỉ được ghi vào nơi bạn chọn ở đây, không gửi đi đâu khác.</p>}
      {move && <MoveResult move={move} homes={homes} busy={busy} />}
      {ask && <SealSteps ask={ask} cancel={() => setAsk(null)} done={(spot, accounts) => add(spot, accounts, ask.found.lock || ask.found.strange.length ? "Đã mở bản mã hoá. " : "Đã bật mã hoá. ")} />}
      {/* Chỉ giấu đi, để bấm Huỷ thì những gì đã điền trong mẫu vẫn còn */}
      <div className="kept" hidden={!!ask}>
        {!form && list.length > 0 && said}
        <OldCopy key={`old ${main?.id} ${copy?.id}`} />
        {main && card(main)}
        {copy ? card(copy) : main && (
          <section className="daily">
            <h2>Bản sao</h2>
            <p>Chưa có. {main.spot.kind === "local" ? "Hỏng máy này là mất hết backup." : "Mất kho này là mất hết backup."} Nối thêm một nơi rồi đặt nó làm bản sao{others.length > 0 && ", hoặc chọn một nơi bên dưới"}.</p>
            {beyond?.where && <p className="warn">{partOf(beyond)} nằm ở {beyond.where.label}. Đặt đúng nơi đó làm bản sao thì mới xem được.</p>}
          </section>
        )}
        {others.map(card)}
        {!list.length || form === "new" ? (
          <>
            {list.length > 0 && <h2>Nối thêm nơi lưu</h2>}
            {fill(null)}
            {said}
            {list.length > 0 && shut}
          </>
        ) : <div className="row"><button onClick={() => { setNote(null); setForm("new"); }}>Nối thêm nơi lưu</button></div>}
        <SealCards list={list} reload={reload} />
      </div>
    </section>
  );
}
