// Service worker: hẹn giờ, mở offscreen document để ghi, lưu nhật ký.
const ALARM = "auto-write";
const { local, session } = chrome.storage;

async function sessionId() {
  // storage.session bị xoá khi tắt Chrome, nên id này đổi đúng lúc Chrome khởi động lại.
  let { id } = await session.get("id");
  if (!id) {
    const { n = 0 } = await local.get("n");
    id = n + 1;
    await local.set({ n: id });
    await session.set({ id });
  }
  return id;
}

let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn, fn));

const append = (key, entry) => serial(async () => {
  const cur = (await local.get(key))[key] ?? [];
  await local.set({ [key]: [...cur, entry].slice(-400) });
});

const openPages = async () =>
  (await chrome.runtime.getContexts({ contextTypes: ["TAB", "SIDE_PANEL", "POPUP"] })).length;

let running = null;
const autoWrite = (trigger) => (running ??= doAutoWrite(trigger).finally(() => (running = null)));

async function doAutoWrite(trigger) {
  const entry = { t: new Date().toISOString(), session: await sessionId(), trigger, pages: await openPages() };
  try {
    // Tạo mới offscreen document mỗi lần, để kết quả không phụ thuộc trang nào còn mở sẵn.
    if ((await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length === 0) {
      await chrome.offscreen.createDocument({
        url: "offscreen.html", reasons: ["BLOBS"], justification: "Ghi file backup vào thư mục đã chọn",
      });
    }
    const all = await local.get(["log", "grants"]);
    Object.assign(entry, await chrome.runtime.sendMessage({ to: "offscreen", entry, history: all }));
  } catch (e) {
    entry.ok = false;
    entry.error = `${e?.name}: ${e?.message}`;
  } finally {
    await chrome.offscreen.closeDocument().catch(() => {});
  }
  await append("log", entry);
  const bad = entry.ok === false;
  await chrome.action.setBadgeText({ text: bad ? "!" : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#b3261e" });
  return entry;
}

const arm = async () => {
  if (!(await chrome.alarms.get(ALARM))) await chrome.alarms.create(ALARM, { periodInMinutes: 1 });
};

chrome.runtime.onInstalled.addListener(arm);
chrome.runtime.onStartup.addListener(async () => { await arm(); await autoWrite("startup"); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) return autoWrite("alarm"); });
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: "page.html?surface=tab" }));

chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.to !== "bg") return;
  (async () => {
    if (m.type === "session") return reply(await sessionId());
    if (m.type === "auto") return reply(await autoWrite("manual"));
    if (m.type === "grant") {
      await append("grants", { t: new Date().toISOString(), session: await sessionId(), ...m.grant });
      return reply(true);
    }
  })();
  return true;
});
