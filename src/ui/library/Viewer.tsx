import { useEffect, useRef } from "react";
import type { Conv } from "../../library/library.ts";
import type { Store } from "../../storage/store.ts";
import { download, Picture, when } from "./parts.tsx";

export interface Photo { conv: Pick<Conv, "key" | "name">; day: string; id: string; item: { path?: string; name?: string; width?: number; height?: number }; sender: string; ts: number; text: string }

/** Xem ảnh lớn. Phím mũi tên để sang ảnh bên cạnh, Esc để đóng. */
export function Viewer({ photo, root, store, tz, close, step, show }: { photo: Photo; root: string; store: Store; tz: string; close: () => void; step?: (n: number) => void; show?: () => void }) {
  const box = useRef<HTMLDialogElement>(null), path = root + photo.item.path;
  useEffect(() => { box.current!.showModal(); }, []);
  return (
    <dialog ref={box} className="viewer" aria-label={`Ảnh của ${photo.sender}`} onClose={close} onKeyDown={(e) => { if (step && e.key === "ArrowLeft") step(-1); if (step && e.key === "ArrowRight") step(1); }}
      onClick={(e) => { if (e.target === e.currentTarget) box.current!.close(); }}>
      <Picture key={path} store={store} path={path} alt={photo.text || "Ảnh"} fit />
      <footer>
        <p><b>{photo.sender}</b> trong <b>{photo.conv.name}</b><small>{when(photo.ts, tz)}</small></p>
        {photo.text && <p className="text">{photo.text}</p>}
        <div className="row">
          {step && <><button aria-label="Ảnh trước" onClick={() => step(-1)}>‹</button><button aria-label="Ảnh sau" onClick={() => step(1)}>›</button></>}
          {show && <button onClick={show}>Xem trong cuộc trò chuyện</button>}
          <button onClick={() => void download(store, path, photo.item.name)}>Tải về</button>
          <button onClick={() => box.current!.close()}>Đóng</button>
        </div>
      </footer>
    </dialog>
  );
}
