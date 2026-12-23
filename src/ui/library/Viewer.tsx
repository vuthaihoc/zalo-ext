import { useEffect, useRef } from "react";
import type { Conv } from "../../library/library.ts";
import type { Store } from "../../storage/store.ts";
import { download, MISSING, Picture, useFile, when } from "./parts.tsx";

export interface Photo { conv: Pick<Conv, "key" | "name">; day: string; id: string; item: { kind?: string; path?: string; name?: string; width?: number; height?: number }; sender: string; ts: number; text: string }

function Film({ store, path }: { store: Store; path: string }) {
  const url = useFile(store, path);
  return <span className="picture fit">{url ? <video src={url} controls autoPlay /> : <span className="lost">{url === null ? MISSING.saved : "Đang mở…"}</span>}</span>;
}

/** Xem ảnh lớn hoặc video. Phím mũi tên để sang bên cạnh, Esc để đóng. */
export function Viewer({ photo, root, store, tz, close, step, show, count }: { photo: Photo; root: string; store: Store; tz: string; close: () => void; step?: (n: number) => void; show?: () => void; /** Đang xem cái thứ mấy, ví dụ "3/25" */ count?: string }) {
  const box = useRef<HTMLDialogElement>(null), path = root + photo.item.path, film = photo.item.kind === "video";
  useEffect(() => { box.current!.showModal(); }, []);
  return (
    <dialog ref={box} className="viewer" aria-label={`${film ? "Video" : "Ảnh"} của ${photo.sender}`} onClose={close}
      // Đang ở trong video thì mũi tên là tua
      onKeyDown={(e) => { if (!step || (e.target as Element).tagName === "VIDEO") return; if (e.key === "ArrowLeft") step(-1); if (e.key === "ArrowRight") step(1); }}
      onClick={(e) => { if (e.target === e.currentTarget) box.current!.close(); }}>
      {film ? <Film key={path} store={store} path={path} /> : <Picture key={path} store={store} path={path} alt={photo.text || "Ảnh"} fit />}
      <footer>
        <p><b>{photo.sender}</b> trong <b>{photo.conv.name}</b><small>{when(photo.ts, tz)}{count && `, ${count}`}</small></p>
        {photo.text && <p className="text">{photo.text}</p>}
        <div className="row">
          {step && <><button aria-label="Trước" onClick={() => step(-1)}>‹</button><button aria-label="Sau" onClick={() => step(1)}>›</button></>}
          {show && <button onClick={show}>Xem trong cuộc trò chuyện</button>}
          <button onClick={() => void download(store, path, photo.item.name)}>Tải về</button>
          <button onClick={() => box.current!.close()}>Đóng</button>
        </div>
      </footer>
    </dialog>
  );
}
