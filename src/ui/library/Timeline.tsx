import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { addDays, dayOf } from "../../core/day.ts";
import { messageOf } from "../../core/errors.ts";
import { whyGone } from "../../core/gone.ts";
import { readable, youtubeId } from "../../core/links.ts";
import { emojiOf, summary } from "../../core/reactions.ts";
import type { DayFile, LinkCard, Media, Message, Reaction } from "../../core/types.ts";
import type { Mark } from "../../engine/types.ts";
import { countIn, dayPath, dayState, stampOf, type Archive } from "../../library/library.ts";
import { isBefore, type Shelf } from "../../library/shelf.ts";
import { readJson, type Store } from "../../storage/store.ts";
import { number } from "../hooks.ts";
import { Calendar } from "./Calendar.tsx";
import { Face, StickerPicture } from "./Face.tsx";
import { download, Linked, longDay, MISSING, Picture, sizeOf, useFile, useNear, vn, when } from "./parts.tsx";
import { FileFace, Film, Kind, seconds, Thumb, Tubes, useTube } from "./Thumb.tsx";
import type { Photo } from "./Viewer.tsx";

export interface Place { conv: string; day?: string; id?: string }
const LABEL: Partial<Record<Message["type"], string>> = { call: "Cuộc gọi", contact: "Danh thiếp", location: "Vị trí", poll: "Bình chọn", unknown: "Tin chưa nhận diện" };

/** Dùng trong Zalo: chỉ hiện tin trước `until`, và cuối dòng thời gian là lối về Zalo */
export interface Before { until: Mark | null; title: string; note: string; tools: React.ReactNode; tail: React.ReactNode }

/** Dòng thời gian của một cuộc trò chuyện. Mở ở một ngày, cuộn lên xuống thì đọc thêm ngày bên cạnh. */
export function Timeline({ archive, conv, place, words, back, view, before, bar, noCalendar }: { archive: Pick<Archive, "store" | "root" | "timezone">; conv: Shelf; place: Place; words: string[]; back?: () => void; view: (p: Photo) => void; before?: Before; /** Nút thêm ở đầu */ bar?: React.ReactNode; /** Lịch đã hiện ở cột bên cạnh */ noCalendar?: boolean }) {
  const days = useMemo(() => [...conv.days.keys()].filter((d) => countIn(conv, d)), [conv]);
  const start = (place.day && days.includes(place.day) ? place.day : days.at(-1)) ?? "";
  const [target, setTarget] = useState<{ day: string; id?: string; /** Tới cuối cuộc */ end?: number }>({ day: start, id: place.id, ...(!place.id && !place.day && { end: 0 }) });
  // Nhớ theo ngày chứ không theo thứ tự, vì trong lúc đang xem có thể có thêm ngày mới
  const [span, setSpan] = useState<[string, string]>(() => around(start));
  const [files, setFiles] = useState<Record<string, { at: string; file: DayFile | string }>>({});
  const [cal, setCal] = useState(false), [far, setFar] = useState(false), [news, setNews] = useState(false);
  const box = useRef<HTMLDivElement>(null), keep = useRef<{ el: Element; top: number; /** Vừa thêm ngày cũ ở trên */ up?: true } | null>(null), landed = useRef(""), pinned = useRef(true), stuck = useRef(!before);
  function around(day: string): [string, string] { return [days[Math.max(0, days.indexOf(day) - 1)] ?? day, day]; }
  const from = Math.max(0, days.findIndex((d) => d >= span[0])), until = days.findLastIndex((d) => d <= span[1]), to = until < 0 ? days.length - 1 : until;
  const shown = days.slice(from, to + 1), missing = shown.filter((d) => !(d in files));
  // Ngày đang xem vừa được ghi thêm thì đọc lại; trong lúc đọc vẫn hiện bản cũ
  const stamp = (d: string) => (conv.info.days[d] ? stampOf(conv.info.days[d]) : ""), stale = shown.filter((d) => files[d]?.at !== stamp(d));
  /** Nhớ dòng đang nhìn, để thêm bớt gì ở trên nó cũng không trôi */
  const hold = () => {
    const b = box.current, top = b?.getBoundingClientRect().top ?? 0, el = b && [...b.querySelectorAll("article, .system, section > h3 + *")].find((x) => x.getBoundingClientRect().bottom > top);
    if (el) keep.current = { el, top: el.getBoundingClientRect().top };
  };

  useEffect(() => {
    let alive = true;
    void Promise.all(stale.map(async (d) => [d, stamp(d), await readJson<DayFile>(archive.store, dayPath(archive, conv, d)).then((f) => (f ? (before ? { ...f, messages: f.messages.filter((m) => isBefore(m, before.until)) } : f) : "Không thấy file của ngày này trong kho."), messageOf)] as const))
      .then((list) => {
        if (!alive || !list.length) return;
        if (!keep.current) hold();
        // Đang hiện được mà đọc lại bị lỗi thì cứ giữ bản cũ
        setFiles((old) => ({ ...old, ...Object.fromEntries(list.map(([d, at, file]) => [d, { at, file: typeof file === "string" && old[d] ? old[d].file : file }])) }));
      });
    return () => { alive = false; };
  }, [archive.store, conv.dir, stale.map((d) => d + stamp(d)).join()]);

  // Người dùng chưa cuộn thì bám đúng tin cần xem; cuộn rồi mà thêm ngày ở trên thì giữ nguyên chỗ đang đọc
  const ready = missing.length === 0;
  useLayoutEffect(() => {
    if (!ready || !box.current) return;
    const goal = `${target.day}#${target.id ?? ""}#${target.end ?? ""}`;
    if (landed.current !== goal || pinned.current) {
      landed.current = goal;
      pinned.current = true;
      const el = target.id ? document.getElementById(`m${target.id}`) : box.current.querySelector(`[data-day="${target.day}"]`);
      if (target.end !== undefined) box.current.scrollTop = box.current.scrollHeight;
      else el?.scrollIntoView({ block: target.id ? "center" : "start" });
    } else if (stuck.current && to === days.length - 1 && !keep.current?.up) box.current.scrollTop = box.current.scrollHeight; // đang ở cuối thì đi theo tin mới
    else if (keep.current?.el.isConnected) box.current.scrollTop += keep.current.el.getBoundingClientRect().top - keep.current.top;
    keep.current = null;
  }, [ready, span, target, files]);

  // Có tin mới mà đang đọc ở trên thì báo ở nút, không kéo người dùng xuống
  const size = `${days.at(-1)}/${conv.days.get(days.at(-1) ?? "")?.length}`, sized = useRef(size);
  useEffect(() => { if (sized.current !== size && !stuck.current && !before) setNews(true); sized.current = size; }, [size]);

  const more = useCallback((dir: -1 | 1) => {
    if (!ready) return;
    const el = box.current?.querySelector(`[data-day="${days[from]!}"]`);
    if (dir < 0 && el) keep.current = { el, top: el.getBoundingClientRect().top, up: true };
    setSpan(([a, b]) => (dir < 0 ? [days[Math.max(0, from - 1)]!, b] : [a, days[Math.min(days.length - 1, to + 1)]!]));
  }, [ready, from, to, days]);
  const free = () => { pinned.current = false; };
  const last = days.at(-1)!, jump = (day: string) => { setCal(false); setSpan(around(day)); setTarget({ day, ...(day === last && !place.day && { end: 0 }) }); };
  const toEnd = () => { setNews(false); setSpan(around(last)); setTarget((t) => ({ day: last, end: (t.end ?? 0) + 1 })); };
  const look = (e: React.UIEvent<HTMLElement>) => {
    const b = e.currentTarget, below = b.scrollHeight - b.scrollTop - b.clientHeight, end = to === days.length - 1;
    setFar(!end || below > 900);
    stuck.current = !before && end && below < 60;
    if (stuck.current) setNews(false);
  };

  const title = before ? { title: before.title, note: before.note } : { title: conv.name, note: `${number(conv.info.totals.messages)} tin, ${number(conv.days.size)} ngày` };
  const edge = before?.until ? dayOf(before.until.ts, archive.timezone) : null;
  if (!days.length) return <div className="reader"><Head {...title} back={back} /><p className="hint">Cuộc này chưa có tin nào trong kho.</p></div>;
  return (
    <div className="reader">
      <Head {...title} back={back}>{bar}{!noCalendar && <button aria-expanded={cal} onClick={() => setCal(!cal)}>Lịch</button>}{before?.tools}</Head>
      {cal && !noCalendar && <Calendar conv={conv} at={target.day} pick={jump} />}
      <div className="flow" ref={box} tabIndex={0} onScroll={look} onWheel={free} onTouchMove={free} onKeyDown={free} onPointerDown={free} aria-label={`Tin nhắn của ${conv.name}`}>
        {from > 0 ? <Edge key={`a${days[from]}`} on={ready} act={() => more(-1)} /> : <p className="hint end">Đây là tin cũ nhất đã lưu.</p>}
        {shown.map((d, i) => {
          const f = files[d]?.file, prev = i ? shown[i - 1]! : null;
          return (
            <section key={d} data-day={d}>
              {prev && gap(conv, prev, d) && <p className="gap">{gap(conv, prev, d)}</p>}
              <h3>{longDay(d)}</h3>
              {!f ? <p className="hint">Đang đọc…</p> : typeof f === "string" ? <p className="bad">{f}</p>
                : f.messages.map((m, n) => <Bubble key={m.id} m={m} file={f} prev={f.messages[n - 1]} root={archive.root} store={archive.store} tz={archive.timezone} words={words} on={m.id === target.id} view={(x) => view({ conv, day: d, id: m.id, item: x, sender: nameOf(f, m.from), ts: m.ts, text: m.text || m.context?.text || "" })} />)}
            </section>
          );
        })}
        {to < days.length - 1 ? <Edge key={`b${days[to]}`} on={ready} act={() => more(1)} />
          : before && ready && <>{edge && gap(conv, days.at(-1)!, edge) && <p className="gap">{gap(conv, days.at(-1)!, edge)}</p>}{before.tail}</>}
      </div>
      {(far || news) && !before && <button className={`latest ${news ? "news" : ""}`} onClick={toEnd}>{news ? "Có tin mới ↓" : "Tin mới nhất ↓"}</button>}
    </div>
  );
}

function Head({ title, note, back, children }: { title: string; note: string; back?: () => void; children?: React.ReactNode }) {
  return <header className="line">{back && <button className="icon" aria-label="Quay lại" onClick={back}>‹</button>}<span className="who"><strong>{title}</strong><small>{note}</small></span>{children}</header>;
}

/** Mép trên hoặc dưới: cuộn tới gần thì đọc thêm một ngày. */
function Edge({ on, act }: { on: boolean; act: () => void }) {
  const [ref, near] = useNear<HTMLDivElement>("300px");
  useEffect(() => { if (on && near) act(); }, [on, near]);
  return <div ref={ref} className="edge">Đang đọc thêm…</div>;
}

function gap(conv: Shelf, a: string, b: string) {
  const from = addDays(a, 1), to = addDays(b, -1);
  if (from > to) return null;
  const bad: string[] = [];
  for (let d = from, n = 0; d <= to && n < 800; d = addDays(d, 1), n++) if (dayState(conv, d) === "missing") bad.push(d);
  return bad.length ? `${bad[0] === bad.at(-1) ? `Ngày ${vn(bad[0]!)}` : `Từ ${vn(bad[0]!)} đến ${vn(bad.at(-1)!)}`} chưa backup đủ, có thể thiếu tin.` : null;
}

const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const nameOf = (f: DayFile, uid: string) => f.participants[uid]?.name || uid;

function Bubble({ m, file, prev, root, store, tz, words, on, view }: { m: Message; file: DayFile; prev: Message | undefined; root: string; store: Store; tz: string; words: string[]; on: boolean; view: (x: Media) => void }) {
  if (m.type === "system") return <p id={`m${m.id}`} className={`system ${on ? "on" : ""}`}>{m.text || "Thông báo"}</p>;
  const mine = !!file.participants[m.from]?.self, together = prev?.from === m.from && prev.type !== "system" && m.ts - prev.ts < 300_000;
  const label = LABEL[m.type], tube = useContext(Tubes) && !m.link && m.text.includes("://") ? m.text.match(/https?:\/\/[^\s<>"]+/g)?.find(youtubeId) : undefined;
  const parts = [
    m.quote && <blockquote key="q"><b>{file.participants[m.quote.from]?.name ?? m.quote.fromName}</b> {m.quote.text}</blockquote>,
    m.sticker && <StickerPicture key="s" sticker={m.sticker} title={when(m.ts, tz)} />,
    (m.text || label) && <p key="t" title={when(m.ts, tz)}>{label && <em>{label} </em>}<Linked text={m.text} words={words} /></p>,
    m.link ? <Card key="l" link={m.link} root={root} store={store}>{!m.text.includes(m.link.url) && <> <Linked text={m.link.url} words={words} /></>}</Card> : tube && <Card key="l" link={{ url: tube }} root={root} store={store} />,
    ...(m.media ?? []).map((x, i) => <Attached key={i} x={x} root={root} store={store} view={() => view(x)} />),
  ].filter(Boolean);
  if (m.recalled && !parts.length) parts.push(<p key="g" title={when(m.ts, tz)}><em>Tin mất trước khi kịp backup</em></p>);
  // Lượt thích nằm đè lên góc của phần cuối cùng, như Zalo
  const last = m.reactions?.length ? <div className="hold">{parts.pop()}<Likes list={m.reactions} file={file} /></div> : null;
  return (
    <article id={`m${m.id}`} className={`bubble ${mine ? "mine" : ""} ${on ? "on" : ""} ${together ? "together" : ""}`}>
      {!mine && !together && <Face name={nameOf(file, m.from)} id={m.from} />}
      {!together && <small className="by">{mine ? "" : <b>{nameOf(file, m.from)}</b>} {when(m.ts, tz, false)}</small>}
      {parts}
      {last}
      {m.recalled && <small className="warn">{upper(whyGone(m, file))} trên Zalo</small>}
    </article>
  );
}

/** Lượt thích ở góc dưới của tin. Bấm vào để xem ai đã thả. */
function Likes({ list, file }: { list: Reaction[]; file: DayFile }) {
  const [open, set] = useState(false), box = useRef<HTMLDivElement>(null), s = summary(list);
  const who = (uid: string, n: number) => (file.participants[uid]?.self ? "Tôi" : file.participants[uid]?.name || `Không rõ tên (${uid})`) + (n > 1 ? ` ×${n}` : "");
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector("ul")?.scrollIntoView({ block: "nearest" });
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) set(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); set(false); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  return (
    <div className="likes" ref={box}>
      <button aria-expanded={open} aria-label={`${number(s.people)} người đã bày tỏ cảm xúc`} onClick={() => set(!open)}>{s.icons} {number(s.total)}</button>
      {open && <ul>{list.map((r) => <li key={r.icon}><span aria-hidden="true">{emojiOf(r.icon)}</span> <span className="veil">{Object.entries(r.by).map(([uid, n]) => who(uid, n)).join(", ")}</span></li>)}</ul>}
    </div>
  );
}

/** Thẻ xem trước của một link, như trong Zalo: ảnh ở trên, rồi tới tên và mô tả. children: địa chỉ, khi tin nhắn chưa ghi */
function Card({ link, root, store, children }: { link: LinkCard; root: string; store: Store; children?: React.ReactNode }) {
  const [box, near] = useNear<HTMLDivElement>(), tube = useTube(link.url, near), title = link.title || tube?.title;
  // Chưa hỏi xong thì giữ sẵn chỗ; YouTube nói không có ảnh, vì video đã bị xoá, thì bỏ chỗ đó đi
  const asks = useContext(Tubes) && !!youtubeId(link.url) && (!tube || !!tube.url);
  return (
    <div ref={box} className="preview">
      {(link.image || asks) && <a className="shot" href={link.url} target="_blank" rel="noreferrer noopener" aria-label={`Mở ${title || readable(link.url)}`}>
        {link.image && near ? <Thumb store={store} path={root + link.image} kind="picture" /> : tube?.url && <span className="picture fit"><img src={tube.url} alt="" /></span>}
      </a>}
      {(title || link.description || children) && <p className="card">{title && <b>{title}</b>} {link.description}{children}</p>}
    </div>
  );
}

/** Video trong khung chat, chưa phát */
function Clip({ store, path, duration, play }: { store: Store; path: string; duration?: number; play: () => void }) {
  const [box, near] = useNear<HTMLButtonElement>();
  return <button ref={box} className="photo clip" aria-label={`Phát video${duration ? ` dài ${seconds(duration)}` : ""}`} onClick={play}><Film store={store} path={path} duration={duration} near={near} /></button>;
}

export function Attached({ x, root, store, view }: { x: Media; root: string; store: Store; view: () => void }) {
  const [open, setOpen] = useState(false), path = x.path ? root + x.path : undefined;
  const { url, lost } = useFile(store, path, open);
  const what = { image: "Ảnh", video: "Video", voice: "Tin nhắn thoại", file: "Tệp" }[x.kind];
  if (x.status !== "saved" || !path) return <p className="hint">{what}{x.name && ` ${x.name}`}: {MISSING[x.status].replace(/^[^Z]/, (c) => c.toLowerCase())}</p>;
  if (x.kind === "image") return <button className="photo" onClick={view} aria-label="Xem ảnh lớn"><Picture store={store} path={path} alt="Ảnh trong tin nhắn" width={x.width} height={x.height} /></button>;
  if (x.kind === "file") return <button className="doc with" onClick={() => void download(store, path, x.name)}><FileFace x={x} root={root} store={store} /><span><span className="titled"><Kind x={x} /><b>{x.name ?? "Tệp"}</b></span><small>{[sizeOf(x.size), "Bấm để tải về"].filter(Boolean).join(" · ")}</small></span></button>;
  if (x.kind === "video" && !open) return <Clip store={store} path={path} duration={x.duration} play={() => setOpen(true)} />;
  if (!open) return <button className="doc" onClick={() => setOpen(true)}><b>{what}</b><small>{x.duration ? `${Math.round(x.duration / (x.duration > 1000 ? 1000 : 1))} giây ` : ""}Bấm để phát</small></button>;
  return url ? x.kind === "video" ? <video src={url} controls autoPlay /> : <audio src={url} controls autoPlay /> : <p className="hint">{lost ?? "Đang mở…"}</p>;
}
