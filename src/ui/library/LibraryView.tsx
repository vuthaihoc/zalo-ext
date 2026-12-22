import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { fold } from "../../core/naming.ts";
import { search, senderOf, type Archive, type Hit, type Want } from "../../library/library.ts";
import { parseQuery, snippet } from "../../library/query.ts";
import type { Store } from "../../storage/store.ts";
import { number, useStored } from "../hooks.ts";
import { download, Linked, Marked, MISSING, Paged, Picture, sizeOf, vn, when } from "./parts.tsx";
import { Timeline, type Place } from "./Timeline.tsx";
import { useLibrary } from "./useLibrary.ts";
import { Viewer, type Photo } from "./Viewer.tsx";

const MODES: Record<Want, string> = { messages: "Tin nhắn", images: "Ảnh", files: "Tệp và link" };
const LABEL: Record<string, string> = { sticker: "[Nhãn dán]", call: "[Cuộc gọi]", contact: "[Danh thiếp]", location: "[Vị trí]", poll: "[Bình chọn]", image: "[Ảnh]", video: "[Video]", voice: "[Tin nhắn thoại]", file: "[Tệp]" };
const TYPE = { group: "Nhóm", user: "Cá nhân", me: "Cloud của tôi", oa: "Trang OA" };

/** Thư viện: tìm và duyệt những gì đã lưu. Dùng chung cho side panel và trang riêng. */
export function LibraryView({ store, first, expand }: { store: Store; first?: Place | null; expand?: (p: Place | null) => void }) {
  const lib = useLibrary(store), { archive } = lib;
  const [mode, setMode] = useState<Want>("messages");
  const [text, setText] = useState("");
  const [only, setOnly] = useState("");
  const [place, setPlace] = useState<Place | null>(first ?? null);
  const [photo, setPhoto] = useState<{ p: Photo; at?: number } | null>(null);
  const blur = useStored<boolean>("local", "blur");
  useEffect(() => { if (first) setPlace(first); }, [first]);
  const slow = useDeferredValue(text), q = useMemo(() => parseQuery(slow), [slow]);
  const asking = !!slow.trim();
  const hits = useMemo(() => (archive && (mode !== "messages" || asking) ? search(archive, mode, q, only || undefined) : []), [archive, mode, q, only, asking]);
  const people = useMemo(() => (archive ? archive.convs.filter((c) => c.info.totals.messages && (!only || c.key === only)) : []), [archive, only]);
  const named = asking && mode === "messages" && q.words.length ? people.filter((c) => q.words.every((w) => fold(c.name).includes(w))).slice(0, 5) : [];

  if (lib.problem) return <div className="gate"><p className="bad" role="alert">{lib.problem}</p><button onClick={lib.reload}>Thử lại</button></div>;
  if (!archive) return <div className="gate">{lib.loading ? <><p>Đang đọc kho lần đầu, {number(lib.loading.done)}/{number(lib.loading.total)} cuộc trò chuyện…</p><progress max={lib.loading.total} value={lib.loading.done} /></> : <p>{lib.accounts.length ? "Đang đọc kho…" : "Kho chưa có gì. Hãy chạy Backup hôm nay trước."}</p>}</div>;

  const conv = place && archive.byKey.get(place.conv);
  const photoOf = (h: Hit): Photo => ({ conv: h.conv, day: h.day, id: h.row.id, item: h.item!, sender: senderOf(h), ts: h.row.t, text: h.row.s });
  const step = photo?.at === undefined ? undefined : (n: number) => { const i = photo.at! + n; if (hits[i]?.item) setPhoto({ p: photoOf(hits[i]), at: i }); };
  const viewer = photo && <Viewer photo={photo.p} root={archive.root} store={store} tz={archive.timezone} close={() => setPhoto(null)} step={step} show={photo.at === undefined ? undefined : () => { setPlace({ conv: photo.p.conv.key, day: photo.p.day, id: photo.p.id }); setPhoto(null); }} />;
  const go = (h: Hit) => setPlace({ conv: h.conv.key, day: h.day, id: h.row.id });

  return (
    <div className={`library ${blur ? "blur" : ""}`}>
      {conv && <Timeline key={`${conv.key}/${place.day}/${place.id}`} archive={archive} conv={conv} place={place} words={place.id ? q.words : []} back={() => setPlace(null)} view={(p) => setPhoto({ p })} />}
      {/* Giữ nguyên kết quả và chỗ cuộn khi mở một tin rồi quay lại */}
      <div className="finder" hidden={!!conv}>
        <div className="tools">
          <input type="search" placeholder={mode === "files" ? "Tìm tên tệp, đuôi tệp, địa chỉ" : mode === "images" ? "Tìm ảnh theo chữ đi kèm, người gửi" : "Tìm trong tin nhắn, không cần gõ dấu"} aria-label="Tìm trong kho" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="filters" role="group" aria-label="Xem">{(Object.keys(MODES) as Want[]).map((m) => <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>{MODES[m]}</button>)}</div>
          <div className="row options">
            <select aria-label="Cuộc trò chuyện" value={only} onChange={(e) => setOnly(e.target.value)}><option value="">Mọi cuộc trò chuyện</option>{archive.convs.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select>
            {lib.accounts.length > 1 && <select aria-label="Tài khoản" value={archive.account} onChange={(e) => { setOnly(""); setPlace(null); lib.choose(e.target.value); }}>{lib.accounts.map((a) => <option key={a} value={a}>Tài khoản …{a.slice(-4)}</option>)}</select>}
            <button aria-pressed={!!blur} title="Che chữ và ảnh khi chia sẻ màn hình; rê chuột vào để xem" onClick={() => void chrome.storage.local.set({ blur: !blur })}>Làm mờ</button>
            {expand && <button onClick={() => expand(place)}>Mở rộng</button>}
          </div>
          <details className="tips"><summary>Cách lọc</summary><p>Gõ thêm vào ô tìm: <code>người:"Trần B"</code> <code>nhóm:"gia đình"</code> <code>có:ảnh</code> (video, tệp, link, thoại) <code>từ:01/12/2026</code> <code>trước:12/2026</code> <code>ngày:22/12/2026</code>. Đặt cụm từ trong ngoặc kép để tìm đúng cụm.</p></details>
          {archive.broken.length > 0 && <p className="hint">{number(archive.broken.length)} file trong kho không đọc được, ví dụ {archive.broken[0]}.</p>}
        </div>

        {mode === "messages" && !asking && (people.length ? (
          <ul className="list">{people.map((c) => <li key={c.key}><button className="name" onClick={() => setPlace({ conv: c.key })}><span className="veil">{c.name}</span><small>{TYPE[c.type]}, {number(c.info.totals.messages)} tin{c.info.totals.images > 0 && `, ${number(c.info.totals.images)} ảnh`}{c.info.newest && `, tới ${vn(c.info.newest.time)}`}</small></button></li>)}</ul>
        ) : <p className="hint">Kho chưa có tin nhắn nào.</p>)}

        {(mode !== "messages" || asking) && <p className="hint" role="status">{hits.length ? `${number(hits.length)} ${mode === "images" ? "ảnh" : mode === "files" ? "tệp và link" : "tin"}` : asking ? "Không tìm thấy gì. Thử bớt chữ, hoặc bỏ bộ lọc." : `Kho chưa có ${mode === "images" ? "ảnh" : "tệp hay link"} nào.`}</p>}
        {named.length > 0 && <ul className="list">{named.map((c) => <li key={c.key}><button className="name" onClick={() => setPlace({ conv: c.key })}><span className="veil"><Marked text={c.name} words={q.words} /></span><small>{TYPE[c.type]}, mở cuộc trò chuyện này</small></button></li>)}</ul>}
        {mode === "messages" && asking && <Paged list={hits} size={60}>{(part) => <ul className="list hits">{part.map((h) => <li key={h.conv.key + h.row.id}><button className="name" onClick={() => go(h)}><small><b className="veil">{senderOf(h)}</b> trong <b className="veil">{h.conv.name}</b>, {when(h.row.t, archive.timezone)}</small><span className="veil"><Marked text={snippet(h.row.s, q.words) || LABEL[h.row.k] || ""} words={q.words} /></span></button></li>)}</ul>}</Paged>}
        {mode === "images" && <Photos hits={hits} archive={archive} store={store} open={(h, at) => setPhoto({ p: photoOf(h), at })} />}
        {mode === "files" && <Paged list={hits} size={60}>{(part) => <ul className="list hits">{part.map((h, i) => <FileRow key={h.conv.key + h.row.id + i} h={h} archive={archive} store={store} words={q.words} go={() => go(h)} />)}</ul>}</Paged>}
      </div>
      {viewer}
    </div>
  );
}

function Photos({ hits, archive, store, open }: { hits: Hit[]; archive: Archive; store: Store; open: (h: Hit, at: number) => void }) {
  return (
    <Paged list={hits} size={60}>
      {(part) => {
        const groups: { title: string; from: number; list: Hit[] }[] = [];
        part.forEach((h, i) => { const title = h.rank ? "Khớp với chữ xung quanh ảnh" : `Tháng ${Number(h.day.slice(5, 7))}/${h.day.slice(0, 4)}`; const g = groups.at(-1); if (g?.title === title) g.list.push(h); else groups.push({ title, from: i, list: [h] }); });
        return groups.map((g) => (
          <section key={g.title + g.from} className="album">
            <h2>{g.title}</h2>
            <div className="photos">{g.list.map((h, i) => <button key={h.item!.path} title={`${senderOf(h)}, ${h.conv.name}, ${when(h.row.t, archive.timezone)}`} onClick={() => open(h, g.from + i)}><Picture store={store} path={archive.root + h.item!.path} alt={`Ảnh của ${senderOf(h)}, ${when(h.row.t, archive.timezone)}`} fit /></button>)}</div>
          </section>
        ));
      }}
    </Paged>
  );
}

function FileRow({ h, archive, store, words, go }: { h: Hit; archive: Archive; store: Store; words: string[]; go: () => void }) {
  const x = h.item, kind = { image: "Ảnh", video: "Video", voice: "Tin nhắn thoại", file: "Tệp" };
  return (
    <li className="file">
      <div>
        <span className="veil">{x ? <Marked text={x.name ?? kind[x.kind]} words={words} /> : <><Marked text={h.row.l!.title ?? ""} words={words} /> <Linked text={h.row.l!.url} words={words} /></>}</span>
        <small>{x && (x.status === "saved" ? sizeOf(x.size) : MISSING[x.status])} <b className="veil">{senderOf(h)}</b> trong <b className="veil">{h.conv.name}</b>, {when(h.row.t, archive.timezone)}</small>
      </div>
      <div className="row">{x?.path && <button onClick={() => void download(store, archive.root + x.path, x.name)}>Tải về</button>}<button onClick={go}>Xem tin</button></div>
    </li>
  );
}
