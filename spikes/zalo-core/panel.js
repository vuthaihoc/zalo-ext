const $ = (id) => document.getElementById(id);
const bg = (type, extra) => chrome.runtime.sendMessage({ to: "bg", type, ...extra });
const VERSION = chrome.runtime.getManifest().version;
const URL_ZALO = "https://chat.zalo.me/";
const say = (text, bad) => { $("msg").textContent = text; $("msg").className = bad ? "bad" : ""; };

// ---- Hai màn hình ----
for (const b of document.querySelectorAll("nav button")) b.onclick = () => {
  document.querySelectorAll("nav button").forEach((x) => x.setAttribute("aria-pressed", x === b));
  for (const v of ["zalo", "test"]) $(v).hidden = v !== b.dataset.view;
  $("zoomBox").hidden = b.dataset.view !== "zalo";
  if (b.dataset.view === "test") where();
};

// ---- Zalo trong side panel: không mở trùng với tab ----
const zaloTabs = () => chrome.tabs.query({ url: `${URL_ZALO}*` });
async function gate() {
  if (!$("stage").hidden) return;
  const [tab] = await zaloTabs();
  $("gateText").textContent = tab ? "Zalo đang mở ở một tab khác. Zalo chỉ cho một nơi nhận tin tại một thời điểm." : "Zalo chưa mở ở tab nào.";
  $("goTab").hidden = !tab;
  $("here").textContent = tab ? "Đóng tab đó, dùng ở đây" : "Mở Zalo ở đây";
  $("goTab").onclick = async () => { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); };
}
$("here").onclick = async () => {
  await chrome.tabs.remove((await zaloTabs()).map((t) => t.id));
  const f = document.createElement("iframe");
  f.src = URL_ZALO; f.allow = "clipboard-read; clipboard-write; microphone; camera; fullscreen";
  $("stage").replaceChildren(f); $("stage").hidden = false; $("gate").hidden = true; zoom();
};
function zoom() {
  const s = Number($("zoom").value); const f = $("stage").firstElementChild;
  if (f) Object.assign(f.style, { width: `${100 / s}%`, height: `${100 / s}%`, transform: `scale(${s})` });
}
$("zoom").onchange = zoom;
chrome.tabs.onUpdated.addListener((_i, c) => c.url && gate()); chrome.tabs.onRemoved.addListener(gate);

// ---- Các phép thử ----
async function frame() {
  for (let i = 0; i < 8; i++) { const [f] = await bg("frames"); if (f) return f; await new Promise((r) => setTimeout(r, 250)); }
  throw new Error("Chưa kết nối được với Zalo. Mở Zalo, hoặc tải lại trang Zalo nếu vừa cài extension.");
}
async function where() {
  try { const f = await frame(); $("where").textContent = f.where === "panel" ? "Đang dùng Zalo trong side panel." : "Đang dùng Zalo ở tab."; return f; }
  catch (e) { $("where").textContent = e.message; }
}
async function ask(cmd, args) {
  const f = await frame(); const r = await bg("ask", { key: f.key, cmd, args });
  if (!r.ok) throw new Error(r.error);
  return { where: f.where, ...(Array.isArray(r.value) ? { rows: r.value } : r.value) };
}
const actions = ["overview", "photos", "scroll", "background"];
const run = (name, fn) => async () => {
  actions.forEach((a) => ($(a).disabled = true)); say("Đang chạy…");
  let value;
  try { value = await fn(); say("Xong."); } catch (e) { value = { error: e.message }; say(e.message, true); }
  if (value) { await bg("report", { name, value: { v: VERSION, ...value } }); $("out").textContent = JSON.stringify(value, null, 1); }
  actions.forEach((a) => ($(a).disabled = false));
};
$("overview").onclick = run("overview", async () => ({ health: await ask("health"), coverage: await ask("coverage"), ...(await ask("overview")) }));
$("scroll").onclick = run("scroll", () => ask("scroll"));
$("photos").onclick = run("photos", testPhotos);
$("background").onclick = run("backgroundStart", async () => {
  if ((await zaloTabs()).length || !$("stage").hidden) throw new Error("Hãy đóng Zalo ở mọi tab và mở lại side panel trước.");
  await bg("background"); return { started: true };
});
chrome.runtime.onMessage.addListener((m) => { if (m.to === "panel" && m.progress) say(m.progress); });

const bucket = (d) => (d < 7 ? "dưới 7 ngày" : d < 30 ? "7–30 ngày" : d < 90 ? "30–90 ngày" : d < 365 ? "90–365 ngày" : "trên 1 năm");
function format(b, type) {
  const h = [...b.slice(0, 12)].map((x) => x.toString(16).padStart(2, "0")).join("");
  if (h.startsWith("ff0a") || h.startsWith("0000000c4a584c20")) return "jxl";
  if (h.startsWith("ffd8ff")) return "jpeg";
  if (h.startsWith("89504e47")) return "png";
  if (h.startsWith("52494646") && h.slice(16) === "57454250") return "webp";
  if (h.startsWith("47494638")) return "gif";
  return `khác (${type})`;
}
async function testPhotos() {
  const { rows, where } = await ask("photos", { max: 60 }); const out = {}; const hosts = {}; let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < rows.length) {
      const p = rows[i++]; const b = (out[bucket(p.age)] ??= { photos: 0, ok: 0, by: {}, formats: {}, fails: {}, kb: 0, formatBySize: {} });
      b.photos++; say(`Tải thử ảnh ${i}/${rows.length}`);
      let got = false;
      for (const [field, url] of Object.entries(p.urls)) {
        const host = new URL(url).hostname.replace(/\d+/g, "#"); hosts[host] = (hosts[host] ?? 0) + 1;
        try {
          const r = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(20000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const bytes = new Uint8Array(await r.arrayBuffer()); if (!bytes.length) throw new Error("rỗng");
          const f = format(bytes, r.headers.get("content-type")); const shown = await createImageBitmap(new Blob([bytes])).then((x) => (x.close(), true), () => false);
          const z = ((b.formatBySize[field] ??= {})[f] ??= { n: 0, kb: 0, chromeShows: 0 }); z.n++; z.kb += Math.round(bytes.length / 1024); z.chromeShows += shown;
          if (!got) { got = true; b.ok++; b.by[field] = (b.by[field] ?? 0) + 1; b.formats[f] = (b.formats[f] ?? 0) + 1; b.kb += Math.round(bytes.length / 1024); }
        } catch (e) { const k = `${field}: ${e.name === "TimeoutError" ? "quá 20 giây" : e.message}`; b.fails[k] = (b.fails[k] ?? 0) + 1; }
      }
    }
  }));
  return { where, total: rows.length, byAge: out, hosts };
}

$("copy").onclick = async () => {
  const { report = {} } = await chrome.storage.local.get("report");
  // Bỏ các lần chạy của bản trước; giữ kết quả tab nền vì nó không ghi số bản
  for (const k of Object.keys(report)) if (k !== "backgroundTab") report[k] = report[k].filter((x) => x.v === VERSION);
  await navigator.clipboard.writeText(JSON.stringify({ v: VERSION, ua: navigator.userAgent, report }, null, 1));
  say("Đã chép báo cáo.");
};
gate();
