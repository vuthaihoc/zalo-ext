/** Dọn máy, ở mục Dung lượng: bỏ khỏi thư mục trên máy những ảnh, video và tệp cũ mà bản sao đã giữ. */
import { useEffect, useRef, useState } from "react";
import { openPlace } from "../app/go.ts";
import { send, type CleanedState, type CopyState, type Job } from "../app/messages.ts";
import { monthsAgo } from "../core/day.ts";
import { olderThan } from "../core/usage.ts";
import { placeOf } from "../storage/place.ts";
import type { SavedUsed } from "../storage/place.ts";
import { vn } from "./beyond.ts";
import { number, useCopying, useHomes, useStored } from "./hooks.ts";
import { sizeOf } from "./library/parts.tsx";
import { useTask } from "./Seal.tsx";

const KEEP = [3, 6, 12, 24] as const, NAMES: Record<number, string> = { 3: "3 tháng", 6: "6 tháng", 12: "1 năm", 24: "2 năm" };

export function Clean({ used, today }: { used: SavedUsed; today: string }) {
  const [homes] = useHomes(), state = useStored<CopyState>("local", "copy"), last = useStored<CleanedState>("local", "cleaned"), job = useStored<Job>("session", "job"), copying = useCopying(), task = useTask();
  const [keep, setKeep] = useState<number>(12), [sure, setSure] = useState(false), box = useRef<HTMLElement>(null), shown = homes?.main?.spot.kind === "local" && !!used.months;
  // Bấm "Dọn máy…" ở thẻ Kho chính thì tới thẳng đây. Mấy bảng phía trên hiện ra sau thì đẩy phần này xuống, nên phải cuộn lại, cho tới khi người dùng tự cuộn hay bấm.
  useEffect(() => {
    if (!shown || !box.current || location.hash !== "#usage/clean") return;
    const watch = new ResizeObserver(() => box.current?.scrollIntoView()), stop = () => watch.disconnect(), hands = ["wheel", "pointerdown", "keydown"], t = setTimeout(stop, 3000);
    watch.observe(box.current.parentElement!);
    for (const h of hands) addEventListener(h, stop, { passive: true });
    return () => { stop(); clearTimeout(t); for (const h of hands) removeEventListener(h, stop); };
  }, [shown]);
  if (!homes || state === undefined || last === undefined || job === undefined || copying === undefined || homes.main?.spot.kind !== "local" || !used.months) return null;
  const main = homes.main.spot, copy = homes.copy?.spot, before = monthsAgo(today, keep), heavy = olderThan(used.months, before.slice(0, 7)), all = olderThan(used.months, monthsAgo(today, KEEP[0]).slice(0, 7));
  const to = copy && placeOf(copy);
  /** Phải gọi ngay trong cú bấm, vì có thể phải xin quyền */
  const go = () => void task.run(async () => {
    for (const p of [placeOf(main), to!]) if ((await p.allowed()) !== "granted" && (await p.allow().catch(() => "denied")) !== "granted") throw new Error(`Chưa dùng được ${p.label}. ${p.need} Bấm lại để thử lần nữa.`);
    setSure(false);
    await send({ to: "bg", type: "copy", clean: before });
  });
  const p = copying?.progress, now = copying?.cleaning === "now";
  return (
    <section ref={box}>
      <h2>Dọn máy</h2>
      {copying?.cleaning ? (
        <>
          <p>{copying.stopping ? "Đang dừng…" : now && p?.totalFiles ? `Đang so với bản sao rồi dọn: ${number(p.files)}/${number(p.totalFiles)} file, ${sizeOf(p.bytes)}/${sizeOf(p.totalBytes)}` : "Đang kiểm tra bản sao đã đủ chưa…"}</p>
          <progress max={(now && p?.totalBytes) || 1} value={now && p?.totalBytes ? p.bytes : undefined} aria-label="Tiến độ dọn máy" />
          <div className="row"><button disabled={copying.stopping} onClick={() => void send({ to: "bg", type: "copy-stop" }).catch(() => {})}>Dừng</button></div>
        </>
      ) : (
        <>
          {last && <Result last={last} />}
          {!to ? (
            <><p>Có bản sao rồi thì ảnh, video và tệp cũ không cần nằm trên máy nữa: dọn đi cho nhẹ, lúc xem thì lấy từ bản sao.</p><div className="row"><button onClick={() => void openPlace()}>Mở Nơi lưu</button></div></>
          ) : !state?.done ? <p>Đợi bản sao chép xong lần đầu thì dọn được.</p>
          : !all.files ? <p>Chưa có gì để dọn: ảnh, video và tệp trên máy đều là của khoảng {NAMES[KEEP[0]]} gần đây. Có thứ cũ hơn thì ở đây hiện nút dọn.</p> : (
            <>
              <p>Bỏ khỏi máy những ảnh, video, tin thoại và tệp cũ mà bản sao đã giữ. Tin nhắn vẫn ở lại trên máy.</p>
              <label className="limit">Giữ trên máy <select value={keep} disabled={task.busy} onChange={(e) => { setKeep(Number(e.target.value)); setSure(false); }}>{KEEP.map((n) => <option key={n} value={n}>{NAMES[n]} gần nhất</option>)}</select></label>
              {!heavy.files ? <p className="hint">Không có gì cũ hơn thế.</p> : sure ? (
                <>
                  <p className="warn"><strong>Xoá {number(heavy.files)} file, {sizeOf(heavy.bytes)}, gửi trước ngày {vn(before)} khỏi máy này?</strong> Sau đó chúng chỉ còn một bản ở {to.label}: mất nơi đó là mất hẳn, và muốn xem lại thì {copy.kind === "local" ? "phải nối ổ đĩa đó" : "cần có mạng"}.</p>
                  <p className="hint">Mỗi file được so với bản sao trước khi xoá, file nào chưa khớp thì để lại. File xoá đi không nằm trong Thùng rác. Nếu Google Drive hay Dropbox đang tự đồng bộ thư mục này thì chúng cũng xoá theo ở đó.{copy.kind === "local" && " Bản sao cũng là một thư mục, nên chỉ nhẹ máy khi nó nằm ở ổ đĩa khác."}</p>
                  <div className="row"><button className="main" disabled={task.busy || !!job || !!copying} onClick={go}>Xoá khỏi máy</button><button onClick={() => setSure(false)}>Huỷ</button></div>
                </>
              ) : <div className="row"><button disabled={task.busy || !!job || !!copying} onClick={() => setSure(true)}>Dọn {sizeOf(heavy.bytes)}</button>{(!!job || !!copying) && <span className="hint">Đợi việc đang chạy xong đã.</span>}</div>}
            </>
          )}
          {task.said}
        </>
      )}
    </section>
  );
}

function Result({ last }: { last: CleanedState }) {
  const { files, bytes, kept, outcome, error, before } = last, did = files > 0 && `Đã dọn ${number(files)} file, nhẹ được ${sizeOf(bytes)}.`;
  if (outcome === "failed") return <p className="bad" role="alert">{did} {files ? "Phần còn lại chưa dọn được" : "Chưa dọn được"}: {error?.message}</p>;
  return (
    <>
      <p className={outcome === "done" && files ? "good" : ""} role="status">{outcome === "stopped" ? `Đã dừng. ${did || "Chưa dọn file nào."}` : did ? `✓ ${did}` : `Không có gì gửi trước ngày ${vn(before)} để dọn.`}</p>
      {kept > 0 && <p className="hint">{number(kept)} file cũ được để lại vì bản sao chưa có đúng như vậy. Lần chép tới sẽ chép lại chúng.</p>}
    </>
  );
}
