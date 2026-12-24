import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AskFirst } from "./Agree.tsx";
import { joinPages, useHome } from "./hooks.ts";
import { goHash, LibraryPane } from "./library/LibraryPane.tsx";
import type { Place } from "./library/Timeline.tsx";

const placeOf = (): Place | null => { const [conv, day, id] = location.hash.slice(1).split("/"); return conv ? { conv, day, id } : null; };

/** Mở từ trong Zalo để xin quyền: được rồi thì quay về tab Zalo. Không tự đóng, vì quyền "lần này" mất ngay khi trang cuối của extension đóng. */
const back = Number(new URLSearchParams(location.search).get("back"));

function Page() {
  const [home] = useHome(), done = !!back && home?.state === "granted";
  useEffect(() => { if (done) void chrome.tabs.update(back, { active: true }).catch(() => {}); }, [done]);
  const [place, set] = useState(placeOf);
  useEffect(() => { const hear = () => set(placeOf()); addEventListener("hashchange", hear); return () => removeEventListener("hashchange", hear); }, []);
  return <div className="pane books"><LibraryPane first={place} go={(p) => goHash("", place, p)} /></div>;
}

joinPages();
createRoot(document.getElementById("root")!).render(<StrictMode><AskFirst><Page /></AskFirst></StrictMode>);
