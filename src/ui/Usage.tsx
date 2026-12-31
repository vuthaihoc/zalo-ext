import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { openPlace } from "../app/go.ts";
import type { CleanedState, Job, LastRun } from "../app/messages.ts";
import { dayOf } from "../core/day.ts";
import { messageOf } from "../core/errors.ts";
import { KINDS, type UsedKind } from "../core/usage.ts";
import { measure } from "../engine/usage.ts";
import { openCache } from "../library/cache.ts";
import { openThumbs, THUMB } from "../library/thumbs.ts";
import { Outbox } from "../storage/outbox.ts";
import { loadUsed, saveUsed, type SavedUsed } from "../storage/place.ts";
import { loadBeyond } from "../storage/reach.ts";
import { askPlace } from "./Allow.tsx";
import { vn } from "./beyond.ts";
import { Clean } from "./Clean.tsx";
import { number, useHome, useHomes, useStored, when, type Home } from "./hooks.ts";
import { sizeOf } from "./library/parts.tsx";
import { UsedPlaces, useRoom } from "./UsedPlaces.tsx";

/** Dung lượng bản backup. Nhớ lần đếm trước, và tự đếm lại khi đã có lượt backup mới hơn. */
export function useUsed(home: Home | null | undefined) {
  const last = useStored<LastRun>("local", "lastRun"), job = useStored<Job>("session", "job"), cleaned = useStored<CleanedState>("local", "cleaned");
  const [used, set] = useState<SavedUsed | null>(null), [counting, setCounting] = useState(false), [problem, setProblem] = useState("");
  const [asked, ask] = useState(0), force = useRef(false);
  const place = home?.place, granted = home?.state === "granted", busy = !!job, ready = last !== undefined && job !== undefined && cleaned !== undefined, finished = Math.max(last ? Date.parse(last.finishedAt) : 0, cleaned?.at ?? 0);
  useEffect(() => {
    if (!place || !ready) return;
    const stop = new AbortController(), off = () => stop.signal.aborted;
    void (async () => {
      const saved = await loadUsed(), old = saved?.place === place.id ? saved : null;
      if (off()) return;
      set(old);
      if (!granted || busy || (old?.months && old.at > finished && !force.current)) return;
      force.current = false;
      setCounting(true); setProblem("");
      const at = Date.now(); // lượt backup xong trong lúc đang đếm thì lần sau phải đếm lại
      try {
        const store = place.open(stop.signal), { away, cleaned } = await loadBeyond(store), gone = Object.values(cleaned?.accounts ?? {});
        const now: SavedUsed = { ...(await measure(store)), place: place.id, at, ...(away && { away: { since: away.since, label: away.where.label } }), ...(cleaned && { cleaned: { files: gone.reduce((n, a) => n + a.files, 0), bytes: gone.reduce((n, a) => n + a.bytes, 0), before: cleaned.before, label: cleaned.where.label } }) };
        if (off()) return;
        await saveUsed(now);
        set(now);
      } catch (e) { if (!off()) setProblem(messageOf(e)); }
      if (!off()) setCounting(false);
    })();
    return () => { stop.abort(); setCounting(false); };
  }, [place?.id, granted, busy, ready, finished, asked]);
  return { used, counting, problem, recount: () => { force.current = true; ask((n) => n + 1); } };
}

interface Here { program: number; index: number; /** Ảnh thu nhỏ của ảnh, video và tệp */ thumbs: number; held: number; state: number; /** Đã xoá nhưng Chrome chưa trả lại chỗ trên đĩa */ slack: number }
/** Extension chiếm bao nhiêu trên máy này, không tính bản backup. */
async function onDevice(): Promise<Here> {
  const [estimate, settings, held, indexed, thumbs, program] = await Promise.all([
    navigator.storage.estimate() as Promise<StorageEstimate & { usageDetails?: { indexedDB?: number } }>,
    chrome.storage.local.getBytesInUse(null), new Outbox().size(), openCache().then((c) => c.find("")), openThumbs().then((s) => s.size()).catch(() => 0),
    new Promise<FileSystemDirectoryEntry>((ok) => chrome.runtime.getPackageDirectoryEntry((d) => ok(d as unknown as FileSystemDirectoryEntry))).then(sizeOfDir),
  ]);
  const all = estimate.usage ?? 0;
  // Chrome chỉ cho biết tổng của mọi cơ sở dữ liệu. Ngoài phần giữ tạm và ảnh thu nhỏ thì gần như toàn bộ là mục lục.
  const rest = Math.max(0, (estimate.usageDetails?.indexedDB ?? all) - held - thumbs), index = indexed.length ? rest : 0, slack = !index && rest > 256 * 1024 ? rest : 0;
  return { program, index, thumbs, held, slack, state: settings + Math.max(0, all - index - thumbs - held - slack) };
}
async function sizeOfDir(dir: FileSystemDirectoryEntry): Promise<number> {
  const reader = dir.createReader();
  let sum = 0;
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no)); // mỗi lần chỉ trả một phần
    if (!some.length) return sum;
    for (const e of some) sum += e.isDirectory ? await sizeOfDir(e as FileSystemDirectoryEntry) : (await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))).size;
  }
}

const NAMES: Record<UsedKind, string> = { images: "Ảnh", videos: "Video", voices: "Tin nhắn thoại", files: "Tệp", messages: "Tin nhắn", other: "Ảnh đại diện, nhãn dán, chữ để tìm, nhật ký, báo cáo" };

const Line = (p: { name: string; note?: string; count?: string; bytes: number; children?: ReactNode }) => (
  <tr><th scope="row">{p.name}{p.note && <small>{p.note}</small>}{p.children}</th><td>{p.count}</td><td>{p.bytes ? sizeOf(p.bytes) : "Trống"}</td></tr>
);

export function UsageView() {
  const [home, reload] = useHome(), [homes, reloadHomes] = useHomes(), many = !!homes?.main && homes.list.length > 1, room = useRoom(homes && !many ? home?.place : undefined);
  const { used, counting, problem, recount } = useUsed(home);
  const [here, set] = useState<Here | null>(), [said, say] = useState("");
  const look = useCallback(() => onDevice().then(set, () => set(null)), []);
  useEffect(() => { void look(); window.addEventListener("focus", look); return () => window.removeEventListener("focus", look); }, [look, used?.at]);
  if (home === undefined) return null;
  const forget = () => void openThumbs().then((s) => s.clear()).then(() => say("Đã xoá ảnh thu nhỏ."), () => say("Chưa xoá được, hãy thử lại.")).then(look);
  const clear = () => void openCache().then((c) => c.clear()).then(() => say("Đã xoá mục lục."), () => say("Chưa xoá được, hãy thử lại.")).then(look);
  return (
    <div className="usage">
      {many && <UsedPlaces homes={homes} main={used} counting={counting} reload={reloadHomes} />}
      <section aria-busy={counting}>
        <h2>{many ? "Trong kho chính" : "Bản backup"}</h2>
        {!home ? <><p>Chưa chọn nơi lưu.</p><button className="main" onClick={() => void openPlace()}>Chọn nơi lưu</button></> : (
          <>
            {used && <p className="total">{sizeOf(used.bytes)}<small>{number(used.files)} file trong {home.place.label}</small></p>}
            {room && <p className={room.low ? "warn" : "hint"}>{room.text}</p>}
            {used?.away && <p className="hint">Chưa tính tin cũ tới ngày {vn(used.away.since)}, đang nằm ở {used.away.label}.</p>}
            {!!used?.cleaned?.files && <p className="hint">Chưa tính {number(used.cleaned.files)} file ({sizeOf(used.cleaned.bytes)}) gửi trước ngày {vn(used.cleaned.before)} đã dọn khỏi máy, đang nằm ở {used.cleaned.label}.</p>}
            {used && used.files > 0 && (
              <table><tbody>
                {KINDS.filter((k) => used.kinds[k].files).sort((a, b) => used.kinds[b].bytes - used.kinds[a].bytes).map((k) => <Line key={k} name={NAMES[k]} count={`${number(used.kinds[k].files)} file`} bytes={used.kinds[k].bytes} />)}
              </tbody></table>
            )}
            {problem && <p className="bad" role="alert">{problem}</p>}
            {home.state !== "granted"
              ? <div className="row"><button onClick={() => void askPlace(home.place).then(reload, () => {})}>{__DRIVE__ && home.place.kind === "drive" ? "Đăng nhập Google để đếm" : "Cho phép đọc nơi lưu để đếm"}</button></div>
              : <div className="row"><button disabled={counting} onClick={recount}>{counting ? "Đang đếm…" : "Đếm lại"}</button>{used && !counting && <span className="hint">Đếm lúc {when(used.at)}</span>}</div>}
          </>
        )}
      </section>
      {used && home?.state === "granted" && <Clean used={used} today={dayOf(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone)} />}
      <section>
        <h2>Extension trên máy này</h2>
        {here === null && <p className="bad" role="alert">Chrome chưa cho biết dung lượng. Hãy tải lại trang này.</p>}
        {here && (
          <>
            <p className="total">{sizeOf(here.program + here.index + here.thumbs + here.held + here.slack + here.state)}<small>không tính bản backup</small></p>
            <table><tbody>
              <Line name="Mục lục Thư viện" note="Có cả chữ trong tin nhắn, để mở và tìm nhanh. Xoá đi thì lần mở sau đọc lại từ kho, bản backup không bị đụng tới." bytes={here.index}>
                {here.index > 0 && <button onClick={clear}>Xoá mục lục</button>}<span role="status">{said}</span>
              </Line>
              {here.thumbs > 0 && <Line name="Ảnh thu nhỏ" note={`Để ảnh, video và trang đầu của tệp trong Thư viện hiện nhanh. Tối đa ${sizeOf(THUMB.all)}, đầy thì tự bỏ ảnh lâu không xem. Xoá đi thì tạo lại khi bạn xem.`} bytes={here.thumbs}><button onClick={forget}>Xoá ảnh thu nhỏ</button></Line>}
              {here.held > 0 && <Line name="Đang giữ tạm" note="Tin và ảnh chờ ghi vào nơi lưu. Ghi xong thì tự xoá." bytes={here.held} />}
              {here.slack > 0 && <Line name="Chờ Chrome dọn" note="Đã xoá rồi, Chrome sẽ tự trả lại chỗ này sau." bytes={here.slack} />}
              <Line name="Chương trình" bytes={here.program} />
              <Line name="Cài đặt và trạng thái" bytes={here.state} />
            </tbody></table>
            <p className="hint">Ảnh gốc và video bạn xem trong Thư viện được đọc thẳng từ kho, không lưu thêm bản nào trên máy.</p>
          </>
        )}
      </section>
    </div>
  );
}
