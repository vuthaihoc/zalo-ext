import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { BackupView } from "./BackupView.tsx";
import { ConversationsView } from "./ConversationsView.tsx";
import { joinPages, useHome } from "./hooks.ts";
import { LibraryPane } from "./library/LibraryPane.tsx";
import type { Place } from "./library/Timeline.tsx";
import { SettingsForm } from "./SettingsForm.tsx";
import { ZaloView } from "./ZaloView.tsx";

const VIEWS = { zalo: "Zalo", backup: "Backup", choose: "Chọn nhóm", library: "Thư viện", settings: "Cài đặt" };
type View = keyof typeof VIEWS;

const GearIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
  </svg>
);

function Panel() {
  const [view, setView] = useState<View>("backup");
  const [home] = useHome();
  const [place, setPlace] = useState<Place | null>(null);
  return (
    <>
      <nav>{(Object.keys(VIEWS) as View[]).map((v) => <button key={v} aria-current={v === view ? "page" : undefined} {...(v === "settings" && { className: "gear", "aria-label": VIEWS[v], title: VIEWS[v] })} onClick={() => setView(v)}>{v === "settings" ? <GearIcon /> : VIEWS[v]}</button>)}</nav>
      {/* Luôn giữ khung Zalo, vì gỡ ra là Zalo phải tải lại từ đầu */}
      <div className="pane zalo" hidden={view !== "zalo"}><ZaloView /></div>
      {view === "backup" && <div className="pane"><BackupView showZalo={() => setView("zalo")} /></div>}
      {view === "choose" && <div className="pane"><ConversationsView showZalo={() => setView("zalo")} read={(key) => { setPlace({ conv: key }); setView("library"); }} /></div>}
      {view === "library" && <div className="pane books"><LibraryPane first={place} expand={(p) => void chrome.tabs.create({ url: `library.html${p ? `#${[p.conv, p.day, p.id].filter(Boolean).join("/")}` : ""}` })} /></div>}
      {view === "settings" && (
        <div className="pane">
          <section>
            <h2>Nơi lưu</h2>
            <p>{home ? <strong>{home.place.path}</strong> : "Chưa chọn nơi lưu."}</p>
            <button onClick={() => chrome.runtime.openOptionsPage()}>{home ? "Đổi nơi lưu" : "Chọn nơi lưu"}</button>
          </section>
          <SettingsForm />
        </div>
      )}
    </>
  );
}

joinPages();
createRoot(document.getElementById("root")!).render(<StrictMode><Panel /></StrictMode>);
