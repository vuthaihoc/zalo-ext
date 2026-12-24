import { closeDay, localDay, mayOpen, nextRun } from "../core/schedule.ts";
import { readSettings, type Only, type Reach, type RunKind, type Settings } from "../engine/types.ts";
import { loadNext, loadPlace, placeOf } from "../storage/place.ts";
import { limitOf, ZALO_URL, type Command, type Reply, type Target } from "../zalo/protocol.ts";
import { agreed, NOT_AGREED } from "./consent.ts";
import { openPage, openPlace, openZalo } from "./go.ts";
import { readReady, READY_KEYS } from "./ready.ts";
import { VERSION, type AllState, type Connected, type DailyState, type Held, type Job, type LastRun, type MoveState, type Opened, type Rules, type ToBackground, type ToOffscreen, type ToPages, type ToPanel } from "./messages.ts";

const ZALO_TABS = `${ZALO_URL}*`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

/** Tab Zalo mở từ trước khi cài hoặc cập nhật chưa có mã của ta; nạp luôn để người dùng không phải tải lại trang. */
chrome.runtime.onInstalled.addListener(async () => {
  // Menu chuột phải ở icon. Bản cũ để lại mục cùng tên nên phải xoá trước
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({ id: "version", title: `Phiên bản ${VERSION}`, contexts: ["action"], enabled: false }));
  for (const tab of await chrome.tabs.query({ url: ZALO_TABS })) {
    if (!tab.id || tab.discarded) continue;
    const target = { tabId: tab.id };
    await chrome.scripting.executeScript({ target, files: ["reader.js"], world: "MAIN" }).catch(() => {});
    await chrome.scripting.executeScript({ target, files: ["bridge.js"] }).catch(() => {});
  }
});

/** Phần chạy trong trang Zalo chỉ biết đã chọn nơi lưu nhờ placeName. Ai chọn thư mục từ trước bản 0.3 thì chưa có, phải tự ghi bù. */
void (async () => {
  if ((await chrome.storage.local.get("placeName")).placeName) return;
  const place = await loadPlace();
  if (place) await chrome.storage.local.set({ placeName: place.path });
  await chrome.storage.local.remove("folderName");
})().catch(console.error);

// ---- Nói chuyện với Zalo ----

async function ask(target: Target, cmd: Command, args: unknown): Promise<Reply> {
  const limit = sleep(limitOf(cmd) + 5000).then((): Reply => ({ ok: false, code: "silent", error: "Zalo không trả lời. Hãy mở tab Zalo lên rồi chạy lại." }));
  const call = target === "panel"
    ? chrome.runtime.sendMessage<ToPanel, Reply | undefined>({ to: "panel", cmd, args })
    : chrome.tabs.sendMessage<unknown, Reply | undefined>(target, { to: "zalo", cmd, args }, { frameId: 0 });
  return Promise.race([call.catch(() => undefined).then((r): Reply => r ?? { ok: false, code: "no-zalo", error: "Mất kết nối với Zalo. Trang Zalo đã đóng hoặc vừa tải lại." }), limit]);
}

/** Kết nối, và nhớ kết quả cho danh sách việc còn thiếu. Zalo chỉ đang đóng thì không đổi gì. */
async function connect(): Promise<Connected> {
  if (!(await agreed())) return NOT_AGREED;
  const c = await findZalo();
  // Trang đang tải cũng trả lời là chưa đăng nhập; chỉ chắc chắn khi Zalo đã chuyển sang trang đăng nhập
  const ok = c.ok || (c.code === "login" && (await signedOut()) ? false : null);
  if (ok !== null && (await chrome.storage.local.get("zaloOk")).zaloOk !== ok) await chrome.storage.local.set({ zaloOk: ok });
  return c;
}
/** Tìm nơi Zalo đang mở và đã đăng nhập. Tab bị Chrome cho ngủ thì đánh thức. */
async function findZalo(): Promise<Connected> {
  let reply: Reply = { ok: false, code: "no-zalo", error: "Zalo chưa mở. Hãy mở Zalo ở tab hoặc trong bảng này rồi chạy lại." };
  for (let i = 0; i < 10; i++) {
    const tabs = (await chrome.tabs.query({ url: ZALO_TABS })).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    if (i === 0) for (const t of tabs) if (t.discarded && t.id) await chrome.tabs.reload(t.id);
    for (const target of [...tabs.map((t) => t.id!), "panel" as const]) {
      const r = await ask(target, "account", {});
      if (r.ok) return { ok: true, value: { target, account: r.value as { id: string; name: string } } };
      if (r.code !== "no-zalo") reply = r; // lý do cụ thể hơn
    }
    if (reply.code !== "no-zalo" || !tabs.length) break;
    await sleep(1000); // tab có đó nhưng đang tải
  }
  if (reply.code === "no-zalo" && (await signedOut())) return { ok: false, code: "login", error: "Zalo chưa đăng nhập." };
  return reply;
}

const loaded = async (tabId: number) => { for (let i = 0; i < 60 && (await chrome.tabs.get(tabId)).status !== "complete"; i++) await sleep(500); };
const signedOut = async () => (await chrome.tabs.query({ url: "https://id.zalo.me/*" })).length > 0;

/** Tab Zalo dùng trong lượt đang chạy. opened: do ta mở nên xong thì đóng. Nằm trong storage.session vì service worker hay bị tắt */
interface ZaloTab { id: number; opened: boolean; windowId?: number }

/** Cho lượt tự chạy: Zalo chưa mở thì mở ở tab nền, và không để Chrome giải phóng tab giữa chừng. */
async function connectOrOpen(): Promise<Connected> {
  let c = await connect();
  let mine: ZaloTab | null = null;
  if (!c.ok && c.code === "no-zalo") {
    if ((await chrome.windows.getAll({ windowTypes: ["normal"] })).length) mine = { id: (await chrome.tabs.create({ url: ZALO_URL, active: false })).id!, opened: true };
    else { const w = await chrome.windows.create({ url: ZALO_URL, state: "minimized" }); mine = { id: w!.tabs![0]!.id!, opened: true, windowId: w!.id }; }
    await chrome.storage.session.set({ zaloTab: mine });
    await loaded(mine.id);
    for (const end = Date.now() + 60_000; ;) {
      c = await connect();
      // Trang tải chậm cũng trả lời là chưa đăng nhập; chỉ chắc chắn khi Zalo đã chuyển sang trang đăng nhập
      if (c.ok || Date.now() > end || (c.code === "login" && (await signedOut()))) break;
      await sleep(2000);
    }
  }
  if (c.ok && typeof c.value.target === "number") {
    const id = c.value.target;
    await chrome.tabs.update(id, { autoDiscardable: false });
    if (id !== mine?.id) await chrome.storage.session.set({ zaloTab: { id, opened: false } satisfies ZaloTab });
  }
  return c;
}

/** Đóng tab ta đã mở, trừ khi người dùng đang xem nó. */
async function releaseZalo() {
  const { zaloTab } = await chrome.storage.session.get<{ zaloTab?: ZaloTab }>("zaloTab");
  if (!zaloTab) return;
  await chrome.storage.session.remove("zaloTab");
  const tab = await chrome.tabs.get(zaloTab.id).catch(() => null);
  if (!tab) return;
  if (!tab.url?.startsWith(ZALO_URL) && !tab.pendingUrl?.startsWith(ZALO_URL)) return; // người dùng đã đi sang trang khác
  const hidden = zaloTab.windowId ? (await chrome.windows.get(zaloTab.windowId)).state === "minimized" : !tab.active;
  if (zaloTab.opened && hidden) await chrome.tabs.remove(zaloTab.id);
  else await chrome.tabs.update(zaloTab.id, { autoDiscardable: true });
}

/** Người dùng đã xem tới tab hoặc cửa sổ ta mở thì từ đó nó là của họ, không tự đóng nữa. */
const keepZalo = async (mine: (z: ZaloTab) => boolean) => {
  const { zaloTab } = await chrome.storage.session.get<{ zaloTab?: ZaloTab }>("zaloTab");
  if (zaloTab?.opened && mine(zaloTab)) await chrome.storage.session.set({ zaloTab: { ...zaloTab, opened: false } });
};
chrome.tabs.onActivated.addListener(({ tabId }) => void keepZalo((z) => !z.windowId && z.id === tabId));
chrome.windows.onFocusChanged.addListener((id) => void keepZalo((z) => z.windowId === id));

/** Mở một cuộc trò chuyện ở nơi Zalo đang chạy; chưa mở ở đâu thì mở tab mới. */
async function open(accountId: string, key: string): Promise<Opened> {
  let c = await connect();
  if (!c.ok && c.code === "no-zalo") {
    await loaded((await chrome.tabs.create({ url: ZALO_URL })).id!);
    c = await connect();
  }
  if (!c.ok) return c;
  const { target, account } = c.value;
  if (account.id !== accountId) return { ok: false, code: "account", error: `Zalo đang đăng nhập tài khoản khác (${account.name}).` };
  if (target !== "panel") {
    const tab = await chrome.tabs.update(target, { active: true });
    if (tab) await chrome.windows.update(tab.windowId, { focused: true });
  }
  const r = await ask(target, "open", { accountId, key });
  return r.ok ? { ok: true, value: target } : r;
}

// ---- Icon trên thanh công cụ ----

/** Lượt gần nhất hỏng, hoặc đang giữ tạm vì chưa ghi được. Service worker thức dậy lần sau thì tính lại. */
let trouble = false;
let painting: Promise<unknown> = Promise.resolve();
/** Chấm đỏ: tự động backup còn thiếu gì đó, mục Backup nói rõ. Dấu …: đang chạy. Dấu !: lượt vừa rồi có lỗi. */
const paint = (t = trouble) => {
  trouble = t;
  return (painting = painting.catch(() => {}).then(draw));
};
async function draw() {
  const { dot, set, daily, agreed } = await readReady(), { job } = await chrome.storage.session.get("job"), tail = dot ? "-dot" : "";
  await chrome.action.setIcon({ path: { 16: `icons/icon-16${tail}.png`, 32: `icons/icon-32${tail}.png` } });
  await chrome.action.setTitle({ title: !dot ? "Mở ZaloKeep Pro" : !agreed ? "ZaloKeep Pro: cần bạn đồng ý trước khi bắt đầu. Bấm để xem" : set ? "ZaloKeep Pro: lượt tự động backup gần nhất bị lỗi. Bấm để xem" : "ZaloKeep Pro: tự động backup chưa sẵn sàng. Bấm để xem còn thiếu gì" });
  await chrome.action.setBadgeText({ text: job ? "…" : trouble && !dot ? "!" : "" });
  // Vừa đủ hết mà bảng bên cạnh và trang Cài đặt đều đóng thì người dùng không thấy tick xanh, nên báo ra ngoài
  const { autoReady } = await chrome.storage.local.get<{ autoReady?: boolean }>("autoReady");
  if (autoReady === set) return;
  await chrome.storage.local.set({ autoReady: set });
  if (set && autoReady === false && !(await pages()).some((p) => /\/(panel|settings)\.html/.test(p.documentUrl ?? ""))) tell("✓ Tự động backup đã sẵn sàng", daily?.next ? `Lần tới: ${new Date(daily.next).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}.` : "Từ giờ tin mới được lưu theo lịch.", "backup");
}
const repaint = () => void paint().catch(console.error);
chrome.storage.local.onChanged.addListener((c) => { if (READY_KEYS.some((k) => k in c)) repaint(); });
// Quyền kết nối tới kho S3
chrome.permissions.onAdded.addListener(repaint);
chrome.permissions.onRemoved.addListener(repaint);

// ---- Lượt backup chạy trong offscreen document ----

const hasOffscreen = async () => (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT" as chrome.runtime.ContextType] })).length > 0;
const toOffscreen = (m: ToOffscreen) => chrome.runtime.sendMessage(m);
const setJob = (job: Job | null) => (job ? chrome.storage.session.set({ job }) : chrome.storage.session.remove("job"));

let starting: Promise<unknown> | null = null;
/** Mỗi lúc chỉ một lượt, dù là backup hay chuyển kho */
const lock = (fn: () => Promise<unknown>) => (starting ??= fn().finally(() => { starting = null; }));
async function busy() {
  if (!(await hasOffscreen())) return false;
  if ((await chrome.storage.session.get("job")).job) return true;
  await chrome.offscreen.closeDocument().catch(() => {}); // sót lại từ lượt trước
  return false;
}
async function launch(job: Job, message: ToOffscreen) {
  await setJob(job);
  await paint(false);
  await chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["BLOBS" as chrome.offscreen.Reason], justification: "Tải ảnh và ghi file backup vào thư mục đã chọn" });
  await toOffscreen(message);
}

async function start(kind: RunKind, only?: Only, reach?: Reach) {
  if (!(await agreed()) || (await busy())) return;
  const { settings, rules, daily } = await chrome.storage.local.get<{ settings?: unknown; rules?: Rules; daily?: DailyState }>(["settings", "rules", "daily"]);
  const startedAt = Date.now(), all = readSettings(settings);
  if (kind === "daily") {
    // Ghi trước khi chạy, để lượt bị ngắt đột ngột cũng tính là một lần thử
    const day = localDay(startedAt), n = daily?.tries?.day === day ? daily.tries.n : 0;
    await change({ tries: { day, n: n + 1, at: startedAt } });
  }
  if (kind === "all" && reach && !only) await chrome.storage.local.set({ all: { reach, startedAt, done: 0, total: 0, complete: false } satisfies AllState });
  await launch({ kind, only, startedAt, progress: null }, { to: "offscreen", type: "start", kind, only, reach, settings: all, rules: rules ?? {}, closed: daily?.closed ?? {}, repeat: kind === "daily" && all.daily.every > 0 && daily?.doneOn === localDay(startedAt), version: VERSION });
}
const begin = (kind: RunKind, only?: Only, reach?: Reach) => lock(() => start(kind, only, reach));

async function finished(run: LastRun, held: Held | null) {
  await chrome.storage.local.set({ lastRun: run, held });
  if (run.kind === "daily") await finishedDaily(run);
  if (run.kind === "all" && !run.only && run.outcome === "done") {
    const { all } = await chrome.storage.local.get<{ all?: AllState }>("all");
    if (all) await chrome.storage.local.set({ all: { ...all, done: all.total, complete: true } });
  }
  await wrapUp(run.outcome === "failed" || !!held);
}
async function wrapUp(trouble: boolean) {
  await setJob(null);
  await paint(trouble);
  await chrome.offscreen.closeDocument().catch(() => {});
  await releaseZalo().catch(console.error);
  if (starting) await starting;
  await plan();
}

// ---- Chuyển kho ----

async function startMove() {
  if (await busy()) return;
  const [home, next] = [await loadPlace(), await loadNext()], startedAt = Date.now();
  if (!home || !next) return;
  await chrome.storage.local.set({ move: { from: home.label, to: placeOf(next).label, startedAt, report: null } satisfies MoveState });
  await launch({ kind: "move", startedAt, progress: null }, { to: "offscreen", type: "move", log: readSettings((await chrome.storage.local.get("settings")).settings).log, version: VERSION });
}

async function moved({ report, place }: Extract<ToBackground, { type: "moved" }>) {
  const { move } = await chrome.storage.local.get<{ move?: MoveState }>("move");
  if (move) await chrome.storage.local.set({ move: { ...move, report } satisfies MoveState });
  if (place) await chrome.storage.local.set({ placeName: place.name, folderAlways: place.always });
  // Chép lâu thì người dùng đã sang việc khác
  if (move && report.outcome !== "stopped" && Date.now() - move.startedAt > 60_000) tell(place ? "Đã chuyển xong bản backup" : "Chưa chuyển xong bản backup", place ? `Từ giờ ZaloKeep Pro lưu vào ${move.to}.` : report.error?.message ?? "Có file chưa chép được. Bấm để xem.", "settings");
  await wrapUp(!place && report.outcome !== "stopped");
}

/** Nhớ backup tất cả đã tới cuộc thứ mấy, để tắt Chrome giữa chừng vẫn biết là còn dở. */
async function keepPlace(job: Job) {
  if (job.kind !== "all" || job.only || !job.progress) return;
  const { all } = await chrome.storage.local.get<{ all?: AllState }>("all");
  if (all && (all.done !== job.progress.done || all.total !== job.progress.total)) await chrome.storage.local.set({ all: { ...all, done: job.progress.done, total: job.progress.total } });
}

/** Lượt chạy bị ngắt đột ngột thì trạng thái "đang chạy" còn sót lại; dọn khi mở giao diện và khi service worker khởi động. */
async function sync() {
  if (starting) await starting;
  if (!(await hasOffscreen())) { await setJob(null); await releaseZalo().catch(console.error); }
  if ((await chrome.storage.session.get("job")).job) return;
  await paint(!!(await chrome.storage.local.get<{ held?: Held | null }>("held")).held);
}

// ---- Tự động backup ----

const ALARM = "daily";
let writing: Promise<unknown> = Promise.resolve();
/** Xếp hàng, vì tính lịch và bắt đầu chạy có thể ghi cùng lúc */
const change = (part: Partial<DailyState>) => (writing = writing.catch(() => {}).then(async () => {
  const { daily } = await chrome.storage.local.get<{ daily?: DailyState }>("daily");
  await chrome.storage.local.set({ daily: { ...daily, ...part } });
}));
const dailySettings = async (): Promise<Settings["daily"]> => readSettings((await chrome.storage.local.get("settings")).settings).daily;

/** Tính lại lần chạy kế tiếp. Gọi bao nhiêu lần cũng được: mỗi lần service worker thức dậy, đổi cài đặt, hay chạy xong. */
async function plan() {
  if (starting || (await chrome.storage.session.get("job")).job) return; // chạy xong sẽ tính lại
  const { on, time, every } = await dailySettings();
  if (!on || !(await agreed())) { await chrome.alarms.clear(ALARM); return void (await change({ next: undefined, problem: undefined })); }
  const { daily } = await chrome.storage.local.get<{ daily?: DailyState }>("daily");
  const { at, due, from } = nextRun(Date.now(), time, daily ?? {}, every);
  const alarm = await chrome.alarms.get(ALARM);
  // Đang chờ chạy bù thì giữ hẹn cũ, nếu không mỗi lần thức dậy lại lùi thêm hai phút
  if (alarm && alarm.scheduledTime > Date.now() && (alarm.scheduledTime === at || (due && alarm.scheduledTime >= from && alarm.scheduledTime < at))) return;
  await chrome.alarms.create(ALARM, { when: at });
  await change({ next: at });
}

async function finishedDaily(run: LastRun) {
  const today = localDay(Date.parse(run.startedAt)); // không lấy lúc xong: chạy qua nửa đêm thì hôm sau sẽ bị bỏ
  const { daily } = await chrome.storage.local.get<{ daily?: DailyState }>("daily");
  const { notifyDone } = await dailySettings();
  if (run.outcome === "failed") {
    await change({ problem: run.error?.message, told: today });
    if (daily?.told !== today) tell("Tự động backup chưa chạy được", run.error?.message ?? "", run.error && ["no-zalo", "login", "silent"].includes(run.error.code) ? "zalo" : "settings");
    return;
  }
  // Bấm Dừng thì hôm nay thôi, nhưng ngày cũ chưa được coi là đã chốt
  const complete = run.outcome === "done" && !run.errors.length;
  const id = run.account.id, before = daily?.ran?.[id];
  // Lượt sau trong cùng một ngày không chốt thêm gì, để đoạn nào cũng được đọc ở hai ngày khác nhau
  await change({ doneOn: today, problem: undefined, ...(run.held && { told: today }), ...(complete && before !== run.day && { closed: { ...daily?.closed, [id]: closeDay(run.day, before) }, ran: { ...daily?.ran, [id]: run.day } }) });
  if (run.held) { if (daily?.told !== today) tell("Chưa ghi được vào nơi lưu backup", `${run.held} Tin và ảnh đang được giữ tạm. Bấm để xử lý.`, "settings"); }
  else if (notifyDone && run.outcome === "done" && (run.totals.newMessages || run.totals.images || run.totals.files)) tell("Đã backup Zalo", `${run.totals.newMessages} tin mới, ${run.totals.images} ảnh, ${run.totals.files} tệp.`, "settings");
}

/** Bấm vào thông báo thì mở đúng nơi cần xử lý. */
const tell = (title: string, message: string, go: "zalo" | "settings" | "backup") => void chrome.notifications.create(`khochat-${go}`, { type: "basic", iconUrl: chrome.runtime.getURL("icons/icon-128.png"), title, message });
chrome.notifications.onClicked.addListener(async (id) => {
  void chrome.notifications.clear(id);
  await (id === "khochat-settings" ? openPlace() : id === "khochat-backup" ? openPage("backup") : openZalo());
});

async function fire() {
  const { on, every } = await dailySettings();
  if (!on || !(await agreed())) return;
  await ready;
  const { daily } = await chrome.storage.local.get<{ daily?: DailyState }>("daily"), now = Date.now(), day = localDay(now);
  if (every && !mayOpen(now, daily ?? {})) {
    const c = await connect();
    // Zalo đang đóng: bỏ qua lượt này, không tính là lỗi
    if (!c.ok && c.code === "no-zalo") { await change({ tries: { day, n: daily?.tries?.day === day ? daily.tries.n : 0, at: now } }); return plan(); }
  }
  await begin("daily");
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) void fire().catch(console.error); });
chrome.runtime.onStartup.addListener(() => {}); // chỉ để Chrome đánh thức service worker khi mở máy
chrome.storage.local.onChanged.addListener((c) => { if (c.settings || c.agreed) void plan(); });
/** Mỗi lần thức dậy: dọn lượt bị ngắt rồi tính lại lịch. Lượt mới phải đợi xong việc này, nếu không sẽ bị dọn nhầm. */
const ready = sync().then(plan).catch(console.error);

// ---- Quyền ghi lâu dài ----

const pages = () => chrome.runtime.getContexts({ contextTypes: ["TAB", "SIDE_PANEL"] as chrome.runtime.ContextType[] });
const writable = async () => { const place = await loadPlace(); return place ? (await place.allowed()) === "granted" : null; };

/** Chrome không nói đã cho phép "lần này" hay "mỗi lần". Còn quyền khi không trang nào mở nghĩa là "mỗi lần". */
async function probe() {
  await sleep(3000);
  if ((await pages()).length) return;
  const ok = await writable();
  if (ok !== null) await chrome.storage.local.set({ folderAlways: ok });
}

async function reopen() {
  void chrome.runtime.sendMessage<ToPages>({ to: "pages", type: "close" }).catch(() => {});
  // Trang có thể đã tự đóng trước, khi đó Chrome báo không có tab này
  // Khung xem tin cũ nằm trong tab Zalo cũng tính là một trang; nó tự gỡ, không được đóng cả tab Zalo
  for (const { tabId, frameId } of await pages()) if (tabId >= 0 && frameId === 0) await chrome.tabs.remove(tabId).catch(() => {});
  // Chrome thu quyền khi trang cuối cùng đóng hẳn, có thể chậm vài giây
  let ok = await writable();
  for (let i = 0; i < 20 && (ok || (await pages()).length); i++) { await sleep(500); ok = await writable(); }
  if (ok !== null) await chrome.storage.local.set({ folderAlways: ok });
  await openPage(ok ? "backup" : "place"); // được rồi thì cho thấy tick xanh
}

chrome.runtime.onMessage.addListener((m: ToBackground, sender, reply) => {
  if (m?.to !== "bg" || !sender.url?.startsWith(chrome.runtime.getURL(""))) return; // chỉ nghe trang của mình, không nghe phần chạy trong trang Zalo
  const run = (): Promise<unknown> => {
    switch (m.type) {
      case "start": return ready.then(() => begin(m.kind, m.only, m.reach));
      case "move": return ready.then(() => lock(startMove));
      case "moved": return moved(m);
      case "stop": case "skip": return toOffscreen({ to: "offscreen", type: m.type });
      case "sync": return sync().then(plan);
      case "connect": return m.wake ? connectOrOpen() : connect();
      case "closing": return probe();
      case "reopen": return reopen();
      case "zalo": return ask(m.target, m.cmd, m.args);
      case "open": return open(m.accountId, m.key);
      case "progress": return setJob(m.job).then(() => keepPlace(m.job));
      case "finished": return finished(m.run, m.held);
    }
  };
  run().then((v) => reply(v ?? null), (e) => { console.error(e); reply(null); });
  return true;
});
