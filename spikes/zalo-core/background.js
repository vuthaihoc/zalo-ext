const frames = new Map(); // key → { port, tabId }
const waiting = new Map(); // id → { resolve, key }
let seq = 0;

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "zalo") return;
  const key = `f${++seq}`;
  frames.set(key, { port, tabId: port.sender.tab?.id ?? null });
  port.onMessage.addListener((m) => {
    if (m.progress) return void chrome.runtime.sendMessage({ to: "panel", progress: m.progress }).catch(() => {});
    waiting.get(m.id)?.resolve(m); waiting.delete(m.id);
  });
  port.onDisconnect.addListener(() => {
    frames.delete(key);
    for (const [id, w] of waiting) if (w.key === key) { w.resolve({ ok: false, error: "Trang Zalo đã đóng hoặc tải lại." }); waiting.delete(id); }
  });
});

function ask(key, cmd, args) {
  const f = frames.get(key);
  if (!f) return Promise.resolve({ ok: false, error: "Không còn kết nối với trang Zalo." });
  const id = `${Date.now()}-${++seq}`;
  return new Promise((resolve) => { waiting.set(id, { resolve, key }); f.port.postMessage({ id, cmd, args }); });
}
const list = () => [...frames].map(([key, f]) => ({ key, where: f.tabId === null ? "panel" : "tab", tabId: f.tabId }));

async function addReport(name, value) {
  const { report = {} } = await chrome.storage.local.get("report");
  (report[name] ??= []).push({ at: new Date().toISOString(), ...value });
  await chrome.storage.local.set({ report });
}

// 0.6: tab nền, đọc sau 1 phút và sau 10 phút
async function startBackgroundTab() {
  const tab = await chrome.tabs.create({ url: "https://chat.zalo.me/", active: false });
  await chrome.storage.session.set({ bgTab: tab.id });
  await chrome.alarms.create("bg-1", { delayInMinutes: 1 });
  await chrome.alarms.create("bg-10", { delayInMinutes: 10 });
}
chrome.alarms.onAlarm.addListener(async ({ name }) => {
  const { bgTab } = await chrome.storage.session.get("bgTab");
  if (!bgTab || !name.startsWith("bg-")) return;
  for (let i = 0; i < 10 && !list().some((f) => f.tabId === bgTab); i++) await new Promise((r) => setTimeout(r, 300));
  const f = list().find((x) => x.tabId === bgTab);
  const r = f ? await ask(f.key, "quick") : { ok: false, error: "Tab nền không kết nối được." };
  await addReport("backgroundTab", { after: name.slice(3) + " phút", ...(r.ok ? r.value : { error: r.error }) });
  if (name === "bg-10") { await chrome.tabs.remove(bgTab).catch(() => {}); await chrome.storage.session.remove("bgTab"); }
});

chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.to !== "bg") return;
  const run = { frames: async () => list(), ask: () => ask(m.key, m.cmd, m.args), report: () => addReport(m.name, m.value), background: startBackgroundTab }[m.type];
  run().then(reply, (e) => reply({ ok: false, error: String(e?.message ?? e) }));
  return true;
});
