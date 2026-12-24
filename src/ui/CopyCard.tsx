/** Khung Bản sao ở mục Nơi lưu: thêm, đổi, gỡ, xem đã chép tới đâu, và dùng bản sao làm kho chính khi kho chính hỏng. */
import { useEffect, useState } from "react";
import { send, type CopyState } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import { holdsOld } from "../engine/leave.ts";
import type { Lost } from "../engine/lost.ts";
import { dropCopy, loadCopy, placeOf, sameRoof, sameSpot, tooClose, useCopy, type Next, type Spot } from "../storage/place.ts";
import { AWAY, CLEANED, loadBeyond, type Beyond } from "../storage/reach.ts";
import { writeJson } from "../storage/store.ts";
import { partOf, vn } from "./beyond.ts";
import { number, useCopying, useStored, when } from "./hooks.ts";
import { size } from "./Move.tsx";
import { Head, PlaceForm, Said, settle, type FormProps, type Note } from "./PlaceForms.tsx";
import { SealSteps, useTask, type AskSeal } from "./Seal.tsx";

const DAY = 86_400_000;

export function CopyCard({ main, spot, promote, reload }: { main: Spot; spot: Spot | null; /** Dùng bản sao làm kho chính */ promote: (s: Spot) => Promise<void>; reload: () => Promise<void> }) {
  const state = useStored<CopyState>("local", "copy"), [open, set] = useState<"form" | "drop" | "promote" | null>(null), [note, setNote] = useState<Note>(null), [ask, setAsk] = useState<AskSeal | null>(null), task = useTask();
  // Phần cũ nằm ở đâu, khi kho chính chỉ giữ phần mới. Chưa đọc được kho chính thì chưa biết, lúc bấm sẽ hỏi lại
  const [old, setOld] = useState<Beyond | null>(null), cleaned = useStored<{ at: number }>("local", "cleaned")?.at;
  useEffect(() => { let alive = true; void (async () => { const p = placeOf(main); if ((await p.allowed()) === "granted") { const b = await loadBeyond(p.open()); if (alive) setOld(b); } })().catch(() => {}); return () => { alive = false; }; }, [placeOf(main).id, spot && placeOf(spot).id, cleaned]);
  if (state === undefined) return null;
  /** Bản sao đang nối giữ bản duy nhất của phần cũ */
  const only = !!old?.where && !!spot && placeOf(spot).id === old.where.id;
  const show = (what: typeof open) => { setNote(null); setAsk(null); task.say(""); set(what); }, place = spot && placeOf(spot);

  const use = async (next: Next, said: string) => {
    if (await tooClose(main, next)) return setNote({ text: "Bản sao phải nằm ở chỗ khác kho chính. Nằm chung hay lồng vào nhau thì hỏng một là mất cả hai.", bad: true });
    const home = placeOf(main).open(), old = await loadBeyond(home), to = placeOf(next);
    if (old.where && old.where.id !== to.id) {
      if (!(await holdsOld(home, to.open(), old))) return setNote({ text: `${partOf(old)} chỉ có ở ${old.where.label}, nên bản sao phải là nơi đó. Muốn dùng nơi khác thì lấy ${old.where.label} làm kho chính trước, rồi thêm bản sao mới.`, bad: true });
      // Vẫn là kho đó nhưng đã đổi chỗ hoặc đổi địa chỉ
      const where = { id: to.id, label: to.label };
      for (const [path, was] of [[AWAY, old.away], [CLEANED, old.cleaned]] as const) if (was) { await home.read(path); await writeJson(home, path, { ...was, where }); }
    }
    const now = await loadCopy(), same = !!now && (await sameSpot(now, next));
    await send({ to: "bg", type: "copy-halt" });
    await useCopy(next);
    // Chỉ sửa kết nối thì vẫn nhớ lần chép trước
    await chrome.storage.local.set({ copy: { ...(same && state), at: (same && state?.at) || Date.now(), tries: 0, error: undefined, stopped: undefined } satisfies CopyState });
    show(null);
    setNote({ text: said });
    await reload();
    await send({ to: "bg", type: "copy" });
  };
  const enter: FormProps["enter"] = async (next, found, seal, said) => {
    if (await tooClose(main, next)) return use(next, "");
    const r = await settle(next, found, seal, spot);
    if ("bad" in r) return setNote({ text: r.bad, bad: true });
    if ("ask" in r) { setNote(null); return setAsk({ spot: next, found, said }); }
    await use(r.spot, said(r.accounts));
  };
  /** Phải gọi ngay trong cú bấm, vì có thể phải xin quyền */
  const go = (o: { force?: true; forget?: true } = {}) => void task.run(async () => {
    setNote(null);
    for (const p of [placeOf(main), place!]) if ((await p.allowed()) !== "granted" && (await p.allow().catch(() => "denied")) !== "granted") throw new Error(`Chưa dùng được ${p.label}. ${p.need} Bấm lại để thử lần nữa.`);
    await send({ to: "bg", type: "copy", ...o });
  });
  const drop = () => void task.run(async () => {
    const old = await loadBeyond(placeOf(main).open());
    if (old.where?.id === place!.id) throw new Error(`Chưa gỡ được. ${partOf(old)} chỉ có ở đây.`);
    await send({ to: "bg", type: "copy-halt" });
    await dropCopy();
    await chrome.storage.local.remove("copy");
    show(null);
    setNote({ text: `Đã gỡ. Những gì đã chép vẫn còn nguyên ở ${place!.path}.` });
    await reload();
  });

  if (!spot || !place) return (
    <>
      <section className="daily">
        <Head title="Bản sao" />
        <p>Chưa có. {main.kind === "local" ? "Hỏng máy này là mất hết backup." : "Mất kho này là mất hết backup."}</p>
        {old?.where && <p className="warn">{partOf(old)} nằm ở {old.where.label}. Thêm đúng nơi đó làm bản sao thì mới xem được.</p>}
        {open !== "form" && <div className="row"><button onClick={() => show("form")}>Thêm bản sao</button></div>}
      </section>
      {open === "form" && <Form {...{ ask, setAsk, use, enter, setNote, reload }} spot={null} first={main.kind === "s3" && __DRIVE__ ? "drive" : "s3"} lost={false} close={() => show(null)} />}
      <Said note={note} />
    </>
  );
  return (
    <>
      <section className="daily">
        <Head title="Bản sao" spot={spot} />
        {open === "drop" ? (
          <>
            <p><strong>Gỡ bản sao này?</strong> ZaloKeep Pro thôi chép sang đó. Những gì đã chép vẫn còn nguyên, bạn tự xoá nếu không cần nữa.{spot.seal && " Muốn mở lại nó sau này thì vẫn cần mật khẩu hoặc mã khôi phục."}</p>
            <div className="row"><button className="main" disabled={task.busy} onClick={drop}>Gỡ bản sao</button><button disabled={task.busy} onClick={() => show(null)}>Huỷ</button></div>
          </>
        ) : open === "promote" ? (
          <>
            <p><strong>Dùng bản sao làm kho chính?</strong> Từ giờ backup được lưu vào đây, và Thư viện đọc từ đây. {placeOf(main).label} để nguyên, không bị xoá.</p>
            <p className="hint">{state?.done ? `Chép xong lần cuối lúc ${when(state.done)}. Tin mới hơn chỉ có ở kho chính cũ.` : "Bản sao này chưa chép xong lần nào, nên còn thiếu."} Sau đó bạn sẽ chưa có bản sao, nhớ thêm lại.</p>
            <div className="row"><button className="main" disabled={task.busy} onClick={() => void task.run(async () => { if ((await place.allowed()) !== "granted" && (await place.allow().catch(() => "denied")) !== "granted") throw new Error(place.need); await promote(spot); })}>Dùng làm kho chính</button><button disabled={task.busy} onClick={() => show(null)}>Huỷ</button></div>
          </>
        ) : <Status {...{ state, main, spot, go, show, beyond: old, only }} busy={task.busy} open={open === "form"} />}
        {task.said}
      </section>
      {open === "form" && (
        <>
          {only && <p className="hint">Nơi này đang giữ những thứ kho chính không có, nên không gỡ hay thay ngay được. Bấm "Dùng làm kho chính" trước, rồi thêm bản sao mới. Ở mẫu dưới đây bạn vẫn sửa được kết nối.</p>}
          <div className="row">{!only && <button onClick={() => show("drop")}>Gỡ bản sao</button>}<button onClick={() => show("promote")}>Dùng làm kho chính</button></div>
          <Form {...{ ask, setAsk, use, enter, setNote, reload, spot }} first={spot.kind} lost={state?.error?.side === "copy" && ["key", "permission"].includes(state.error.code)} close={() => show(null)} />
        </>
      )}
      <Said note={note} />
    </>
  );
}

type FormBits = Pick<FormProps, "spot" | "lost" | "enter" | "setNote" | "reload"> & { ask: AskSeal | null; setAsk: (a: AskSeal | null) => void; use: (s: Next, said: string) => Promise<void>; first: Spot["kind"]; close: () => void };
function Form({ ask, setAsk, use, close, ...props }: FormBits) {
  return (
    <>
      {ask && <SealSteps ask={ask} cancel={() => setAsk(null)} done={(s, accounts) => use(s, `${ask.found.lock || ask.found.strange.length ? "Đã mở bản mã hoá." : "Đã bật mã hoá."} ${ask.said(accounts)}`)} />}
      {/* Chỉ giấu mẫu đi, để bấm Huỷ thì những gì đã điền vẫn còn */}
      <div className="kept" hidden={!!ask}>
        <PlaceForm role="copy" held={false} {...props} />
        <button className="link" onClick={close}>Thôi, đóng mẫu này</button>
      </div>
    </>
  );
}

/** Mất ở đâu thì tìm lại ở đó */
const BACK: Record<Spot["kind"], string> = {
  drive: "Google giữ file đã xoá trong Thùng rác 30 ngày. Hãy mở Thùng rác của Google Drive, tìm và khôi phục chúng về chỗ cũ.",
  s3: "Nếu bucket có bật lưu nhiều phiên bản (versioning) thì bạn khôi phục được bản trước khi xoá trong trang quản lý S3.",
  local: "Hãy xem trong Thùng rác của máy, hoặc trong bản lưu khác của ổ đĩa đó, rồi trả chúng về chỗ cũ.",
};
function LostNote({ lost, spot, busy, go }: { lost: Lost; spot: Spot; busy: boolean; go: (o?: { forget?: true }) => void }) {
  return (
    <>
      <p className="bad" role="alert"><strong>Bản sao vừa mất {number(lost.files)} file mà kho chính không có{lost.from && (lost.from === lost.to ? `, gửi ngày ${vn(lost.from)}` : `, gửi từ ${vn(lost.from)} đến ${vn(lost.to!)}`)}.</strong>{lost.days > 0 && ` Trong đó có tin nhắn của ${number(lost.days)} ngày.`}</p>
      <p>{BACK[spot.kind]} Lấy lại xong thì bấm "Xem lại".</p>
      <div className="row"><button className="main" disabled={busy} onClick={() => go()}>Xem lại</button><button disabled={busy} title="Coi như những file này đã mất, thôi nhắc" onClick={() => go({ forget: true })}>Không cần nữa</button></div>
    </>
  );
}

function Status({ state, main, spot, go, show, busy, open, beyond, only }: { beyond: Beyond | null; only: boolean; state: CopyState | null; main: Spot; spot: Spot; go: (o?: { force?: true; forget?: true }) => void; show: (what: "form" | "promote" | null) => void; busy: boolean; open: boolean }) {
  const copying = useCopying(), { error, last, done } = state ?? {}, roof = sameRoof(main, spot) && <p className="hint">Đang chung {spot.kind === "s3" ? "bucket" : "tài khoản Google"} với kho chính, nên lỡ mất chỗ đó là mất cả hai.</p>;
  const old = beyond?.where && (only ? <p className="warn">{partOf(beyond)} chỉ có ở đây, kho chính không giữ. Đừng xoá nơi này.</p> : <p className="bad" role="alert">{partOf(beyond)} nằm ở {beyond.where.label}, không phải ở đây, nên đang không xem được.</p>);
  if (copying) {
    const p = copying.progress;
    return (
      <>
        <p>{copying.stopping ? "Đang dừng…" : copying.cleaning === "now" ? `Đã đủ như kho chính, đang dọn máy: ${number(p?.files ?? 0)}/${number(p?.totalFiles ?? 0)} file` : !p?.totalFiles ? "Đang xem hai bên có gì khác nhau…" : p.checking ? "Đang kiểm tra lại…" : `Đang chép${done ? "" : " lần đầu"}: ${number(p.files)}/${number(p.totalFiles)} file, ${size(p.bytes)}/${size(p.totalBytes)}`}</p>
        <progress max={p?.totalBytes || 1} value={p?.totalBytes ? p.bytes : undefined} aria-label="Tiến độ chép bản sao" />
        <p className="hint">Đóng trang này cũng được, backup vẫn chạy bình thường trong lúc chép. Tắt Chrome thì lần sau chép tiếp từ chỗ dở.</p>
        {old}
        <div className="row"><button disabled={copying.stopping} onClick={() => void send({ to: "bg", type: "copy-stop" }).catch(messageOf)}>Dừng</button></div>
      </>
    );
  }
  const change = !open && <button disabled={busy} onClick={() => show("form")}>{error?.code === "key" ? "Sửa kết nối" : only ? "Xem kết nối" : "Đổi hoặc gỡ bản sao"}</button>;
  if (error) {
    const days = Math.floor((Date.now() - (done ?? state!.at)) / DAY), shrunk = error.code === "shrunk";
    return (
      <>
        <p className="bad" role="alert"><strong>{days ? `${number(days)} ngày chưa chép được.` : "Chưa chép được."}</strong> {error.side === "main" && !shrunk && "Không đọc được kho chính: "}{error.message}{error.wait > 0 && ` Còn ${number(error.wait)} file đợi chép.`}</p>
        {shrunk && <p className="hint">Nếu bạn lỡ xoá hoặc đang trỏ nhầm thư mục, hãy sửa kho chính trước, hoặc dùng bản sao làm kho chính. Còn nếu bạn chủ ý xoá bớt thì cứ chép tiếp, những gì đã sang bản sao vẫn ở lại đó.</p>}
        {error.code === "permission" && spot.kind === "local" && <p className="hint">Khi Chrome hỏi, chọn "Cho phép mỗi lần truy cập" (Allow on every visit) để bản sao tự chép được.</p>}
        {old}
        <div className="row">
          {shrunk ? <><button className="main" disabled={busy} onClick={() => show("promote")}>Dùng bản sao</button><button disabled={busy} onClick={() => go({ force: true })}>Vẫn chép tiếp</button></> : <button className="main" disabled={busy} onClick={() => go()}>{error.code === "permission" ? "Cho phép" : "Thử lại"}</button>}
          {change}
        </div>
      </>
    );
  }
  const failed = last?.failed ?? [], lost = last?.lost;
  return (
    <>
      {lost && <LostNote {...{ lost, spot, busy, go }} />}
      {!done ? <p>{state?.stopped ? "Đã dừng, chưa chép xong lần đầu." : "Đang đợi chép lần đầu."}</p>
        : !last?.totalFiles ? <p>Kho chính chưa có gì để chép. Backup lần đầu xong thì bản sao tự chép.</p>
        : failed.length ? <p className="warn">Còn {number(failed.length)} file chưa chép được, lần tới sẽ thử lại.</p>
        : <p className={lost ? "" : "good"}>{!lost && "✓ "}Đủ như kho chính, chép xong {when(done)}</p>}
      {!!last?.totalFiles && <p className="hint">{number(last.totalFiles)} file, {size(last.totalBytes)}.{last.opened > 0 && ` Đã mở thử ${last.opened} file: đọc được.`}{last.left > 0 && ` ${number(last.left)} file vừa đổi trong lúc chép, để lần tới.`} Tự chép mỗi ngày một lần sau lượt backup, và xem lại toàn bộ mỗi tuần một lần.</p>}
      {failed.length > 0 && <details><summary>Xem các file này</summary><ul>{failed.map((f) => <li key={f.path}>{f.path.split("/").at(-1)}<small>{f.reason}</small></li>)}</ul></details>}
      {!!last?.mended && <p className="hint">Kho chính từng thiếu tin ở {number(last.mended)} ngày, đã được bù lại từ bản sao.</p>}
      {!!last?.healed && <p className="hint">Bản sao từng thiếu {number(last.healed)} file, đã chép lại từ kho chính.</p>}
      {!!last?.held && !only && <p className="hint">Bản sao còn giữ thêm {number(last.held)} file mà kho chính không còn. Bản sao không xoá theo.</p>}
      {old}
      {roof}
      <div className="row"><button disabled={busy} onClick={() => go()}>Chép ngay</button>{change}</div>
    </>
  );
}
