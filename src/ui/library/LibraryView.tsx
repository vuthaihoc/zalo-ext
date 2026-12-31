import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dayOf } from "../../core/day.ts";
import { youtubeId } from "../../core/links.ts";
import { fold } from "../../core/naming.ts";
import { byLikes, combine, facetOf, facets, ordered, ORDERS, peopleIn, shelve, sorted, startUp, type Filters, type Order, type Sort } from "../../library/browse.ts";
import { hungry, search, senderOf, type Conv, type Hit, type Want } from "../../library/library.ts";
import { parseQuery } from "../../library/query.ts";
import type { Store } from "../../storage/store.ts";
import { number, useStored } from "../hooks.ts";
import { About, Welcome } from "./About.tsx";
import { FilterBar, walk } from "./Filters.tsx";
import { Faces } from "./Face.tsx";
import { LiveBar, useLive } from "./Live.tsx";
import { OldWords } from "./OldWords.tsx";
import { Paged, useHold } from "./parts.tsx";
import { Conversations, FileRow, LinkRow, Messages, PhotoRow, Photos } from "./Results.tsx";
import { Tubes } from "./Thumb.tsx";
import { Timeline, type Place } from "./Timeline.tsx";
import { useLibrary, type Need } from "./useLibrary.ts";
import { Viewer, type Photo } from "./Viewer.tsx";

const MODES: Record<Want, string> = { messages: "Tin nhắn", images: "Ảnh và video", files: "Tệp", links: "Link" };
const HINT: Record<Want, string> = { messages: "Tìm tin nhắn, tên nhóm, tên người. Không cần gõ dấu", images: "Tìm ảnh theo chữ đi kèm, người gửi", files: "Tìm theo tên tệp, người gửi", links: "Tìm theo tiêu đề, địa chỉ, người gửi" };
const UNIT: Record<Want, string> = { messages: "tin", images: "ảnh và video", files: "tệp", links: "link" };
const KINDS = { all: "Tất cả", group: "Nhóm", user: "Cá nhân" };
const TABS = { all: "Tất cả", main: "Ưu tiên", other: "Khác" };
/** Chữ trên nút đảo chiều: tăng dần, giảm dần */
const WAY: Record<Order["by"], [string, string]> = { date: ["Cũ trước", "Mới trước"], size: ["Nhẹ trước", "Nặng trước"], sender: ["A đến Z", "Z đến A"], type: ["A đến Z", "Z đến A"], likes: ["Ít trước", "Nhiều trước"] };
const Glyph = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

/** Những gì đang chọn. Nhớ theo tab, để sang mục khác rồi quay lại vẫn ở chỗ cũ. */
interface Look { mode: Want; text: string; f: Filters; facet: string; kind: keyof typeof KINDS; /** Mục Ưu tiên, Khác trong Zalo */ tab: keyof typeof TABS; /** Mã nhãn Phân loại */ label: string; sort: Sort; /** Cách xếp ảnh khi xem dạng danh sách */ order: Order }
const START: Look = { mode: "messages", text: "", f: {}, facet: "", kind: "all", tab: "all", label: "", sort: "recent", order: { by: "date", up: false } };
const kept = (): Look => { try { return { ...START, ...JSON.parse(sessionStorage.getItem("library") ?? "{}") }; } catch { return START; } };

/** 0: một cột. 1: danh sách và đoạn chat. 2: đủ chỗ cho cả cột thông tin. */
function useRoom() {
  const [el, ref] = useState<HTMLElement | null>(null), [room, set] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const see = () => set(el.clientWidth >= 1020 ? 2 : el.clientWidth >= 700 ? 1 : 0), o = new ResizeObserver(see);
    see();
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [ref, room] as const;
}

/** Thư viện: tìm và duyệt những gì đã lưu. Dùng chung cho side panel và trang riêng. go: nơi đang xem nằm trong địa chỉ trang, để nút Quay lại của Chrome dùng được. */
export function LibraryView({ store, first, go, expand }: { store: Store; first?: Place | null; go?: (p: Place | null) => void; expand?: (p: Place | null) => void }) {
  const live = useLive(), [ref, room] = useRoom();
  const [look, setLook] = useState(kept), { mode, text, f, facet, kind, tab, label, sort, order } = look;
  const [place, setPlace] = useState<Place | null>(first ?? null);
  const [photo, setPhoto] = useState<{ p: Photo; list?: Hit[]; at?: number } | null>(null);
  const [info, setInfo] = useState<boolean | null>(null);
  /** Khi xem ảnh, tệp, link của cả kho: đã bấm xem ngược tới năm nào */
  const [back, setBack] = useState("");
  const plain = useStored<boolean>("local", "photoList"), rows = mode === "images" && !!plain;
  const tubes = useStored<boolean>("local", "youtube");
  const blur = useStored<boolean>("local", "blur"), box = useRef<HTMLInputElement>(null);
  const change = useCallback((x: Partial<Look>) => setLook((l) => ({ ...l, ...x })), []);
  useEffect(() => { try { sessionStorage.setItem("library", JSON.stringify(look)); } catch { /* hết chỗ thì thôi, không nhớ */ } }, [look]);
  useEffect(() => { if (go || first) setPlace(first ?? null); }, [first]);
  const move = (p: Place | null) => { setPlace(p); go?.(p); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || (e.target as Element).closest?.("input, textarea, select")) return;
      e.preventDefault();
      box.current?.focus();
      box.current?.select();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  const slow = useDeferredValue(text), typed = useMemo(() => parseQuery(slow), [slow]), q = useMemo(() => combine(typed, f), [typed, f]);
  const asking = !!slow.trim() || f.who !== undefined || !!f.since || !!f.until || !!f.liked;
  // Kho nhiều năm thì chỉ mở sẵn vài năm gần đây. Đang tìm thì mở dần tới năm cũ nhất; xem riêng một cuộc thì mở hết cuộc đó
  const needs: Need[] = [
    ...(asking ? [{ since: q.since, until: q.until, only: f.conv }] : mode === "messages" ? [] : f.conv ? [{ only: f.conv }] : back ? [{ since: back }] : []),
    ...(place && (info ?? room === 2) ? [{ only: place.conv }] : []),
  ];
  const lib = useLibrary(store, needs), { archive } = lib;

  // Bộ lọc nhớ từ trước có thể trỏ tới cuộc không có trong kho này (vừa đổi nơi lưu)
  useEffect(() => { if (archive && f.conv && !archive.byKey.has(f.conv)) change({ f: {} }); }, [archive, f.conv]);
  // Đi tới kết quả bên cạnh thì dòng đó trong danh sách cũng phải nhìn thấy được
  useEffect(() => { document.querySelector(".results [aria-current=true]")?.scrollIntoView({ block: "nearest" }); }, [place]);

  const found = useMemo(() => (archive && (mode !== "messages" || asking) ? search(archive, mode, q, f.conv) : []), [archive, mode, q, f.conv, asking]);
  const groups = useMemo(() => (mode === "files" || mode === "links" ? facets(found) : []), [found, mode]);
  const chosen = groups.some(([g]) => g === facet) ? facet : "";
  const hits = useMemo(() => { const l = chosen ? found.filter((h) => facetOf(h) === chosen) : found; return rows ? ordered(l, order) : f.liked ? byLikes(l) : l; }, [found, chosen, f.liked, rows, order]);
  const films = useMemo(() => mode === "links" && found.some((h) => !!h.link && !!youtubeId(h.link.url)), [mode, found]);
  const convs = useMemo(() => archive?.convs.filter((c) => c.info.totals.messages) ?? [], [archive]);
  const people = useMemo(() => peopleIn(f.conv ? convs.filter((c) => c.key === f.conv) : convs), [convs, f.conv]);
  const shelves = useMemo(() => shelve(archive?.folders ?? null, convs), [archive, convs]);
  const liked = useMemo(() => convs.some((c) => [...(c.asleep?.values() ?? [])].some((x) => x?.liked) || [...c.days.values()].some((d) => d.some((r) => r.r))), [convs]);
  /** Năm mới nhất chưa mở, và năm cũ nhất đã mở cho mọi cuộc */
  const older = useMemo(() => archive && hungry(archive, (c) => !f.conv || c.key === f.conv), [archive, f.conv]);
  const tagged = shelves.labels.find((l) => l.id === label), split = shelves.other.size > 0;
  const listed = useMemo(() => sorted(convs.filter((c) => (f.conv ? c.key === f.conv : (kind === "all" || c.type === kind) && (!split || tab === "all" || shelves.other.has(c.key) === (tab === "other")) && (!tagged || tagged.keys.has(c.key)))), sort, shelves.pinned), [convs, f.conv, kind, tab, tagged, split, sort, shelves]);
  const named = asking && mode === "messages" && typed.words.length ? convs.filter((c) => (!f.conv || c.key === f.conv) && typed.words.every((w) => fold(c.name).includes(w))).slice(0, 5) : [];
  // Số đếm ở các thẻ còn lại tính sau, để gõ chữ không bị khựng
  const [counts, setCounts] = useState<Partial<Record<Want, number>>>({});
  useEffect(() => {
    if (!archive) return;
    const t = setTimeout(() => setCounts(Object.fromEntries((Object.keys(MODES) as Want[]).filter((m) => m !== "messages" || asking).map((m) => [m, search(archive, m, q, f.conv).length]))), 250);
    return () => clearTimeout(t);
  }, [archive, q, f.conv, asking]);

  // Tin mới tới thì danh sách dài thêm ở trên, nhưng chỗ đang xem phải đứng yên
  const sight = JSON.stringify([mode, slow, f, chosen, kind, tab, label, sort, rows, order]), list = useRef<HTMLDivElement>(null);
  const mark = useHold(list, ".conv, .name, .file, .photos button", archive, sight, !!archive && (room > 0 || !place || !archive.byKey.has(place.conv)));

  const faces = useMemo(() => archive && { store, root: archive.root, avatars: archive.avatars, stickers: archive.stickers }, [archive, store]);
  if (lib.problem) return <div className="gate"><p className="bad" role="alert">{lib.problem}</p><button onClick={lib.reload}>Thử lại</button></div>;
  if (!archive) return <div className="gate">{lib.loading ? <><p>Đang đọc kho lần đầu, {number(lib.loading.done)}/{number(lib.loading.total)} cuộc trò chuyện…</p><progress max={lib.loading.total} value={lib.loading.done} /></> : <p>{lib.accounts.length ? "Đang đọc kho…" : "Kho chưa có gì. Hãy chạy Backup hôm nay trước."}</p>}</div>;

  const tz = archive.timezone, today = dayOf(Date.now(), tz), conv = place && archive.byKey.get(place.conv);
  const photoOf = (h: Hit): Photo => ({ conv: h.conv, day: h.day, id: h.row.id, item: h.item!, sender: senderOf(h), ts: h.row.t, text: h.row.s });
  const zoom = (list: Hit[], at: number) => { if (list[at]?.item) setPhoto({ p: photoOf(list[at]), list, at }); };
  const to = (h: Hit) => move({ conv: h.conv.key, day: h.day, id: h.row.id });
  const all = (want: Want, key?: string) => { move(null); change({ mode: want, text: "", facet: "", f: key ? { conv: key } : {} }); };
  const inside = (c: Conv) => { change({ mode: "messages", text: "", facet: "", f: { conv: c.key } }); if (!room) move(null); setTimeout(() => box.current?.focus()); };
  const wide = room > 0 && (mode === "messages" || !!conv), aside = !!conv && (info ?? room === 2);
  // Đang đứng ở kết quả thứ mấy, để đi tới kết quả bên cạnh mà không phải quay lại danh sách
  const at = conv && place.id && (mode !== "messages" || asking) ? hits.findIndex((h) => h.row.id === place.id && h.conv.key === place.conv) : -1;
  const beside = (n: number) => { let i = at + n; while (hits[i] && hits[i]!.row.id === place!.id) i += n; if (hits[i]) to(hits[i]!); };
  const bar = conv && (
    <>
      {at >= 0 && hits.length > 1 && <span className="steps"><button className="icon" aria-label="Kết quả trước" title="Kết quả trước" disabled={at === 0} onClick={() => beside(-1)}><Glyph d="M6 14.5l6-6 6 6" /></button><small>{number(at + 1)}/{number(hits.length)}</small><button className="icon" aria-label="Kết quả sau" title="Kết quả sau" disabled={at === hits.length - 1} onClick={() => beside(1)}><Glyph d="M6 9.5l6 6 6-6" /></button></span>}
      <button className="icon" aria-label="Tìm trong cuộc này" title="Tìm trong cuộc này" onClick={() => inside(conv)}><Glyph d="M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l4.5 4.5" /></button>
      <button className="icon" aria-label="Lịch, ảnh và tệp của cuộc này" title="Lịch, ảnh và tệp của cuộc này" aria-expanded={aside} onClick={() => setInfo(!aside)}><Glyph d="M4 5h16v14H4zM14.5 5v14M17 9h.5M17 12h.5" /></button>
    </>
  );
  const none = lib.waking ? "" : asking || f.conv ? "Không tìm thấy gì. Thử bớt chữ, hoặc bỏ bộ lọc." : `Kho chưa có ${UNIT[mode]} nào.`;

  return (
    <Faces.Provider value={faces}><Tubes.Provider value={!!tubes}><div ref={ref} className={`library room${room} ${wide ? "split" : ""} ${blur ? "blur" : ""}`} onKeyDown={(e) => { if (!(e.target as Element).closest(".flow, .about, .welcome, .menu, dialog, select")) walk(e, ".results .conv, .results .name"); }}>
      {/* Giữ nguyên kết quả và chỗ cuộn khi mở một tin rồi quay lại */}
      <div className="tools" hidden={!!conv && !room}>
        <div className="line first">
          <input ref={box} type="search" placeholder={HINT[mode]} aria-label="Tìm trong kho" value={text} onChange={(e) => change({ text: e.target.value })} />
          {room > 0 && <LiveBar state={live} account={archive.account} />}
          {lib.accounts.length > 1 && <select aria-label="Tài khoản" value={archive.account} onChange={(e) => { move(null); setLook(START); lib.choose(e.target.value); }}>{lib.accounts.map((a) => <option key={a} value={a}>Tài khoản …{a.slice(-4)}</option>)}</select>}
          <button className="icon" aria-pressed={!!blur} aria-label="Làm mờ nội dung" title="Che chữ và ảnh khi chia sẻ màn hình; rê chuột vào để xem" onClick={() => void chrome.storage.local.set({ blur: !blur })}><Glyph d={blur ? "M4 4l16 16M9.9 5.8A9.6 9.6 0 0 1 12 5.5c5 0 8.5 6.5 8.5 6.5a16 16 0 0 1-2.6 3.3M6.4 7.6A16 16 0 0 0 3.5 12S7 18.5 12 18.5a9 9 0 0 0 4-1" : "M3.5 12S7 5.5 12 5.5 20.5 12 20.5 12 17 18.5 12 18.5 3.5 12 3.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"} /></button>
          {expand && <button className="icon" aria-label="Mở ở tab riêng" title="Mở ở tab riêng, rộng hơn" onClick={() => expand(place)}><Glyph d="M13.5 4.5h6v6M10.5 19.5h-6v-6M19.5 4.5l-7 7M4.5 19.5l7-7" /></button>}
        </div>
        {!room && <LiveBar state={live} account={archive.account} />}
        <div className="tabs" role="group" aria-label="Xem">{(Object.keys(MODES) as Want[]).map((m) => <button key={m} aria-pressed={m === mode} onClick={() => { change({ mode: m, facet: "" }); if (m !== mode) move(null); }}>{MODES[m]}{counts[m] !== undefined && (m !== "messages" || asking) && <small>{number(counts[m]!)}</small>}</button>)}</div>
        <FilterBar f={f} set={(x) => change({ f: x, ...(!!x.liked !== !!f.liked && { order: { by: x.liked ? "likes" : "date", up: false } }) })} convs={convs} people={people} today={today} liked={liked}>
          <details className="tips"><summary>Lọc bằng cách gõ</summary><p>Gõ thêm vào ô tìm: <code>người:"Trần B"</code> <code>nhóm:"gia đình"</code> <code>có:ảnh</code> (video, tệp, link, thoại, thích) <code>từ:01/12/2026</code> <code>trước:12/2026</code> <code>ngày:22/12/2026</code>. Đặt cụm từ trong ngoặc kép để tìm đúng cụm.</p></details>
        </FilterBar>
      </div>
      <div className="panes">
        <div className="results" ref={list} onScroll={mark} hidden={!!conv && !room}>
          {archive.away && <OldWords newest={archive.away.newest} today={today} />}
          {archive.broken.length > 0 && <p className="hint">{number(archive.broken.length)} file trong kho không đọc được, ví dụ {archive.broken[0]}.</p>}
          {mode === "messages" && !asking && (
            <>
              {f.conv ? <p className="hint">Gõ chữ cần tìm trong cuộc này, hoặc bấm vào để đọc.</p> : (
                <><div className="line order">
                  {split ? <span className="filters" role="group" aria-label="Mục trong Zalo">{(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => <button key={k} aria-pressed={k === tab} onClick={() => change({ tab: k })}>{TABS[k]}</button>)}</span>
                    : <span className="filters" role="group" aria-label="Loại cuộc trò chuyện">{(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => <button key={k} aria-pressed={k === kind} onClick={() => change({ kind: k })}>{KINDS[k]}</button>)}</span>}
                  <select aria-label="Sắp xếp" value={sort} onChange={(e) => change({ sort: e.target.value as Sort })}><option value="recent">Mới nhất</option><option value="most">Nhiều tin nhất</option><option value="name">Tên A đến Z</option></select>
                </div>
                {(split || shelves.labels.length > 0) && <div className="filters" role="group" aria-label="Loại và nhãn">
                  {split && (["group", "user"] as const).map((k) => <button key={k} aria-pressed={k === kind} onClick={() => change({ kind: k === kind ? "all" : k })}>{KINDS[k]}</button>)}
                  {shelves.labels.map((l) => <button key={l.id} aria-pressed={l === tagged} onClick={() => change({ label: l === tagged ? "" : l.id })}><i className="tag" style={l.color ? { background: l.color } : undefined} />{l.name}</button>)}
                </div>}</>
              )}
              {listed.length ? <Conversations list={listed} view={sight} shelves={shelves} at={conv?.key} tz={tz} today={today} open={(c) => move({ conv: c.key })} /> : <p className="hint">{convs.length ? "Không có cuộc nào khớp các mục đang chọn." : "Kho chưa có tin nhắn nào."}</p>}
            </>
          )}
          {named.length > 0 && <><h2>Cuộc trò chuyện</h2><Conversations list={named} view={sight} shelves={shelves} at={conv?.key} words={typed.words} tz={tz} today={today} open={(c) => move({ conv: c.key })} /></>}
          {(mode !== "messages" || asking) && (
            <>
              {groups.length > 0 && <div className="filters" role="group" aria-label={mode === "files" ? "Loại tệp" : "Trang web"}>{groups.map(([g, n]) => <button key={g} aria-pressed={g === chosen} onClick={() => change({ facet: g === chosen ? "" : g })}>{g} {number(n)}</button>)}</div>}
              {(films || (mode === "links" && tubes)) && <label className="asks"><input type="checkbox" role="switch" className="switch" checked={!!tubes} onChange={(e) => void chrome.storage.local.set({ youtube: e.target.checked })} /><span>Hiện ảnh và tên video YouTube<small>Mỗi video bạn cuộn tới, extension hỏi YouTube một lần. Google sẽ thấy máy này vừa hỏi video nào, không kèm tài khoản hay tin nhắn của bạn.</small></span></label>}
              <div className="line order"><p className="hint" role="status">{hits.length ? `${number(hits.length)} ${UNIT[mode]}${f.liked && mode !== "images" ? ", nhiều lượt thích nhất trước" : ""}${older && !asking && !f.conv ? ` từ năm ${Number(older) + 1}` : ""}` : none}{lib.waking && ` ${asking ? "Đang tìm trong" : "Đang mở"} tin năm ${lib.waking}…`}</p>
                {mode === "images" && plain !== undefined && <span className="views" role="group" aria-label="Cách xem">
                  <button className="icon" aria-pressed={!plain} aria-label="Dạng lưới" title="Dạng lưới, có ảnh thu nhỏ" onClick={() => void chrome.storage.local.set({ photoList: false })}><Glyph d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z" /></button>
                  <button className="icon" aria-pressed={!!plain} aria-label="Dạng danh sách" title="Dạng danh sách, không tải ảnh nên nhẹ hơn" onClick={() => void chrome.storage.local.set({ photoList: true })}><Glyph d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01" /></button>
                </span>}
              </div>
              {rows && hits.length > 1 && <div className="line sorting">
                <label>Xếp theo <select value={order.by} onChange={(e) => { const by = e.target.value as Order["by"]; change({ order: { by, up: startUp(by) } }); }}>{(Object.keys(ORDERS) as Order["by"][]).filter((k) => k !== "likes" || liked).map((k) => <option key={k} value={k}>{ORDERS[k]}</option>)}</select></label>
                <button onClick={() => change({ order: { ...order, up: !order.up } })} title="Đảo chiều">{WAY[order.by][order.up ? 0 : 1]}</button>
              </div>}
            </>
          )}
          {mode === "messages" && asking && <Messages hits={hits} view={sight} at={place} words={typed.words} tz={tz} go={to} />}
          {rows && <Paged list={hits} size={60} view={sight}>{(part) => <ul className="list">{part.map((h, i) => <PhotoRow key={h.item!.path} h={h} archive={archive} store={store} words={typed.words} on={h.row.id === place?.id && h.conv.key === place.conv} go={() => to(h)} open={() => zoom(hits, i)} />)}</ul>}</Paged>}
          {mode === "images" && plain !== undefined && !rows && <Photos hits={hits} view={sight} liked={!!f.liked} archive={archive} store={store} open={(n) => zoom(hits, n)} />}
          {(mode === "files" || mode === "links") && <Paged list={hits} size={60} view={sight}>{(part) => <ul className="list">{part.map((h, i) => { const p = { h, archive, words: typed.words, go: () => to(h), on: h.row.id === place?.id && h.conv.key === place.conv }; return h.link ? <LinkRow key={h.conv.key + h.row.id + i} {...p} store={store} /> : <FileRow key={h.conv.key + h.row.id + i} {...p} store={store} />; })}</ul>}</Paged>}
          {mode !== "messages" && !asking && !f.conv && older && <div className="row"><button disabled={!!lib.waking} onClick={() => setBack(older)}>Xem cả năm {older}</button></div>}
        </div>
        {conv ? <Timeline key={`${conv.key}/${place.day}/${place.id}`} archive={archive} conv={conv} place={place} words={place.id ? typed.words : []} back={wide && mode === "messages" ? undefined : () => move(null)} view={(p) => setPhoto({ p })} bar={bar} noCalendar />
          : wide && <Welcome archive={archive} store={store} open={zoom} all={(w) => all(w)} />}
        {aside && <About archive={archive} conv={conv!} waking={!!lib.waking && !!conv!.asleep?.size} store={store} at={place!.day ?? [...conv!.days.keys()].at(-1) ?? today} pick={(day) => { move({ conv: conv!.key, day }); if (!room) setInfo(false); }} open={zoom} go={(h) => { to(h); if (!room) setInfo(false); }} all={(w) => { if (!room) setInfo(null); all(w, conv!.key); }} close={() => setInfo(false)} />}
      </div>
      {photo && <Viewer photo={photo.p} root={archive.root} store={store} tz={tz} close={() => setPhoto(null)} count={photo.list && `${number(photo.at! + 1)}/${number(photo.list.length)}`} step={photo.list && ((n) => zoom(photo.list!, photo.at! + n))} show={photo.list && (() => { setPhoto(null); if (!room) setInfo(false); move({ conv: photo.p.conv.key, day: photo.p.day, id: photo.p.id }); })} />}
    </div></Tubes.Provider></Faces.Provider>
  );
}
