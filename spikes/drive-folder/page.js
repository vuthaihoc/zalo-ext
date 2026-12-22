import { errText } from "./google.js";
import { runPick, runSilent, session } from "./steps.js";

const $ = (id) => document.getElementById(id);
const say = (text, cls = "") => { $("msg").textContent = text; $("msg").className = cls; };
const buttons = ["pick", "silent", "code"].map($);

$("redirect").textContent = chrome.identity.getRedirectURL();
$("client").value = (await chrome.storage.local.get("clientId")).clientId ?? "";
$("client").oninput = () => chrome.storage.local.set({ clientId: $("client").value.trim() });
$("copyRedirect").onclick = () => navigator.clipboard.writeText($("redirect").textContent).then(() => say("Đã chép Redirect URI.", "ok"));
$("copyLog").onclick = async () => {
  const { log = [] } = await chrome.storage.local.get("log");
  await navigator.clipboard.writeText(JSON.stringify({ ua: navigator.userAgent, log }, null, 1));
  say("Đã chép nhật ký.", "ok");
};

const busy = (label, fn) => async () => {
  if (!/\.apps\.googleusercontent\.com$/.test($("client").value.trim())) return say("Client ID phải kết thúc bằng .apps.googleusercontent.com", "bad");
  buttons.forEach((b) => (b.disabled = true));
  say(label);
  try { await fn(); say("Xong, xem bảng kết quả."); } catch (e) { say(errText(e), "bad"); }
  buttons.forEach((b) => (b.disabled = false));
};
$("pick").onclick = busy("Đang chờ bạn chọn thư mục…", () => runPick({ mode: "token", foldersOnly: $("foldersOnly").checked }));
$("code").onclick = busy("Đang chờ bạn chọn thư mục…", () => runPick({ mode: "code", foldersOnly: $("foldersOnly").checked }));
$("silent").onclick = busy("Đang gia hạn…", async () => {
  if (!(await chrome.storage.local.get("folder")).folder) throw new Error("Hãy chọn thư mục trước.");
  await runSilent("manual");
});

function verdicts(log) {
  const last = (f) => log.filter(f).at(-1);
  // Các bước ghi file chỉ lấy từ lần chọn gần nhất, không trộn với lần trước.
  const run = log.slice(log.findLastIndex((l) => l.step === "meta"));
  const by = (s) => run.find((l) => l.step === s);
  return [
    ["Google trả về id thư mục", last((l) => l.step === "pick" && l.detail.options?.mode !== "code")],
    ["Id đó đúng là thư mục, đọc được thông tin", by("meta")],
    ["Tạo được file ngay trong thư mục", by("create")],
    ["Đọc lại đúng nội dung", by("read")],
    ["Tạo được thư mục con và file bên trong", by("sub")],
    ["Thấy file có sẵn từ trước", by("old")],
    ["Gia hạn không cần bấm rồi ghi được", last((l) => l.step === "silent" && l.detail.trigger !== "startup")],
    ["Tự ghi sau khi khởi động lại Chrome", last((l) => l.step === "silent" && l.detail.trigger === "startup")],
    ["Cách dùng mã, không có client_secret", last((l) => l.step === "pick" && l.detail.options?.mode === "code")],
  ];
}

const cell = (text, cls) => { const td = document.createElement("td"); td.textContent = text; if (cls) td.className = cls; return td; };
async function render() {
  const { log = [] } = await chrome.storage.local.get("log");
  $("verdict").replaceChildren(...verdicts(log).map(([q, r]) => {
    const tr = document.createElement("tr");
    const bad = r?.detail.exchange?.error_description ?? r?.detail.exchange?.error;
    const ok = r?.ok && !bad;
    tr.append(cell(q), !r ? cell("chưa thử", "wait") : cell(ok ? "✓ được" : `✗ không${r.detail.error || bad ? `: ${r.detail.error ?? bad}` : ""}`, ok ? "ok" : "bad"));
    return tr;
  }));
  $("log").textContent = log.slice().reverse().map((l) => `${l.t.slice(11, 19)} phiên ${l.session} ${l.ok ? "✓" : "✗"} ${l.step} ${JSON.stringify(l.detail)}`).join("\n");
}
chrome.storage.onChanged.addListener(render);
await session();
render();
