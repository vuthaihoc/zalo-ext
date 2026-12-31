import { useMemo } from "react";
import { readable } from "../../core/links.ts";
import { overview } from "../../library/browse.ts";
import { search, senderOf, type Archive, type Conv, type Hit, type Want } from "../../library/library.ts";
import type { Store } from "../../storage/store.ts";
import { number } from "../hooks.ts";
import { Calendar } from "./Calendar.tsx";
import { Face } from "./Face.tsx";
import { sizeOf, vn } from "./parts.tsx";
import { Tile, TYPE } from "./Results.tsx";
import { FileFace, Kind } from "./Thumb.tsx";

const ALL = { words: [], from: [], in: [], has: [] };

/** Cột bên phải: lịch, và ảnh, tệp, link của riêng cuộc đang mở. */
export function About({ archive, conv, waking, store, at, pick, open, go, all, close }: {
  archive: Archive; conv: Conv; /** Đang đọc thêm những năm cũ của cuộc này */ waking: boolean; store: Store; at: string; pick: (day: string) => void; open: (hits: Hit[], at: number) => void; go: (h: Hit) => void; all: (want: Want) => void; close: () => void;
}) {
  const [images, files, links] = useMemo(() => (["images", "files", "links"] as const).map((w) => search(archive, w, ALL, conv.key)), [archive, conv]) as [Hit[], Hit[], Hit[]];
  const i = conv.info, More = ({ want, n, name }: { want: Want; n: number; name: string }) => <h3>{name} <small>{number(n)}</small>{n > 0 && <button className="link" onClick={() => all(want)}>Xem tất cả</button>}</h3>;
  return (
    <aside className="about" aria-label={`Thông tin về ${conv.name}`}>
      <div className="line"><Face name={conv.name} type={conv.type} id={conv.info.id} /><p className="who"><strong className="veil">{conv.name}</strong><small>{TYPE[conv.type]}</small></p><button className="icon" aria-label="Đóng cột thông tin" onClick={close}>×</button></div>
      <p className="hint">{number(i.totals.messages)} tin{i.oldest && i.newest && `, từ ${vn(i.oldest.time)} đến ${vn(i.newest.time)}`}.{waking && " Đang đọc tin cũ hơn…"}</p>
      <Calendar key={conv.key + at} conv={conv} at={at} pick={pick} />
      <section><More want="images" n={images.length} name="Ảnh và video" />{images.length > 0 && <div className="photos">{images.slice(0, 9).map((h, n) => <Tile key={h.item!.path} h={h} root={archive.root} store={store} tz={archive.timezone} open={() => open(images, n)} />)}</div>}</section>
      <section><More want="files" n={files.length} name="Tệp" /><ul className="few">{files.slice(0, 4).map((h, n) => <li key={h.row.id + n}><button className="with" onClick={() => go(h)}><FileFace x={h.item!} root={archive.root} store={store} /><div><span className="titled"><Kind x={h.item!} /><span className="veil">{h.item!.name ?? "Tin nhắn thoại"}</span></span><small>{[sizeOf(h.item!.size), vn(h.day)].filter(Boolean).join(", ")}</small></div></button></li>)}</ul></section>
      <section><More want="links" n={links.length} name="Link" /><ul className="few">{links.slice(0, 4).map((h, n) => <li key={h.row.id + n}><button onClick={() => go(h)}><span className="veil">{h.link!.title || readable(h.link!.url)}</span><small>{senderOf(h)}, {vn(h.day)}</small></button></li>)}</ul></section>
    </aside>
  );
}

/** Khi chưa mở cuộc nào: kho có gì, và những ảnh mới nhất. */
export function Welcome({ archive, store, open, all }: { archive: Archive; store: Store; open: (hits: Hit[], at: number) => void; all: (want: Want) => void }) {
  const t = useMemo(() => overview(archive), [archive]), images = useMemo(() => search(archive, "images", ALL), [archive]);
  return (
    <div className="welcome">
      <h2>Kho của bạn</h2>
      <dl className="numbers"><div><dt>tin nhắn</dt><dd>{number(t.messages)}</dd></div><div><dt>ảnh</dt><dd>{number(t.images)}</dd></div><div><dt>video, tệp</dt><dd>{number(t.files)}</dd></div></dl>
      {t.from && <p className="hint">{number(t.conversations)} cuộc trò chuyện, từ {vn(t.from)} đến {vn(t.to)}. Chọn một cuộc ở bên trái để đọc, hoặc bấm phím <kbd>/</kbd> để tìm.</p>}
      {images.length > 0 && <section><h3>Ảnh và video mới nhất <button className="link" onClick={() => all("images")}>Xem tất cả</button></h3><div className="photos">{images.slice(0, 12).map((h, n) => <Tile key={h.item!.path} h={h} root={archive.root} store={store} tz={archive.timezone} open={() => open(images, n)} />)}</div></section>}
    </div>
  );
}
