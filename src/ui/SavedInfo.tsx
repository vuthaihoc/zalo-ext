import { useEffect, useState } from "react";
import type { ConversationInfo } from "../core/types.ts";
import { messageOf } from "../core/errors.ts";
import type { Place } from "../storage/place.ts";
import { readJson } from "../storage/store.ts";
import { askText, Need } from "./Allow.tsx";
import { number, type Home } from "./hooks.ts";

const vn = (day: string) => day.slice(0, 10).split("-").reverse().join("/");
const range = (r: { from: string; to: string }) => (r.from === r.to ? vn(r.from) : `${vn(r.from)} đến ${vn(r.to)}`);
export type Found = { info: ConversationInfo; path: string; changed: number | null };

/** Tìm theo mã ở đầu tên thư mục, vì phần tên phía sau giữ theo lúc lưu lần đầu. */
export async function findSaved(place: Place, accountId: string, key: string): Promise<Found | null> {
  const store = place.open(), parent = `${accountId}/conversations`;
  const dir = (await store.list(parent)).find((d) => d.split("__")[0] === key);
  const path = `${parent}/${dir}`;
  const info = dir && await readJson<ConversationInfo>(store, `${path}/info.json`);
  if (!info) return null;
  const last = Object.values(info.days).reduce((a, d) => (d.at && d.at > a ? d.at : a), "");
  return { info, path: `${place.path}/${path}`, changed: last ? Date.parse(last) : null };
}

/** Những gì đã lưu của một cuộc trò chuyện, đọc thẳng từ kho. */
export function SavedInfo({ home, allow, accountId, id, held, stamp }: {
  home: Home; allow: () => void; accountId: string; id: string; held: boolean;
  /** Đổi sau mỗi lượt backup, để đọc lại */
  stamp: string | undefined;
}) {
  const [found, set] = useState<Found | null | { problem: string }>();
  const granted = home.state === "granted";
  useEffect(() => {
    if (!granted) return;
    let alive = true;
    findSaved(home.place, accountId, id).then((f) => { if (alive) set(f); }, (e) => { if (alive) set({ problem: messageOf(e) }); });
    return () => { alive = false; };
  }, [home.place.id, granted, accountId, id, stamp]);

  if (!granted) return <div className="saved"><Need place={home.place} to="đọc" /><button onClick={allow}>{askText(home.place)}</button></div>;
  if (found === undefined) return <div className="saved"><p className="hint">Đang đọc kho…</p></div>;
  const pending = held && <p className="hint">Có phần đang giữ tạm, chưa ghi vào kho nên chưa tính ở đây.</p>;
  if (!found) return <div className="saved"><p>Chưa lưu gì của cuộc này.</p>{pending}</div>;
  if ("problem" in found) return <div className="saved"><p className="bad" role="alert">{found.problem}</p></div>;

  const { info, path, changed } = found, t = info.totals;
  const days = Object.entries(info.days).sort(([a], [b]) => b.localeCompare(a));
  return (
    <div className="saved">
      <dl className="numbers">
        <div><dt>tin nhắn</dt><dd>{number(t.messages)}</dd></div>
        <div><dt>ảnh</dt><dd>{number(t.images)}</dd></div>
        <div><dt>video, tệp</dt><dd>{number(t.files)}</dd></div>
      </dl>
      <dl className="facts">
        {info.oldest && info.newest && <div><dt>Tin đã lưu</dt><dd>{range({ from: info.oldest.time.slice(0, 10), to: info.newest.time.slice(0, 10) })}</dd></div>}
        {info.coverage.length > 0 && <div><dt>Đã quét đủ</dt><dd>{info.coverage.map(range).join("; ")}</dd></div>}
        {changed && <div><dt>Thay đổi gần nhất</dt><dd>{new Date(changed).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" })}</dd></div>}
        {info.nameHistory.length > 0 && <div><dt>Tên cũ</dt><dd>{info.nameHistory.map((n) => n.name).join(", ")}</dd></div>}
        <div><dt>Thư mục</dt><dd>{path}{home.place.sealed && <small>Tên trước khi mã hoá. Mở kho bằng phần mềm khác thì không thấy tên này.</small>}</dd></div>
      </dl>
      <details>
        <summary>Từng ngày <b>{number(days.length)}</b></summary>
        <ul className="days">{days.map(([d, n]) => <li key={d}>{vn(d)}<span>{[[n.messages, "tin"], [n.images, "ảnh"], [n.files, "tệp"]].filter(([k]) => k).map(([k, w]) => `${number(k as number)} ${w}`).join(", ")}</span></li>)}</ul>
      </details>
      {pending}
    </div>
  );
}
