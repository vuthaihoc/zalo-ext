import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { openZalo } from "../app/go.ts";
import { VERSION, type ToPages } from "../app/messages.ts";
import { AskFirst } from "./Agree.tsx";
import { BackupView } from "./BackupView.tsx";
import { ConversationsView } from "./ConversationsView.tsx";
import { joinPages } from "./hooks.ts";
import { goHash, LibraryPane } from "./library/LibraryPane.tsx";
import { PlaceSection } from "./PlaceSection.tsx";
import { SettingsForm } from "./SettingsForm.tsx";
import { UsageView } from "./Usage.tsx";

/** Tên mục và hình vẽ của nó */
const VIEWS = {
  backup: ["Backup", "M4.5 9.5v9a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-9M3.5 4.5h17v5h-17zM12 12v4.5m-2-2 2 2 2-2"],
  choose: ["Chọn nhóm", "m4 6.5 1.5 1.5L8 5M4 13l1.5 1.5L8 11.5M4.5 19h3M11.5 6.5H20M11.5 13H20M11.5 19H20"],
  library: ["Thư viện", "M12 6.5c-2-1.6-4.7-2-8-2v13c3.3 0 6 .4 8 2 2-1.6 4.7-2 8-2v-13c-3.3 0-6 .4-8 2zM12 6.5v13"],
  usage: ["Dung lượng", "M12 4c4.1 0 7.5 1.1 7.5 2.5S16.1 9 12 9 4.5 7.9 4.5 6.5 7.9 4 12 4zM4.5 6.5v11C4.5 18.9 7.9 20 12 20s7.5-1.1 7.5-2.5v-11M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"],
  place: ["Nơi lưu", "M3.5 6.5a1 1 0 0 1 1-1H9l2 2.5h8.5a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"],
  content: ["Nội dung lưu", "M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5M9 12.5h6.5M9 16h6.5"],
  auto: ["Tự động backup", "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2"],
  zalo: ["Trong Zalo", "M4.5 5h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H11l-4 3.5V17H4.5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"],
  photos: ["Thông tin trong ảnh", "M4.5 5h15a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3.5 16l5-5 4.5 4.5 2.5-2.5 5 5M15.5 9.5h.01"],
  more: ["Khác", "M4 8h8M17 8h3M14.5 5.5v5M4 16h3M12 16h8M9.5 13.5v5"],
} as const;
type View = keyof typeof VIEWS;
const GROUPS: [string, View[]][] = [["Bản backup", ["backup", "choose", "library", "usage"]], ["Cài đặt", ["place", "content", "auto", "zalo", "photos", "more"]]];

/** Mục đang mở nằm trong địa chỉ, để nút Quay lại và tải lại trang vẫn đúng chỗ. Thư viện kèm cả cuộc và ngày: #library/g_1/2026-12-22 */
function where() {
  const [view, conv, day, id] = location.hash.slice(1).split("/");
  return { view: view && view in VIEWS ? (view as View) : "place", place: conv ? { conv, day, id } : null };
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

function Page() {
  const [{ view, place }, set] = useState(where);
  useEffect(() => { const hear = () => set(where()); addEventListener("hashchange", hear); return () => removeEventListener("hashchange", hear); }, []);
  const [title] = VIEWS[view];
  useEffect(() => { document.title = `${title} · ZaloKeep Pro`; }, [title]);
  const inSettings = GROUPS[1]![1].includes(view);
  return (
    <>
      <nav className="side" aria-label="Các mục của ZaloKeep Pro">
        <p className="brand"><img src="icons/icon-48.png" alt="" width="24" height="24" />ZaloKeep Pro</p>
        {GROUPS.map(([name, views], i) => (
          <div key={name} role="group" aria-label={name}>
            <p aria-hidden="true">{name}</p>
            {views.map((v) => <a key={v} href={`#${v}`} aria-current={v === view ? "page" : undefined}><Icon d={VIEWS[v][1]} />{VIEWS[v][0]}</a>)}
            {i === 0 && <button onClick={() => void openZalo()}><Icon d="M10 5H5.5a1 1 0 0 0-1 1v12.5a1 1 0 0 0 1 1H18a1 1 0 0 0 1-1V14M14 4.5h5.5V10M19 5l-8 8" />Mở Zalo</button>}
          </div>
        ))}
        <small>Phiên bản {VERSION}</small>
      </nav>
      {view === "library"
        ? <main className="pane books"><LibraryPane first={place} go={(p) => goHash("library", place, p)} /></main>
        : (
          <main key={view} className="pane">
            <h1>{title}</h1>
            {view === "backup" && <BackupView showZalo={() => void openZalo()} choose={() => { location.hash = "choose"; }} />}
            {view === "choose" && <ConversationsView showZalo={() => void openZalo()} read={(key) => { location.hash = `library/${key}`; }} />}
            {view === "usage" && <UsageView />}
            {view === "place" && <PlaceSection />}
            {inSettings && view !== "place" && <SettingsForm part={view as Exclude<View, "backup" | "choose" | "library" | "usage" | "place">} />}
            {inSettings && <footer>ZaloKeep Pro không phải sản phẩm của Zalo. Backup chứa cả tin của người khác, hãy giữ nơi lưu này riêng tư.</footer>}
          </main>
        )}
    </>
  );
}

joinPages();
chrome.runtime.onMessage.addListener((m: ToPages, _sender, reply) => { if (m?.to === "pages" && m.type === "show") { location.hash = m.view; reply(true); } });
createRoot(document.getElementById("root")!).render(<StrictMode><AskFirst><Page /></AskFirst></StrictMode>);
