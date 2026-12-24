/** Bản sao đã chép tới đâu, và phải làm gì khi chép không được. Nằm trong thẻ của nơi đang làm bản sao. */
import type { ReactNode } from "react";
import { send, type CopyState } from "../app/messages.ts";
import { messageOf } from "../core/errors.ts";
import type { Lost } from "../engine/lost.ts";
import { sameRoof, type Spot } from "../storage/place.ts";
import type { Beyond } from "../storage/reach.ts";
import { partOf, vn } from "./beyond.ts";
import { number, useCopying, when } from "./hooks.ts";
import { size } from "./Move.tsx";

const DAY = 86_400_000;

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

export function CopyStatus({ state, main, spot, go, promote, busy, beyond, only, children }: {
  beyond: Beyond | null; /** Nơi này giữ bản duy nhất của phần cũ */ only: boolean; state: CopyState | null; main: Spot; spot: Spot; busy: boolean;
  go: (o?: { force?: true; forget?: true }) => void; /** Dùng bản sao làm kho chính */ promote: () => void; /** Các nút khác của thẻ này */ children: ReactNode;
}) {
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
  if (error) {
    const days = Math.floor((Date.now() - (done ?? state!.at)) / DAY), shrunk = error.code === "shrunk";
    return (
      <>
        <p className="bad" role="alert"><strong>{days ? `${number(days)} ngày chưa chép được.` : "Chưa chép được."}</strong> {error.side === "main" && !shrunk && "Không đọc được kho chính: "}{error.message}{error.wait > 0 && ` Còn ${number(error.wait)} file đợi chép.`}</p>
        {shrunk && <p className="hint">Nếu bạn lỡ xoá hoặc đang trỏ nhầm thư mục, hãy sửa kho chính trước, hoặc đặt bản sao làm kho chính. Còn nếu bạn chủ ý xoá bớt thì cứ chép tiếp, những gì đã sang bản sao vẫn ở lại đó.</p>}
        {error.code === "permission" && spot.kind === "local" && <p className="hint">Khi Chrome hỏi, chọn "Cho phép mỗi lần truy cập" (Allow on every visit) để bản sao tự chép được.</p>}
        {old}
        <div className="row">
          {shrunk ? <><button className="main" disabled={busy} onClick={promote}>Đặt làm kho chính</button><button disabled={busy} onClick={() => go({ force: true })}>Vẫn chép tiếp</button></> : <button className="main" disabled={busy} onClick={() => go()}>{error.code === "permission" ? "Cho phép" : "Thử lại"}</button>}
          {!shrunk && children}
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
      <div className="row"><button disabled={busy} onClick={() => go()}>Chép ngay</button>{children}</div>
    </>
  );
}
