import { useEffect, useRef, useState } from "react";
import { send, type ToPanel } from "../app/messages.ts";
import { Line } from "../zalo/line.ts";
import { PANEL_PORT, ZALO_URL, type Reply } from "../zalo/protocol.ts";

const tabs = () => chrome.tabs.query({ url: `${ZALO_URL}*` });

/** Khung Zalo trong side panel không thuộc tab nào, nên service worker hỏi nó qua đây. */
function usePanelBridge() {
  useEffect(() => {
    const line = new Line(PANEL_PORT);
    const asked = (m: ToPanel, _s: chrome.runtime.MessageSender, reply: (r?: Reply) => void) => {
      if (m?.to !== "panel" || !line.on) return;
      void line.ask(m.cmd, m.args).then(reply);
      return true;
    };
    chrome.runtime.onMessage.addListener(asked);
    return () => { line.close(); chrome.runtime.onMessage.removeListener(asked); };
  }, []);
}

export function ZaloView() {
  usePanelBridge();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  const [zoom, setZoom] = useState(1);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const look = () => void tabs().then(([t]) => setTab(t ?? null));
    look();
    chrome.tabs.onUpdated.addListener(look);
    chrome.tabs.onRemoved.addListener(look);
    return () => { chrome.tabs.onUpdated.removeListener(look); chrome.tabs.onRemoved.removeListener(look); };
  }, []);

  const here = async () => { await Promise.all([chrome.tabs.remove((await tabs()).map((t) => t.id!)), send({ to: "bg", type: "yield" }).catch(() => {})]); setOpen(true); };
  const go = async () => { if (tab?.id) { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); } };

  if (!open) return (
    <div className="gate">
      <p>{tab ? "Zalo đang mở ở một tab. Zalo chỉ nhận tin ở một nơi tại một thời điểm." : "Zalo chưa mở ở tab nào."}</p>
      {tab ? <button className="main" onClick={go}>Chuyển đến tab đó</button> : <button className="main" onClick={() => chrome.tabs.create({ url: ZALO_URL })}>Mở Zalo ở tab mới</button>}
      <button onClick={here}>{tab ? "Đóng tab đó, dùng ở đây" : "Mở Zalo ở đây"}</button>
      <p className="hint">Backup chạy được với cả hai cách.</p>
    </div>
  );
  return (
    <div className="stage">
      <div className="zoom" role="group" aria-label="Cỡ hiển thị">
        {[1, 0.8, 0.6].map((z) => <button key={z} aria-pressed={z === zoom} onClick={() => setZoom(z)}>{z * 100}%</button>)}
        <button onClick={() => setOpen(false)}>Đóng Zalo</button>
      </div>
      <div className="view"><iframe ref={frame} title="Zalo" src={ZALO_URL} allow="clipboard-read; clipboard-write; microphone; camera; fullscreen" style={{ width: `${100 / zoom}%`, height: `${100 / zoom}%`, transform: `scale(${zoom})` }} /></div>
    </div>
  );
}
