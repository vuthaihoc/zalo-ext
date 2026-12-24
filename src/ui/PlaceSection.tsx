import { useState } from "react";
import { send, type Held, type LastRun, type MoveState } from "../app/messages.ts";
import { openLedger } from "../storage/ledger.ts";
import { loadCopy, loadSpot, placeOf, sameHome, sameSpot, useSpot, type Next } from "../storage/place.ts";
import { CopyCard } from "./CopyCard.tsx";
import { useHome, useJob, useSpots, useStored, when } from "./hooks.ts";
import { AskMove, MoveResult, Moving, survey, type Change } from "./Move.tsx";
import { FolderAccess, Head, PlaceForm, Said, settle, type FormProps, type Note } from "./PlaceForms.tsx";
import { OldCopy, SealCards, SealSteps, type AskSeal } from "./Seal.tsx";

/** Chọn kho chính và bản sao. Đổi nơi không đụng tới dữ liệu đã lưu ở nơi cũ. */
export function PlaceSection() {
  const [home, reloadHome] = useHome(), [spots, reloadSpots] = useSpots();
  const held = useStored<Held>("local", "held"), move = useStored<MoveState>("local", "move"), last = useStored<LastRun>("local", "lastRun"), job = useJob();
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [change, setChange] = useState<Change | null>(null), [ask, setAsk] = useState<AskSeal | null>(null);
  if (home === undefined || !spots || move === undefined || job === undefined || last === undefined) return null;
  if (job?.kind === "move") {
    if (changing) setChanging(false); // chuyển xong thì không mở lại mẫu vừa điền
    if (change) setChange(null);
    return <Moving job={job} />;
  }

  const reload = async () => { await Promise.all([reloadHome(), reloadSpots()]); }, busy = !!job, { main, copy } = spots;
  /** Dùng nơi này từ giờ, bỏ mọi việc chuyển kho còn dở */
  const adopt = async (spot: Next, said: Note = { text: "Đã chuyển. Từ giờ backup được lưu vào đây." }) => {
    const now = await loadSpot(), same = !!now && (await sameSpot(now, spot));
    if (!same) await send({ to: "bg", type: "copy-halt" });
    await useSpot(spot);
    await openLedger().clear();
    await chrome.storage.local.remove("move");
    // Kho chính đổi chỗ thì bản sao phải so lại từ đầu; còn bản sao vừa thành kho chính thì không còn bản sao nữa
    if (!(await loadCopy())) await chrome.storage.local.remove("copy"); else if (!same) await chrome.storage.local.set({ copy: { at: Date.now() } });
    // Ghi vào chrome.storage để các trang khác biết mà đọc lại
    await chrome.storage.local.set({ placeName: placeOf(spot).path, folderAlways: spot.kind === "local" ? null : true });
    setChange(null);
    setAsk(null);
    setChanging(false);
    setNote(said);
    await reload();
    if (held && spot.kind !== "local") void send({ to: "bg", type: "start", kind: "today" }); else void send({ to: "bg", type: "sync" }).catch(() => {});
  };
  /** Vừa chọn xong một nơi. Khác nơi đang dùng thì hỏi có chép bản backup sang không. */
  const choose = async (spot: Next, said: Note) => {
    const now = await loadSpot(), second = await loadCopy();
    if (second && (await sameHome(second, spot))) { setAsk(null); return setNote({ text: 'Đây là nơi đang giữ bản sao. Muốn dùng nó làm kho chính thì bấm "Dùng làm kho chính" trong phần kết nối ở khung Bản sao.', bad: true }); }
    if (!now || (await sameHome(now, spot))) return adopt(spot, said);
    const inside = now.kind === "local" && spot.kind === "local" ? await now.folder.resolve(spot.folder) : null;
    if (inside && /^(\d+|_logs)$/.test(inside[0] ?? "")) return setNote({ text: "Thư mục này nằm bên trong bản backup đang dùng. Hãy chọn thư mục khác.", bad: true });
    const c = await survey(now, spot);
    if (!c.any && !c.problem) return adopt(spot, said);
    setNote(null);
    setAsk(null);
    setChange(c);
  };
  const enter: FormProps["enter"] = async (next, found, seal, said) => {
    const r = await settle(next, found, seal, main);
    if ("bad" in r) return setNote({ text: r.bad, bad: true });
    if ("ask" in r) { setNote(null); return setAsk({ spot: next, found, said }); }
    await choose(r.spot, { text: said(r.accounts) });
  };
  const lost = !!home && home.state !== "granted";
  // Mất kết nối thì mở sẵn mẫu, vì cách sửa nằm trong đó. Thư mục thì chỉ cần cho phép lại, có nút ngay trong khung.
  const form = !home || changing || (lost && home.place.kind !== "local"), free = !move || (move.report?.outcome === "done" && !move.report.failed.length);
  const savedAt = last && last.outcome !== "failed" ? Date.parse(last.finishedAt) : 0;
  return (
    <section>
      {!home && <p>Tin nhắn chỉ được ghi vào nơi bạn chọn ở đây, không gửi đi đâu khác.</p>}
      {move && <MoveResult move={move} busy={busy} adopt={(s) => void adopt(s)} close={() => void chrome.storage.local.remove("move")} />}
      {change ? <AskMove change={change} busy={busy} set={setChange} adopt={(s) => void adopt(s)} />
        : free && (
          <>
            {ask && <SealSteps ask={ask} cancel={() => setAsk(null)} done={(spot, accounts) => choose(spot, { text: `${ask.found.lock || ask.found.strange.length ? "Đã mở bản mã hoá." : "Đã bật mã hoá."} ${ask.said(accounts)}` })} />}
            {/* Chỉ giấu mẫu đi, để bấm Huỷ thì những gì đã điền vẫn còn */}
            <div className="kept" hidden={!!ask}>
              <OldCopy key={`old ${home?.place.id}`} />
              {home && main && (
                <section className="daily">
                  <Head title="Kho chính" spot={main} />
                  <p className="hint">{savedAt > 0 && `Lưu lần cuối ${when(savedAt)}. `}{home.place.sealed ? "Chỉ xem được bằng ZaloKeep Pro." : "Mở được ảnh và tin nhắn bằng phần mềm khác."} Mỗi tài khoản Zalo có một thư mục con riêng.</p>
                  {home.place.kind === "local" && <FolderAccess home={home} held={!!held} setNote={setNote} reload={reload} />}
                  {!form && <div className="row"><button onClick={() => { setNote(null); setChanging(true); }}>Đổi nơi lưu</button></div>}
                </section>
              )}
              {form && (
                <>
                  <PlaceForm role="main" spot={main} first="local" lost={lost} held={!!held} setNote={setNote} enter={enter} reload={reload} />
                  {home && <p className="hint">Đổi sang nơi khác thì được hỏi có chép bản backup đang có sang không. Dữ liệu ở nơi cũ luôn giữ nguyên.</p>}
                  {home && changing && <button className="link" onClick={() => { setNote(null); setChanging(false); }}>Thôi, giữ nơi đang dùng</button>}
                </>
              )}
              <Said note={note} />
              {main && <CopyCard key={`copy ${placeOf(main).id}`} main={main} spot={copy} promote={(s) => adopt(s, { text: "Đã chuyển. Bản sao cũ giờ là kho chính, backup được lưu vào đây." })} reload={reload} />}
              <SealCards main={main} copy={copy} busy={busy} reload={reload} />
            </div>
            {ask && <Said note={note} />}
          </>
        )}
      {(change || !free) && <Said note={note} />}
    </section>
  );
}
