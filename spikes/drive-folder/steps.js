import { FOLDER, NAME } from "./config.js";
import { drive, errText, pickFolder, short, silentToken } from "./google.js";

/** Đổi mỗi lần Chrome khởi động lại. */
export async function session() {
  const s = await chrome.storage.session.get("sid");
  if (s.sid) return s.sid;
  const { n = 0 } = await chrome.storage.local.get("n");
  await chrome.storage.local.set({ n: n + 1 });
  await chrome.storage.session.set({ sid: n + 1 });
  return n + 1;
}

export async function note(step, ok, detail) {
  const { log = [] } = await chrome.storage.local.get("log");
  log.push({ t: new Date().toISOString(), session: await session(), step, ok, detail });
  await chrome.storage.local.set({ log: log.slice(-200) });
  return ok;
}

/** Chạy một bước, ghi kết quả; lỗi được ghi lại chứ không làm dừng các bước sau. */
async function step(name, fn, extra) {
  try {
    const { ok = true, value, ...detail } = await fn();
    await note(name, ok, { ...extra, ...detail });
    return value;
  } catch (e) {
    await note(name, false, { ...extra, error: errText(e), ...(e.shape && { shape: e.shape }) });
  }
}

export async function runPick(options) {
  const folder = await step("pick", async () => {
    const r = await pickFolder(options);
    return { ok: r.ids.length > 0, value: r.hasToken ? r.ids[0] : undefined, ids: r.ids.map(short), shape: r.shape, scope: r.scope, exchange: r.exchange };
  }, { options });
  if (!folder) return;

  const isFolder = await step("meta", async () => {
    const m = await drive.meta(folder);
    return { ok: m.mimeType === FOLDER, value: m.mimeType === FOLDER, mimeType: m.mimeType, ownedByMe: m.ownedByMe, isAppAuthorized: m.isAppAuthorized, sharedDrive: !!m.driveId, capabilities: m.capabilities };
  });
  if (isFolder === false) return;
  await chrome.storage.local.set({ folder, logFile: null });
  await drive.email().then((email) => email && chrome.storage.local.set({ email }), () => {});

  const inside = async (f, parent) => (f.parents ? f.parents.includes(parent) : (await drive.children(parent)).some((x) => x.id === f.id));
  const text = `Ghi thử lúc ${new Date().toISOString()} · tiếng Việt có dấu\n`;
  const file = await step("create", async () => {
    const f = await drive.create(`${NAME}.txt`, folder, text);
    return { ok: await inside(f, folder), value: f.id, id: short(f.id), parents: f.parents ? "có" : "không trả về" };
  });
  if (file) await step("read", async () => ({ ok: (await drive.read(file)) === text }));
  await step("sub", async () => {
    const d = await drive.mkdir(NAME, folder);
    const f = await drive.create("nhat-ky.json", d.id, "[]", "application/json");
    await chrome.storage.local.set({ logFile: f.id });
    return { ok: (await inside(d, folder)) && (await inside(f, d.id)) };
  });
  await step("old", async () => {
    const all = await drive.children(folder);
    const old = all.filter((f) => !f.appProperties?.k);
    return { ok: old.length > 0, seen: all.length, notOurs: old.length };
  });
}

let running;
/** Gia hạn token không cần bấm rồi ghi đè nhật ký trên Drive. */
export function runSilent(trigger) {
  return (running ??= (async () => {
    const { logFile, folder } = await chrome.storage.local.get(["logFile", "folder"]);
    if (!folder) return;
    await chrome.storage.session.remove(["token", "exp"]);
    await step("silent", async () => {
      const detail = await silentToken();
      const { log = [] } = await chrome.storage.local.get("log");
      if (logFile) await drive.update(logFile, JSON.stringify(log, null, 1));
      else await drive.create(`${NAME}-tu-dong.txt`, folder, new Date().toISOString());
      return detail;
    }, { trigger });
  })().finally(() => (running = undefined)));
}
