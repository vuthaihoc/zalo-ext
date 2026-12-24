/** Mỗi nơi đã nối đang chứa bao nhiêu, và tài khoản Google còn bao nhiêu chỗ. */
import { useEffect, useRef, useState } from "react";
import type { CopyState, Job } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import type { Amount } from "../core/usage.ts";
import { measure } from "../engine/usage.ts";
import { copiedTo, placeOf, saveCount, type Around, type Conn, type Count, type Place } from "../storage/place.ts";
import { askPlace } from "./Allow.tsx";
import { number, useStored, when } from "./hooks.ts";
import { sizeOf } from "./library/parts.tsx";
import { KINDS } from "./PlaceForms.tsx";
import { roomText } from "./room.ts";

/** Chỗ trống của nơi này. Không hỏi được thì thôi, vì đây chỉ là thông tin thêm */
export function useRoom(place: Place | undefined) {
  const [room, set] = useState<ReturnType<typeof roomText> | null>(null);
  useEffect(() => {
    let off = false;
    set(null);
    void (async () => { const r = place?.room && (await place.allowed()) === "granted" ? await place.room() : null; if (r && !off) set(roomText(r)); })().catch(() => {});
    return () => { off = true; };
  }, [place?.id]);
  return room;
}

/** Kho chính tự đếm. Bản sao thì cộng từ sổ chép. Nơi khác phải bấm mới đếm: kho lớn có hơn trăm nghìn file, Google Drive đếm rất lâu còn S3 tính tiền theo lượt hỏi. */
export function UsedPlaces({ homes, main, counting, reload }: { homes: Around; /** Số của kho chính */ main: Amount | null; counting: boolean; reload: () => Promise<void> }) {
  return (
    <section>
      <h2>Theo nơi lưu</h2>
      <table><tbody>
        {homes.list.map((c) => (c === homes.main ? <Row key={c.id} conn={c} title="Kho chính" amount={main} none={counting ? "Đang đếm…" : "Chưa đếm"} /> : c === homes.copy ? <CopyRow key={c.id} conn={c} main={homes.main} /> : <OtherRow key={c.id} conn={c} reload={reload} />))}
      </tbody></table>
    </section>
  );
}

function Row({ conn, title, amount, none, children }: { conn: Conn; title: string; amount: Amount | null | undefined; /** Ghi gì khi chưa có số */ none: string; children?: React.ReactNode }) {
  const place = placeOf(conn.spot), room = useRoom(place);
  return (
    <tr>
      <th scope="row">{title}<small>{place.kind === "local" && "Thư mục "}{place.path}{place.account && `, ${place.account}`}</small>{room && <small className={room.low ? "warn" : undefined}>{room.text}</small>}{children}</th>
      <td>{!!amount?.files && `${number(amount.files)} file`}</td><td>{!amount ? none : amount.files ? sizeOf(amount.bytes) : "Trống"}</td>
    </tr>
  );
}

function CopyRow({ conn, main }: { conn: Conn; main: Conn | null }) {
  const state = useStored<CopyState>("local", "copy"), [amount, set] = useState<Amount | null>();
  useEffect(() => { let off = false; if (main) void copiedTo(main, conn).then((a) => { if (!off) set(a); }, () => { if (!off) set(null); }); return () => { off = true; }; }, [main?.id, conn.id, state?.done, state?.error]);
  return (
    <Row conn={conn} title="Bản sao" amount={amount?.files ? amount : null} none={amount === undefined ? "" : "Chưa chép"}>
      {!!amount?.files && <small>{state?.done ? `Tính tới lần chép lúc ${when(state.done)}.` : "Chưa chép xong lần đầu."} Nhật ký và mục lục chỉ nằm ở kho chính, nên không có trong số này.</small>}
    </Row>
  );
}

function OtherRow({ conn, reload }: { conn: Conn; reload: () => Promise<void> }) {
  const job = useStored<Job>("session", "job"), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), stop = useRef<AbortController>(null), count: Count | undefined = conn.count;
  useEffect(() => () => stop.current?.abort(), []);
  const go = async () => {
    const { signal } = (stop.current = new AbortController()), place = placeOf(conn.spot);
    setBusy(true); setProblem("");
    try {
      if ((await place.allowed()) !== "granted" && (await askPlace(place)) !== "granted") throw new Error(place.need);
      const at = Date.now(), { files, bytes } = await measure(place.open(signal));
      signal.throwIfAborted();
      await saveCount(conn.id, { files, bytes, at });
      await reload();
    } catch (e) { if (!signal.aborted) setProblem(messageOf(e)); }
    if (!signal.aborted) setBusy(false);
  };
  return (
    <Row conn={conn} title={KINDS[conn.spot.kind]![0]} amount={count} none={busy ? "" : "Chưa đếm"}>
      {count && !busy && <small>Đếm lúc {when(count.at)}.</small>}
      {problem && <small className="bad" role="alert">{problem}</small>}
      <button disabled={busy || !!job} onClick={() => void go()}>{busy ? "Đang đếm…" : count ? "Đếm lại" : "Đếm"}</button>
    </Row>
  );
}
