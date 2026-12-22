import { RW, errText, loadHandle, saveHandle, writeAndVerify } from "./shared.js";

const $ = (id) => document.getElementById(id);
const surface = new URLSearchParams(location.search).get("surface") ?? "tab";
const bg = (type, extra) => chrome.runtime.sendMessage({ to: "bg", type, ...extra });
const say = (text, cls = "") => { $("msg").textContent = text; $("msg").className = cls; };
const grant = (g) => bg("grant", { grant: { surface, ...g } });

let handle = await loadHandle();
let windowId;
chrome.windows.getCurrent().then((w) => (windowId = w.id));
if (surface === "panel") $("panel").hidden = true;

$("pick").onclick = async () => {
  try {
    const dir = await showDirectoryPicker({ id: "khochat", ...RW });
    const state = await dir.queryPermission(RW);
    await saveHandle((handle = dir));
    await writeAndVerify(dir, `tu-trang__${surface}.txt`, `Ghi từ ${surface} lúc ${new Date().toISOString()}\n`);
    await grant({ kind: "pick", state, dir: dir.name });
    say(`Đã chọn "${dir.name}" và ghi thử thành công.`, "ok");
  } catch (e) {
    await grant({ kind: "pick", state: "error", error: errText(e) });
    say(e.name === "AbortError"
      ? "Chưa chọn được. Nếu bạn không bấm Huỷ thì Chrome đã từ chối thư mục này: hãy chọn một thư mục con."
      : errText(e), "bad");
  }
  render();
};

$("regrant").onclick = async () => {
  if (!handle) return say("Chưa chọn thư mục.", "bad");
  try {
    const before = await handle.queryPermission(RW);
    if (before === "granted") return say("Quyền vẫn còn, không cần xin lại.", "ok");
    const state = await handle.requestPermission(RW);
    await grant({ kind: "regrant", before, state });
    say(state === "granted" ? "Đã có lại quyền ghi." : `Chrome trả về "${state}".`, state === "granted" ? "ok" : "bad");
  } catch (e) {
    await grant({ kind: "regrant", state: "error", error: errText(e) });
    say(errText(e), "bad");
  }
  render();
};

$("auto").onclick = async () => {
  const r = await bg("auto");
  say(r.ok ? `Offscreen đã ghi ${r.file}` : `Offscreen không ghi được: ${r.error ?? r.perm}`, r.ok ? "ok" : "bad");
};

$("panel").onclick = () => chrome.sidePanel.open({ windowId }).catch((e) => say(errText(e), "bad"));

/** Mỗi câu hỏi trả về bản ghi mới nhất làm bằng chứng, hoặc undefined khi chưa thử. */
function evidence(log, grants) {
  const good = grants.filter((g) => g.state === "granted");
  const auto = log.filter((l) => l.trigger !== "manual" && l.ok !== null).map((l) => {
    const g = good.filter((x) => x.t < l.t).at(-1);
    return { ...l, after: g?.kind, crossed: g ? l.session > g.session : false, hasGrant: !!g };
  }).filter((l) => l.hasGrant);
  const pick = (s) => { const g = grants.filter((x) => x.kind === "pick" && x.surface === s).at(-1); return g && { ok: g.state === "granted", ...g }; };
  const re = grants.filter((g) => g.kind === "regrant").at(-1);
  return [
    ["Chọn thư mục ở side panel", pick("panel")],
    ["Chọn thư mục ở tab", pick("tab")],
    ["Tự ghi được mà không cần bấm", auto.filter((l) => !l.crossed).at(-1)],
    ["Tự ghi được khi đã đóng hết trang của extension", auto.filter((l) => !l.crossed && l.pages === 0).at(-1)],
    ["Khởi động lại Chrome lần 1: còn quyền", auto.filter((l) => l.crossed && l.after === "pick").at(-1)],
    ["Bấm Cho phép lại: có lại quyền", re && { ok: re.state === "granted", ...re }],
    ["Khởi động lại sau khi chọn “mỗi lần truy cập”: còn quyền", auto.filter((l) => l.crossed && l.after === "regrant").at(-1)],
  ];
}

const cell = (text, cls) => { const td = document.createElement("td"); td.textContent = text; if (cls) td.className = cls; return td; };
const time = (t) => new Date(t).toLocaleString("vi-VN", { hour12: false });

async function render() {
  const { log = [], grants = [] } = await chrome.storage.local.get(["log", "grants"]);
  const perm = handle ? await handle.queryPermission(RW) : null;
  $("status").textContent = `Phiên Chrome số ${await bg("session")} · ${surface === "panel" ? "side panel" : "tab"} · `
    + (handle ? `thư mục "${handle.name}" · quyền: ${perm}` : "chưa chọn thư mục");
  $("regrant").className = perm && perm !== "granted" ? "main" : "";
  $("verdict").replaceChildren(...evidence(log, grants).map(([q, r]) => {
    const tr = document.createElement("tr");
    tr.append(cell(q), !r ? cell("chưa thử", "wait") : cell(r.ok ? "✓ được" : `✗ không: ${r.error ?? r.state ?? r.perm}`, r.ok ? "ok" : "bad"));
    return tr;
  }));
  $("log").replaceChildren(...log.slice(-40).reverse().map((l) => {
    const tr = document.createElement("tr");
    tr.append(cell(time(l.t)), cell(l.session), cell(l.trigger), cell(l.pages), cell(l.perm ?? "–"),
      cell(l.ok ? `✓ ${l.ms} ms` : l.ok === null ? "–" : `✗ ${l.error}`, l.ok ? "ok" : l.ok === null ? "wait" : "bad"));
    return tr;
  }));
}

chrome.storage.onChanged.addListener(async () => { handle = await loadHandle(); render(); });
render();
