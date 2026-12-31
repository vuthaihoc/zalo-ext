import { useCallback, useMemo, useRef, type ReactNode } from "react";
import { dayOf } from "../../core/day.ts";
import { readable } from "../../core/links.ts";
import { facetOf, latest, type Label, type Shelves } from "../../library/browse.ts";
import { senderOf, type Archive, type Conv, type Hit } from "../../library/library.ts";
import { snippet } from "../../library/query.ts";
import type { Store } from "../../storage/store.ts";
import { number } from "../hooks.ts";
import { Face, useStickerLabel } from "./Face.tsx";
import { Cell, Grid, type Album } from "./Grid.tsx";
import { download, Marked, MISSING, openFile, Paged, sizeOf, useNear, viewable, when } from "./parts.tsx";
import { FileFace, Film, Kind, LinkFace, seconds, Thumb, useTube } from "./Thumb.tsx";
import type { Place } from "./Timeline.tsx";

const LABEL: Record<string, string> = { sticker: "[Nhãn dán]", call: "[Cuộc gọi]", contact: "[Danh thiếp]", location: "[Vị trí]", poll: "[Bình chọn]", image: "[Ảnh]", gif: "[Ảnh động]", video: "[Video]", voice: "[Tin nhắn thoại]", file: "[Tệp]", unknown: "[Tin chưa nhận diện]" };
export const TYPE = { group: "Nhóm", user: "Cá nhân", me: "Cloud của tôi", oa: "Trang OA" };

/** Hôm nay thì ghi giờ, năm nay thì ngày và tháng, xa hơn thì thêm năm. */
function brief(ts: number, tz: string, today: string) {
  const day = dayOf(ts, tz), [y, m, d] = day.split("-");
  return day === today ? when(ts, tz, false) : y === today.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${y!.slice(2)}`;
}

const Tag = ({ l }: { l: Label }) => <i className="tag" title={l.name} style={l.color ? { background: l.color } : undefined}><span className="sr">{l.name}</span></i>;

export function Conversations({ list, shelves, at, words = [], tz, today, view, open }: { list: Conv[]; view: string; shelves: Shelves; at: string | undefined; words?: string[]; tz: string; today: string; open: (c: Conv) => void }) {
  const sticker = useStickerLabel();
  return (
    <Paged list={list} size={80} view={view}>
      {(part) => (
        <ul className="convs">
          {part.map((c) => {
            const r = latest(c), who = r && r.k !== "system" && c.type === "group" ? c.people[r.f]?.[1] : "";
            return (
              <li key={c.key}>
                <button className="conv" aria-current={c.key === at || undefined} onClick={() => open(c)}>
                  <Face name={c.name} type={c.type} id={c.info.id} />
                  <span className="top"><b className="veil"><Marked text={c.name} words={words} /></b>{shelves.labelsOf(c.key).map((l) => <Tag key={l.id} l={l} />)}{shelves.pinned.has(c.key) && <Pin />}{r && <time>{brief(r.t, tz, today)}</time>}</span>
                  <span className="sub"><span className="veil">{who && `${who}: `}{r ? r.s.replace(/\s+/g, " ").slice(0, 120) || (r.n ? sticker(r.n) : LABEL[r.k]) || "" : ""}</span><small title="Số tin đã lưu">{number(c.info.totals.messages)}</small></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Paged>
  );
}

const Pin = () => <svg className="pin" viewBox="0 0 24 24" width="13" height="13" role="img" aria-label="Đã ghim trong Zalo"><path d="M15 3l6 6-3 1-3.5 3.5L14 18l-2 1-3.2-3.2L4 20.5 3.500 20l4.700-4.800L5 12l1-2 4.500-.5L14 6z" fill="currentColor" /></svg>;
const Liked = ({ h, inline }: { h: Hit; inline?: boolean }) => (h.row.r ? inline ? <span className="liked">· {h.row.e} {number(h.row.r)}</span> : <small className="liked">{h.row.e} {number(h.row.r)}</small> : null);

const same = (h: Hit, p: Place | null) => !!p && h.conv.key === p.conv && h.row.id === p.id;

export function Messages({ hits, at, words, tz, view, go }: { hits: Hit[]; view: string; at: Place | null; words: string[]; tz: string; go: (h: Hit) => void }) {
  const sticker = useStickerLabel();
  return (
    <Paged list={hits} size={60} view={view}>
      {(part) => <ul className="list hits">{part.map((h) => (
        <li key={h.conv.key + h.row.id}><button className="name" aria-current={same(h, at) || undefined} onClick={() => go(h)}>
          <small><b className="veil">{senderOf(h)}</b>{h.conv.type !== "user" && <> trong <b className="veil">{h.conv.name}</b></>}, {when(h.row.t, tz)}</small>
          <span className="veil"><Marked text={snippet(h.row.s, words) || (h.row.n ? sticker(h.row.n) : LABEL[h.row.k]) || ""} words={words} /></span>
          <Liked h={h} />
        </button></li>
      ))}</ul>}
    </Paged>
  );
}

/** Một ô trong lưới. Video hiện một khung hình của nó, kèm nút phát và độ dài. */
export function Tile({ h, root, store, tz, open }: { h: Hit; root: string; store: Store; tz: string; open: () => void }) {
  const x = h.item!, what = `${senderOf(h)}, ${h.conv.name}, ${when(h.row.t, tz)}`;
  return (
    <button title={what} onClick={open} aria-label={`${x.kind === "video" ? "Video" : "Ảnh"} của ${what}`}>
      {x.kind === "video" ? <Film store={store} path={root + x.path} duration={x.duration} /> : <Thumb store={store} path={root + x.path} />}
      <Liked h={h} />
    </button>
  );
}

export function Photos({ hits, liked, archive, store, view, open }: { hits: Hit[]; view: string; /** Đang xếp theo lượt thích */ liked: boolean; archive: Archive; store: Store; open: (at: number) => void }) {
  const albums = useMemo(() => {
    const out: Album<Hit>[] = [];
    for (const h of hits) { const title = liked ? "Nhiều lượt thích nhất" : h.rank ? "Khớp với chữ xung quanh ảnh" : `Tháng ${Number(h.day.slice(5, 7))}/${h.day.slice(0, 4)}`, a = out.at(-1); if (a?.title === title) a.list.push(h); else out.push({ title, list: [h] }); }
    return out;
  }, [hits, liked]);
  const last = useRef(open), { root, timezone: tz } = archive;
  last.current = open;
  const draw = useCallback((h: Hit, at: number) => <Tile h={h} root={root} store={store} tz={tz} open={() => last.current(at)} />, [root, store, tz]);
  const cell = useCallback((h: Hit, at: number) => <Cell key={h.item!.path} x={h} at={at} draw={draw} />, [draw]);
  return <Grid albums={albums} view={view} cell={cell} />;
}

const Row = ({ badge, children, note, acts, on }: { badge: ReactNode; children: ReactNode; note: ReactNode; acts: ReactNode; on: boolean }) => (
  <li className="file" aria-current={on || undefined}>{typeof badge === "string" ? <span className="ext" aria-hidden="true">{badge}</span> : badge}<div>{children}<small>{note}</small></div><div className="row">{acts}</div></li>
);
const From = ({ h, tz }: { h: Hit; tz: string }) => <><b className="veil">{senderOf(h)}</b>{h.conv.type !== "user" && <> trong <b className="veil">{h.conv.name}</b></>}, {when(h.row.t, tz)}</>;

export function FileRow({ h, archive, store, words, on, go }: { h: Hit; archive: Archive; store: Store; words: string[]; on: boolean; go: () => void }) {
  const x = h.item!, path = x.path && archive.root + x.path, name = x.name ?? (x.kind === "voice" ? "Tin nhắn thoại" : "Tệp");
  return (
    <Row on={on} badge={<FileFace x={x} root={archive.root} store={store} />} note={<>{x.status === "saved" ? sizeOf(x.size) : MISSING[x.status]} · <From h={h} tz={archive.timezone} /></>}
      acts={<>{path && viewable(path) && <button onClick={() => void openFile(store, path)}>Mở</button>}{path && <button onClick={() => void download(store, path, x.name)}>Tải về</button>}<button onClick={go}>Xem tin</button></>}>
      <span className="titled"><Kind x={x} /><span className="veil"><Marked text={name} words={words} /></span></span>
    </Row>
  );
}

/** Ảnh và video dạng danh sách: chỉ ghi loại tệp, không đọc file ảnh nào cho tới khi bấm xem. */
export function PhotoRow({ h, archive, store, words, on, go, open }: { h: Hit; archive: Archive; store: Store; words: string[]; on: boolean; go: () => void; open: () => void }) {
  const x = h.item!, path = archive.root + x.path, name = x.kind === "video" ? `Video${x.duration ? ` ${seconds(x.duration)}` : ""}` : "Ảnh", said = snippet(h.row.s, words);
  return (
    <Row on={on} badge={facetOf(h) || name} note={<>{[sizeOf(x.size), x.width && x.height && `${x.width}×${x.height}`].filter(Boolean).join(" · ")}{(x.size !== undefined || x.width) && " · "}<From h={h} tz={archive.timezone} /> <Liked h={h} inline /></>}
      acts={<><button onClick={() => void download(store, path, x.name)}>Tải về</button><button onClick={go}>Xem tin</button></>}>
      <button className="title" aria-label={`Xem ${name}, ${senderOf(h)}, ${when(h.row.t, archive.timezone)}`} onClick={open}>{name}{said && <span className="veil"> <Marked text={said} words={words} /></span>}</button>
    </Row>
  );
}

export function LinkRow({ h, archive, store, words, on, go }: { h: Hit; archive: Archive; store: Store; words: string[]; on: boolean; go: () => void }) {
  const l = h.link!, [box, near] = useNear<HTMLSpanElement>("300px"), tube = useTube(l.url, near), title = l.title || tube?.title;
  let host = l.url;
  try { host = new URL(l.url).hostname.replace(/^www\./, ""); } catch { /* giữ nguyên */ }
  // Link gõ trong câu thì câu đó thường nói link là gì
  const said = l.title ? "" : snippet(h.row.s.replace(/https?:\/\/[^\s<>"]+/g, " ").replace(/\s+/g, " ").trim(), words);
  return (
    <Row on={on} badge={<LinkFace link={l} tube={tube} root={archive.root} store={store} near={near} box={box} />} note={<>{host} · <From h={h} tz={archive.timezone} /></>} acts={<button onClick={go}>Xem tin</button>}>
      <a className="veil" href={l.url} title={l.url} target="_blank" rel="noreferrer noopener"><Marked text={title || readable(l.url)} words={words} /></a>
      {said && <small className="veil"><Marked text={said} words={words} /></small>}
    </Row>
  );
}
