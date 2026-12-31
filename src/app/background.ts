import { faceOf } from "../core/face.ts";
import { closeDay, copyAfterRun, copySince, localDay, mayOpen, miss, nextCopy, nextRun } from "../core/schedule.ts";
import type { ShiftReport } from "../engine/shift.ts";
import { isQuiet, readSettings, type Only, type Reach, type RunKind, type Settings } from "../engine/types.ts";
import { answerToken } from "../storage/google.ts";
import { loadCopy, loadHomes, loadPlace, placeOf } from "../storage/place.ts";
import type { HiddenState } from "./hidden.ts";
import { limitOf, ZALO_URL, type Command, type FromZalo, type Reply, type Target } from "../zalo/protocol.ts";
import { agreed, NOT_AGREED } from "./consent.ts";
import { openPage, openPlace, openZalo } from "./go.ts";
import { isLive, LIVE_PORT, STAY_PORT, Watcher, type Around, type LiveState } from "./live.ts";
import { readReady, READY_KEYS } from "./ready.ts";
import { VERSION, type AllState, type CleanedState, type Connected, type Copying, type CopyState, type DailyState, type Held, type Job, type LastRun, type LiveReply, type MoveState, type Opened, type Rules, type ToBackground, type ToOffscreen, type ToPages, type ToPanel, type Wording, type WordsState } from "./messages.ts";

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
  const call = target === "hidden"
    ? toOffscreen<Reply | undefined>({ to: "offscreen", type: "zalo-ask", cmd, args })
    : target === "panel"
    ? chrome.runtime.sendMessage<ToPanel, Reply | undefined>({ to: "panel", cmd, args })
    : chrome.tabs.sendMessage<unknown, Reply | undefined>(target, { to: "zalo", cmd, args }, { frameId: 0 });
  return Promise.race([call.catch(() => undefined).then((r): Reply => r ?? { ok: false, code: "no-zalo", error: "Mất kết nối với Zalo. Trang Zalo đã đóng hoặc vừa tải lại." }), limit]);
}

/** Kết nối, và nhớ kết quả cho danh sách việc còn thiếu. Zalo chỉ đang đóng thì không đổi gì. */
async function connect(tries?: number, wake?: boolean, hidden?: boolean): Promise<Connected> {
  if (!(await agreed())) return NOT_AGREED;
  const c = await findZalo(tries, wake, hidden);
  // Trang đang tải cũng trả lời là chưa đăng nhập; chỉ chắc chắn khi Zalo đã chuyển sang trang đăng nhập
  const ok = c.ok || (c.code === "login" && (await signedOut()) ? false : null);
  if (ok !== null && (await chrome.storage.local.get("zaloOk")).zaloOk !== ok) await chrome.storage.local.set({ zaloOk: ok });
  return c;
}
/** Tìm nơi Zalo đang mở và đã đăng nhập. Tab bị Chrome cho ngủ thì đánh thức. hidden: tính cả Zalo ẩn, chỉ dành cho lượt tự động. */
async function findZalo(tries = 10, wake = true, hidden = false): Promise<Connected> {
  let reply: Reply = { ok: false, code: "no-zalo", error: "Zalo chưa mở. Hãy mở Zalo ở tab hoặc trong bảng này rồi chạy lại." };
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(1000); // tab có đó nhưng đang tải
    const tabs = (await chrome.tabs.query({ url: ZALO_TABS })).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    if (i === 0 && wake) for (const t of tabs) if (t.discarded && t.id) await chrome.tabs.reload(t.id);
    for (const target of [...tabs.map((t) => t.id!), "panel" as const, ...(hidden ? ["hidden" as const] : [])]) {
      const r = await ask(target, "account", {});
      if (r.ok) return { ok: true, value: { target, account: r.value as { id: string; name: string } } };
      if (r.code !== "no-zalo") reply = r; // lý do cụ thể hơn
    }
    if (reply.code !== "no-zalo" || !tabs.length) break;
  }
  if (reply.code === "no-zalo" && (await signedOut())) return { ok: false, code: "login", error: "Zalo chưa đăng nhập." };
  return reply;
}

const loaded = async (tabId: number) => { for (let i = 0; i < 60 && (await chrome.tabs.get(tabId)).status !== "complete"; i++) await sleep(500); };
const signedOut = async () => (await chrome.tabs.query({ url: "https://id.zalo.me/*" })).length > 0 || (await hiddenState()) === "out";
const hiddenState = async (): Promise<HiddenState> => ((await hasOffscreen()) ? toOffscreen<HiddenState>({ to: "offscreen", type: "zalo-state" }).catch(() => "none" as const) : "none");

/** Tab Zalo dùng trong lượt đang chạy. opened: do ta mở nên xong thì đóng. Nằm trong storage.session vì service worker hay bị tắt */
interface ZaloTab { id: number; opened: boolean; windowId?: number }

/** Zalo vừa mở: đợi nó tải xong. */
async function connectSoon(limit = 60_000, hidden = false): Promise<Connected> {
  for (const end = Date.now() + limit; ;) {
    const c = await connect(undefined, undefined, hidden);
    // Trang tải chậm cũng trả lời là chưa đăng nhập; chỉ chắc chắn khi Zalo đã chuyển sang trang đăng nhập
    if (c.ok || Date.now() > end || (c.code === "login" && (await signedOut())) || (hidden && (await hiddenState()) === "dead")) return c;
    await sleep(2000);
  }
}

// Zalo chỉ nhận tin ở một nơi mỗi lúc, nên người dùng vừa mở Zalo là Zalo ẩn phải đóng ngay, trước khi trang của họ kịp chạy
const intrude = (_: number, change: { status?: string }, tab: chrome.tabs.Tab) => { if (change.status === "loading" && tab.url?.startsWith(ZALO_URL)) void leaveHidden(); };
let beat: ReturnType<typeof setInterval> | undefined;
function unguard() { clearInterval(beat); chrome.tabs.onUpdated.removeListener(intrude); }
async function leaveHidden() {
  unguard();
  if (await hasOffscreen()) await toOffscreen({ to: "offscreen", type: "zalo-close" }).catch(() => {});
}
/** Mở Zalo ẩn trong trang ngầm, xem hidden.ts. Không vào được thì đóng lại, và nói rõ là do chưa đăng nhập hay do thứ khác. */
async function openHidden(): Promise<Connected> {
  unguard();
  chrome.tabs.onUpdated.addListener(intrude); // chỉ nghe trong lúc này, vì nghe suốt thì trang nào tải cũng đánh thức service worker
  beat = setInterval(() => void running().then((on) => { if (!on) void leaveHidden(); }), 20_000); // giữ service worker thức để nghe
  await toOffscreen({ to: "offscreen", type: "zalo-open" });
  const c = await connectSoon(45_000, true);
  if (c.ok) return c;
  const out = c.code === "login" && (await signedOut());
  await leaveHidden();
  return out ? c : { ok: false, code: "no-zalo", error: "Chưa vào được Zalo. Hãy mở Zalo rồi chạy lại." };
}

/** Cho lượt tự chạy: Zalo chưa mở thì mở ẩn, không được thì mở ở tab nền. */
async function connectOrOpen({ hidden, tab }: { hidden?: boolean; tab?: boolean }): Promise<Connected> {
  let c = await connect();
  let mine: ZaloTab | null = null;
  const closed = () => !c.ok && c.code === "no-zalo";
  // Có tab Zalo mà không trả lời thì đừng mở thêm một Zalo nữa cạnh nó
  if (hidden && closed() && !(await chrome.tabs.query({ url: ZALO_TABS })).length) c = await openHidden();
  if (tab && closed()) {
    if ((await chrome.windows.getAll({ windowTypes: ["normal"] })).length) mine = { id: (await chrome.tabs.create({ url: ZALO_URL, active: false })).id!, opened: true };
    else { const w = await chrome.windows.create({ url: ZALO_URL, state: "minimized" }); mine = { id: w!.tabs![0]!.id!, opened: true, windowId: w!.id }; }
    await chrome.storage.session.set({ zaloTab: mine });
    await loaded(mine.id);
    c = await connectSoon();
  }
  return hold(c, mine);
}
/** Không để Chrome giải phóng tab Zalo giữa lượt. */
async function hold(c: Connected, mine: ZaloTab | null = null): Promise<Connected> {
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
  if (typeof target === "number") {
    const tab = await chrome.tabs.update(target, { active: true });
    if (tab) await chrome.windows.update(tab.windowId, { focused: true });
  }
  const r = await ask(target, "open", { accountId, key });
  return r.ok ? { ok: true, value: target } : r;
}

// ---- Icon trên thanh công cụ ----

/** Lượt gần nhất hỏng, hoặc đang giữ tạm vì chưa ghi được. Service worker thức dậy lần sau thì tính lại. */
let trouble = false;
/** Live mode đang chạy trôi chảy */
let eye = false;
const FACE_ALARM = "face";
let painting: Promise<unknown> = Promise.resolve();
/** Chấm đỏ: tự động backup còn thiếu gì đó, mục Backup nói rõ. Dấu xanh: vừa backup xong. Con mắt: đang theo dõi Zalo và lưu tin mới. Dấu …: đang chạy. Dấu ! đỏ: lượt vừa rồi có lỗi. Dấu ! cam: tới lượt mà chưa vào được Zalo. 2h, 20p: còn bao lâu tới lượt sau. */
const paint = (t = trouble) => {
  trouble = t;
  return (painting = painting.catch(() => {}).then(draw));
};
async function draw() {
  const { dot, set, daily, agreed } = await readReady(), { job } = await chrome.storage.session.get("job"), { lastRun } = await chrome.storage.local.get<{ lastRun?: LastRun }>("lastRun");
  const okAt = lastRun?.outcome === "done" && !lastRun.errors.length ? Date.parse(lastRun.finishedAt) : undefined, clock = (at: number) => new Date(at).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
  const { icon, badge, waiting, until } = faceOf({ now: Date.now(), job: !!job, dot, trouble, auto: set, watching: eye, missed: !!daily?.missed, next: daily?.next, okAt });
  await chrome.action.setIcon({ path: { 16: `icons/icon-16${icon}.png`, 32: `icons/icon-32${icon}.png` } });
  await chrome.action.setTitle({ title: dot ? (!agreed ? "ZaloKeep Pro: cần bạn đồng ý trước khi bắt đầu. Bấm để xem" : set ? "ZaloKeep Pro: lượt tự động backup gần nhất bị lỗi. Bấm để xem" : "ZaloKeep Pro: tự động backup chưa sẵn sàng. Bấm để xem còn thiếu gì") : waiting ? `ZaloKeep Pro: chưa backup được từ ${clock(daily!.missed!)} vì chưa vào được Zalo. Mở Zalo là tự backup ngay` : icon === "-eye" ? `ZaloKeep Pro: đang theo dõi Zalo, tin mới tự được lưu${set && daily?.next ? `. Lần tự động backup tới ${clock(daily.next)}` : ""}` : until && daily?.next ? `ZaloKeep Pro: ${icon ? "vừa backup xong. L" : "l"}ần tự động backup tới ${clock(daily.next)}` : "Mở ZaloKeep Pro" });
  await chrome.action.setBadgeBackgroundColor({ color: waiting ? "#a85400" : badge === "!" ? "#c62828" : "#0b6355" });
  await chrome.action.setBadgeText({ text: badge });
  await (until ? chrome.alarms.create(FACE_ALARM, { when: until }) : chrome.alarms.clear(FACE_ALARM));
  // Vừa đủ hết mà bảng bên cạnh và trang Cài đặt đều đóng thì người dùng không thấy tick xanh, nên báo ra ngoài
  const { autoReady } = await chrome.storage.local.get<{ autoReady?: boolean }>("autoReady");
  if (autoReady === set) return;
  await chrome.storage.local.set({ autoReady: set });
  if (set && autoReady === false && !(await pages()).some((p) => /\/(panel|settings)\.html/.test(p.documentUrl ?? ""))) tell("✓ Tự động backup đã sẵn sàng", daily?.next ? `Lần tới: ${clock(daily.next)}.` : "Từ giờ tin mới được lưu theo lịch.", "backup");
}
const repaint = () => void paint().catch(console.error);
// Hết giờ của dấu xanh, hoặc tới lúc đổi số đếm ngược. Đợi ready vì nó mới biết có gì đang giữ tạm không
chrome.alarms.onAlarm.addListener((a) => { if (a.name === FACE_ALARM) void ready.then(repaint); });
chrome.storage.local.onChanged.addListener((c) => { if (READY_KEYS.some((k) => k in c)) repaint(); });
// Quyền kết nối tới kho S3
chrome.permissions.onAdded.addListener(repaint);
chrome.permissions.onRemoved.addListener(repaint);

// ---- Lượt backup chạy trong offscreen document ----

const hasOffscreen = async () => (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT" as chrome.runtime.ContextType] })).length > 0;
const toOffscreen = <T = unknown>(m: ToOffscreen) => chrome.runtime.sendMessage<ToOffscreen, T>(m);
/** Mở và đóng trang ẩn thì xếp hàng: Chrome chỉ cho có một, và Live mode với lượt backup dùng chung nó */
let door: Promise<unknown> = Promise.resolve();
const atDoor = <T>(fn: () => Promise<T>): Promise<T> => { const p = door.catch(() => {}).then(fn); door = p; return p; };
const openOffscreen = () => atDoor(async () => {
  if (!(await hasOffscreen())) await chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["BLOBS", "IFRAME_SCRIPTING"] as chrome.offscreen.Reason[], justification: "Tải ảnh, ghi file backup vào nơi đã chọn, và chạy Zalo Web ẩn cho lượt tự động khi Zalo đang đóng" });
});
/** Đóng khi không còn ai cần tới. Gói live còn dở thì cho nó dừng và ghi nốt nhật ký trước */
const closeOffscreen = () => atDoor(async () => {
  const needed = async () => watching || !!(await jobNow()) || !!(await copyingNow()) || !!(await wordingNow());
  if (!(await hasOffscreen()) || (await needed())) return;
  await toOffscreen({ to: "offscreen", type: "rest" }).catch(() => {});
  if (!(await needed())) await chrome.offscreen.closeDocument().catch(() => {});
});
const jobNow = async () => (await chrome.storage.session.get<{ job?: Job }>("job")).job;
/** Trang ẩn mở chưa chắc là có lượt đang chạy, vì Live mode cũng giữ nó mở */
const running = async () => (await hasOffscreen()) && !!(await toOffscreen({ to: "offscreen", type: "running" }).catch(() => false));
const setJob = (job: Job | null) => (job ? chrome.storage.session.set({ job }) : chrome.storage.session.remove("job"));

let starting: Promise<unknown> | null = null;
/** Mỗi lúc chỉ một lượt, dù là backup hay chép giữa các nơi lưu */
const lock = (fn: () => Promise<unknown>) => (starting ??= fn().finally(() => { starting = null; }));
const busy = async () => !!(await jobNow()) && (await running());
async function launch(job: Job, message: ToOffscreen) {
  await setJob(job);
  await paint(false);
  await openOffscreen();
  await toOffscreen(message);
}

async function start(kind: RunKind, only?: Only, reach?: Reach) {
  if (!(await agreed()) || (await busy())) return;
  const { settings, rules, daily } = await chrome.storage.local.get<{ settings?: unknown; rules?: Rules; daily?: DailyState }>(["settings", "rules", "daily"]);
  const startedAt = Date.now(), all = readSettings(settings), tab = kind === "daily" && (!all.daily.every || mayOpen(startedAt, daily ?? {}));
  if (kind === "daily") {
    // Ghi trước khi chạy, để lượt bị ngắt đột ngột cũng tính là một lần thử
    const day = localDay(startedAt), n = daily?.tries?.day === day ? daily.tries.n : 0;
    await change({ tries: { day, n: n + 1, at: startedAt } });
  }
  if (kind === "all" && reach && !only) await chrome.storage.local.set({ all: { reach, startedAt, done: 0, total: 0, complete: false } satisfies AllState });
  await launch({ kind, only, startedAt, progress: null }, { to: "offscreen", type: "start", kind, only, reach, settings: all, rules: rules ?? {}, closed: daily?.closed ?? {}, repeat: kind === "daily" && all.daily.every > 0 && daily?.doneOn === localDay(startedAt), tab, version: VERSION });
}
const begin = (kind: RunKind, only?: Only, reach?: Reach) => lock(() => start(kind, only, reach));

async function finished(run: LastRun, held: Held | null) {
  if (run.kind === "daily" && run.outcome === "failed" && run.error?.code === "no-zalo" && (await lapse(Date.parse(run.startedAt)))) {
    await chrome.storage.local.set({ held });
    return wrapUp(!!held);
  }
  await chrome.storage.local.set({ lastRun: run, held });
  if (run.kind === "daily") await finishedDaily(run);
  else if (run.outcome === "done" && !run.only) await change({ missed: undefined }); // người dùng đã tự bấm backup
  if (run.kind === "all" && !run.only && run.outcome === "done") {
    const { all } = await chrome.storage.local.get<{ all?: AllState }>("all");
    if (all) await chrome.storage.local.set({ all: { ...all, done: all.total, complete: true } });
  }
  await wrapUp(run.outcome === "failed" || !!held);
  if (run.outcome !== "failed" && !held && copyAfterRun(Date.now(), (await copyState()) ?? {})) await startCopy();
}
async function wrapUp(trouble: boolean) {
  unguard();
  await setJob(null);
  await paint(trouble);
  await closeOffscreen();
  await releaseZalo().catch(console.error);
  if (starting) await starting;
  await plan();
  await planCopy();
}

// ---- Chép giữa các nơi lưu, đổi vai trò ----

async function startMove(anyway?: true) {
  if (await busy()) return false;
  const { list, main, plan: todo } = await loadHomes(), of = (id: string) => list.find((c) => c.id === id) ?? null, startedAt = Date.now();
  const to = todo && of(todo.to), from = todo && ("from" in todo ? of(todo.from) : main);
  if (!todo || !to || !from) return false;
  await haltCopy(); // nó đang đọc và ghi đúng những nơi này
  await chrome.storage.local.set({ move: { do: todo.do, from: placeOf(from.spot).label, to: placeOf(to.spot).label, startedAt, report: null, ...(todo.do === "main" && todo.old === "leave" && { leave: true }), ...(from.spot.seal && !to.spot.seal && { open: true }) } satisfies MoveState });
  await launch({ kind: "move", startedAt, progress: null }, { to: "offscreen", type: "move", anyway, log: readSettings((await chrome.storage.local.get("settings")).settings).log, version: VERSION });
  return true;
}

/** Vai trò vừa đổi: tình trạng của bản sao cũ hết đúng, và mọi trang phải đọc lại nơi lưu */
async function newRoles(main: boolean) {
  const now = await loadHomes();
  if (now.copy) await chrome.storage.local.set({ copy: { at: Date.now() } satisfies CopyState }); else await chrome.storage.local.remove("copy");
  await chrome.storage.local.set({ placeAt: Date.now(), ...(main && now.main && { placeName: placeOf(now.main.spot).path, folderAlways: now.main.spot.kind === "local" ? null : true }) });
}

const DONE: Record<MoveState["do"], [good: string, bad: string]> = {
  send: ["Đã chép xong", "Chưa chép xong"], main: ["Đã đổi kho chính", "Chưa đổi được kho chính"], swap: ["Đã đổi kho chính", "Chưa đổi được kho chính"], copy: ["Đã thay bản sao", "Chưa thay được bản sao"],
};
async function moved(report: ShiftReport) {
  const { move } = await chrome.storage.local.get<{ move?: MoveState }>("move"), done = !!report.changed || (report.outcome === "done" && !report.failed.length && !report.left);
  if (report.changed) await newRoles(report.changed === "main");
  if (move) await chrome.storage.local.set({ move: { ...move, report } satisfies MoveState });
  // Chép lâu thì người dùng đã sang việc khác
  if (move && report.outcome !== "stopped" && Date.now() - move.startedAt > 60_000) tell(DONE[move.do][done ? 0 : 1], done ? (report.changed === "main" ? `Từ giờ ZaloKeep Pro lưu vào ${move.to}.` : `Mọi thứ đã có ở ${move.to}.`) : report.error?.message ?? "Có file chưa chép được. Bấm để xem.", "settings");
  await wrapUp(!done && report.outcome !== "stopped");
  if (report.changed || report.whole) await startCopy(); // vừa đổi chỗ, hoặc kho chính vừa có thêm nhiều: so lại với bản sao
}

// ---- Bản sao ----

const COPY_ALARM = "copy", HOUR = 3_600_000;
const copyingNow = async () => (await chrome.storage.session.get<{ copying?: Copying }>("copying")).copying;
const copyState = async () => (await chrome.storage.local.get<{ copy?: CopyState }>("copy")).copy;
const mirroring = async () => (await hasOffscreen()) && !!(await toOffscreen({ to: "offscreen", type: "mirroring" }).catch(() => false));

let copyStart: Promise<unknown> | null = null;
/** hand: người dùng vừa bấm */
const startCopy = (o: { hand?: true; force?: true; forget?: true; clean?: string } = {}) => (copyStart ??= launchCopy(o).finally(() => { copyStart = null; }));
async function launchCopy({ hand, force, forget, clean }: { hand?: true; force?: true; forget?: true; clean?: string }) {
  if (!(await agreed()) || (await jobNow())?.kind === "move" || (await mirroring())) return;
  const main = await loadPlace(), to = await loadCopy(), startedAt = Date.now();
  if (!main || !to) return;
  // Kho chính đang đợi người dùng cho phép thì chưa đọc được gì, và chỗ khác đã báo chuyện đó rồi
  if (!hand && (await main.allowed()) !== "granted") return chrome.alarms.create(COPY_ALARM, { when: startedAt + HOUR });
  const copy = await copyState(), since = !hand && copy?.last ? copySince(startedAt, copy) : null, near = since === null ? undefined : { since, last: copy!.last! };
  // Đếm trước khi chạy, để lượt bị ngắt đột ngột cũng tính là một lần thử
  await chrome.storage.local.set({ copy: { at: startedAt, ...copy, tried: startedAt, tries: hand ? 1 : (copy?.tries ?? 0) + 1, stopped: undefined } satisfies CopyState });
  await chrome.storage.session.set({ copying: { startedAt, progress: null, ...(clean && { cleaning: true }) } satisfies Copying });
  await openOffscreen();
  await toOffscreen({ to: "offscreen", type: "copy", force, forget, clean, near, log: readSettings((await chrome.storage.local.get("settings")).settings).log, version: VERSION });
}

/** Phải người dùng sửa thì mới chép tiếp được, nên báo ngay */
const URGENT = new Set(["shrunk", "key", "full", "permission"]);
async function copied({ report, cleaned }: Pick<Extract<ToBackground, { type: "copied" }>, "report" | "cleaned">) {
  const copy = await copyState(), now = Date.now(), { totalFiles, totalBytes, opened, held, left, failed, mended, healed, lost, error } = report;
  if (copy && (await loadCopy())) {
    const { at, tried, tries, told } = copy, date = (d: string) => d.split("-").reverse().join("/");
    if (report.outcome === "stopped") await chrome.storage.local.set({ copy: { ...copy, tries: 0, stopped: true, error: undefined } satisfies CopyState });
    else if (report.outcome === "done") {
      await chrome.storage.local.set({ copy: { at, tried, tries: 0, done: now, seen: tried ?? now, full: report.near ? copy.full : now, last: { totalFiles, totalBytes, opened, held, left, failed, mended, healed, lost } } satisfies CopyState });
      if (lost && lost.files > (copy.last?.lost?.files ?? 0)) tell("Bản sao bị mất tin cũ", `Thiếu ${lost.files.toLocaleString("vi-VN")} file${lost.from ? ` gửi từ ${date(lost.from)} đến ${date(lost.to!)}` : ""} mà kho chính không có. Bấm để xem cách lấy lại.`, "settings");
      if (!copy.done && totalFiles && now - (tried ?? now) > 60_000) tell("Đã chép xong bản sao", `Đủ ${totalFiles.toLocaleString("vi-VN")} file. Từ giờ phần mới được chép mỗi ngày một lần.`, "settings");
    } else {
      const days = Math.floor((now - (copy.done ?? at)) / (24 * HOUR)), loud = !!error && (URGENT.has(error.code) || days >= 3) && now - (told ?? 0) > 72 * HOUR;
      await chrome.storage.local.set({ copy: { ...copy, tries, error: { ...(error ?? { code: "other", message: "" }), wait: totalFiles - report.files }, ...(loud && { told: now }) } satisfies CopyState });
      if (loud) tell(days >= 1 ? `Bản sao ${days} ngày chưa chép được` : "Bản sao chưa chép được", error.message, "settings");
    }
  }
  if (cleaned) {
    await chrome.storage.local.set({ cleaned: { ...cleaned, at: now } satisfies CleanedState });
    if (cleaned.outcome !== "stopped" && now - (copy?.tried ?? now) > 60_000) tell(cleaned.outcome === "done" ? "Đã dọn máy xong" : "Chưa dọn máy xong", cleaned.error?.message ?? `Đã dọn ${cleaned.files.toLocaleString("vi-VN")} file khỏi máy.`, "settings");
  }
  await chrome.storage.session.remove("copying");
  if (report.outcome === "done") await startWords(); // phần cũ có thể còn chưa có chữ để tìm
  await closeOffscreen();
  await planCopy();
}
/** Dừng hẳn rồi mới trả lời, để nơi gọi đổi được kho chính hoặc bản sao */
async function haltCopy() {
  if (wordsStart) await wordsStart;
  if (await wordingNow()) {
    if (await hasOffscreen()) await toOffscreen({ to: "offscreen", type: "copy-halt" }).catch(() => {});
    await chrome.storage.session.remove("wording");
  }
  if (copyStart) await copyStart;
  if (!(await copyingNow())) return;
  if (await hasOffscreen()) await toOffscreen({ to: "offscreen", type: "copy-halt" }).catch(() => {});
  await chrome.storage.session.remove("copying");
  const copy = await copyState();
  if (copy) await chrome.storage.local.set({ copy: { ...copy, tries: 0 } satisfies CopyState });
}
/** Hẹn lần tự chép kế tiếp. Gọi bao nhiêu lần cũng được. */
async function planCopy() {
  if (copyStart || (await copyingNow())) return; // chép xong sẽ tính lại
  if (!(await loadCopy()) || !(await agreed())) return void (await chrome.alarms.clear(COPY_ALARM));
  const now = Date.now(), at = nextCopy(now, (await copyState()) ?? {}), alarm = await chrome.alarms.get(COPY_ALARM);
  // Hẹn cũ sắp tới rồi thì giữ, nếu không mỗi lần thức dậy lại lùi thêm một chút
  if (alarm && alarm.scheduledTime > now && (alarm.scheduledTime === at || (at < now + HOUR && alarm.scheduledTime <= now + HOUR))) return;
  await chrome.alarms.create(COPY_ALARM, { when: at });
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === COPY_ALARM) void ready.then(() => startCopy()).catch(console.error); });

// ---- Chữ của tin cũ ----

/** Phần cũ nằm ở nơi khác thì phải lấy chữ về mới tìm được. Kho nào có đủ mọi thứ thì trang ẩn thấy ngay là không có gì phải làm */
const wordingNow = async () => (await chrome.storage.session.get<{ wording?: Wording }>("wording")).wording;
const gathering = async () => (await hasOffscreen()) && !!(await toOffscreen({ to: "offscreen", type: "gathering" }).catch(() => false));
let wordsStart: Promise<unknown> | null = null;
/** check: Thư viện vừa thấy có ngày còn thiếu. hand: người dùng vừa bấm */
const startWords = (o: { check?: true; hand?: true } = {}) => (wordsStart ??= launchWords(o).finally(() => { wordsStart = null; }));
async function launchWords({ check, hand }: { check?: true; hand?: true }) {
  if (!(await agreed()) || (await jobNow())?.kind === "move" || (await gathering())) return;
  const main = await loadPlace(), startedAt = Date.now(), { words } = await chrome.storage.local.get<{ words?: WordsState }>("words");
  if (!main || (await main.allowed()) !== "granted") return;
  if (!hand && words?.stopped && localDay(words.at) === localDay(startedAt)) return; // hôm nay người dùng đã bấm Dừng
  await chrome.storage.session.set({ wording: { startedAt, progress: null } satisfies Wording });
  await openOffscreen();
  await toOffscreen({ to: "offscreen", type: "words", check, log: readSettings((await chrome.storage.local.get("settings")).settings).log, version: VERSION });
}
async function worded({ outcome, error }: Extract<ToBackground, { type: "worded" }>["report"]) {
  if (outcome === "done") await chrome.storage.local.remove("words");
  else await chrome.storage.local.set({ words: { at: Date.now(), ...(outcome === "stopped" ? { stopped: true } : { error }) } satisfies WordsState });
  await chrome.storage.session.remove("wording");
  await closeOffscreen();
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
  if (copyStart) await copyStart;
  if ((await copyingNow()) && !(await mirroring())) await chrome.storage.session.remove("copying");
  if (wordsStart) await wordsStart;
  if ((await wordingNow()) && !(await gathering())) await chrome.storage.session.remove("wording");
  if (!(await running())) { await setJob(null); void closeOffscreen().catch(console.error); await releaseZalo().catch(console.error); }
  if (await jobNow()) return;
  const { move } = await chrome.storage.local.get<{ move?: MoveState }>("move");
  if (move && !move.do) await chrome.storage.local.remove("move"); // bản trước 0.21 ghi kiểu khác
  // Đổi vai trò xong mà trang ẩn bị tắt trước khi kịp báo
  else if (move && !move.report && !(await loadHomes()).plan) { await chrome.storage.local.remove("move"); await newRoles(true); }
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
  if (starting || (await jobNow())) return; // chạy xong sẽ tính lại
  const { on, time, every } = await dailySettings();
  if (!on || !(await agreed())) { await chrome.alarms.clear(ALARM); return void (await change({ next: undefined, problem: undefined, missed: undefined })); }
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
    await change({ problem: run.error?.message, told: today, missed: undefined });
    if (daily?.told !== today) tell("Tự động backup chưa chạy được", run.error?.message ?? "", run.error && ["no-zalo", "login", "silent"].includes(run.error.code) ? "zalo" : "settings");
    return;
  }
  // Bấm Dừng thì hôm nay thôi, nhưng ngày cũ chưa được coi là đã chốt
  const complete = run.outcome === "done" && !run.errors.length;
  const id = run.account.id, before = daily?.ran?.[id];
  // Lượt sau trong cùng một ngày không chốt thêm gì, để đoạn nào cũng được đọc ở hai ngày khác nhau
  await change({ doneOn: today, problem: undefined, missed: undefined, ...(run.held && { told: today }), ...(complete && before !== run.day && { closed: { ...daily?.closed, [id]: closeDay(run.day, before) }, ran: { ...daily?.ran, [id]: run.day } }) });
  if (run.held) { if (daily?.told !== today) tell("Chưa ghi được vào nơi lưu backup", `${run.held} Tin và ảnh đang được giữ tạm. Bấm để xử lý.`, "settings"); }
  else if (notifyDone && run.outcome === "done" && (run.totals.newMessages || run.totals.images || run.totals.files)) tell("Đã backup Zalo", `${run.totals.newMessages} tin mới, ${run.totals.images} ảnh, ${run.totals.files} tệp.`, "settings");
}

/** Hôm nay đã backup được rồi mà lượt lặp lại này không vào được Zalo: không tính là lỗi, nhưng phải cho người dùng biết. Zalo mở lại thì catchUp chạy bù. */
async function lapse(at: number) {
  const { daily } = await chrome.storage.local.get<{ daily?: DailyState }>("daily");
  if (daily?.doneOn !== localDay(at) || !(await dailySettings()).every) return false;
  const { part, nudge } = miss(at, daily);
  await change(part);
  if (nudge) tell("Chưa backup được vì chưa vào được Zalo", "Mở Zalo thì ZaloKeep Pro tự backup ngay. Bấm vào đây để mở.", "zalo");
  return true;
}

/** Bấm vào thông báo thì mở đúng nơi cần xử lý. */
const tell = (title: string, message: string, go: "zalo" | "settings" | "backup") => void chrome.notifications.create(`khochat-${go}`, { type: "basic", iconUrl: chrome.runtime.getURL("icons/icon-128.png"), title, message });
chrome.notifications.onClicked.addListener(async (id) => {
  void chrome.notifications.clear(id);
  await (id === "khochat-settings" ? openPlace() : id === "khochat-backup" ? openPage("backup") : openZalo());
});

async function fire() {
  if (!(await dailySettings()).on || !(await agreed())) return;
  await ready;
  await begin("daily");
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) void fire().catch(console.error); });

let catching: Promise<unknown> | null = null;
/** Zalo vừa mở mà trước đó có lượt phải bỏ vì Zalo đóng: chạy bù luôn, khỏi đợi hết khoảng lặp lại */
const catchUp = () => (catching ??= makeUp().finally(() => { catching = null; }));
async function makeUp() {
  await ready;
  const missed = async () => (await dailySettings()).on && !!(await chrome.storage.local.get<{ daily?: DailyState }>("daily")).daily?.missed;
  if ((await missed()) && (await connectSoon()).ok && (await missed())) await begin("daily");
}
chrome.runtime.onStartup.addListener(() => {}); // chỉ để Chrome đánh thức service worker khi mở máy
chrome.storage.local.onChanged.addListener((c) => { if (c.settings || c.agreed) void plan(); });
/** Mỗi lần thức dậy: dọn lượt bị ngắt rồi tính lại lịch. Lượt mới phải đợi xong việc này, nếu không sẽ bị dọn nhầm. */
const ready: Promise<void> = sync().then(plan).then(planCopy).catch(console.error);

// ---- Live mode ----

/** Các Thư viện đang mở, và các trang Zalo đang mở khi người dùng cho tự lưu trong lúc dùng Zalo. Hết cả hai thì thôi theo dõi */
const libraries = new Set<chrome.runtime.Port>(), zalos = new Set<chrome.runtime.Port>();
/** near: có Thư viện đang xem và được theo dõi. quiet: được tự lưu trong lúc dùng Zalo */
let watching = false, liveState: LiveState = { at: "starting" }, nudge: () => void = () => {}, off = false, near = false, quiet = false;
const showLive = (s: LiveState) => {
  liveState = s;
  // Để mục Tự động backup cho biết vừa lưu lúc nào hay đang vướng gì
  void chrome.storage.session.set({ quiet: zalos.size && quiet ? s : null }).catch(() => {});
  for (const p of libraries) try { p.postMessage(s); } catch { libraries.delete(p); }
};
const wantLive = async () => {
  const { live, settings } = await chrome.storage.local.get<{ live?: unknown; settings?: unknown }>(["live", "settings"]);
  off = !isLive(live);
  near = libraries.size > 0 && !off;
  quiet = isQuiet(readSettings(settings));
  return near || (quiet && zalos.size > 0);
};
/** Thư viện đã tắt theo dõi, nhưng tin mới vẫn được lưu theo nhịp chậm */
const offState = (): LiveState => ({ at: "off", ...(quiet && zalos.size > 0 && { quiet: true }) });

const around: Around = {
  now: Date.now,
  quiet: () => !near,
  busy: async () => !!starting || !!(await jobNow()),
  connect: async (wake) => {
    const c = await connect(1, wake);
    // Trang đang tải cũng trả lời là chưa đăng nhập
    return !c.ok && c.code === "login" && !(await signedOut()) ? { ...c, code: "silent" } : c;
  },
  ask: (target, cmd, args) => ask(target, cmd, args) as Promise<Reply<never>>,
  place: loadPlace,
  choices: async (id) => { const { settings, rules } = await chrome.storage.local.get<{ settings?: unknown; rules?: Rules }>(["settings", "rules"]); return { base: readSettings(settings).base, own: rules?.[id] ?? {} }; },
  save: async (target, account, batch) => {
    const { settings, rules } = await chrome.storage.local.get<{ settings?: unknown; rules?: Rules }>(["settings", "rules"]);
    await openOffscreen();
    const r = await toOffscreen<LiveReply | undefined>({ to: "offscreen", type: "live", target, account, batch, settings: readSettings(settings), rules: rules?.[account.id] ?? {}, version: VERSION });
    if (!r) throw new Error("Phần chạy ngầm vừa bị tắt. Đang thử lại.");
    return r;
  },
  // Tắt theo dõi ở Thư viện thì ở đó phải ghi là tắt, dù gói cuối chưa ghi xong hay nhịp chậm vẫn chạy
  show: (s) => { see(s.at === "watching" || s.at === "saving"); showLive(off && libraries.size ? { ...offState(), ...(s.savedAt && { savedAt: s.savedAt }) } : s); },
};

/** Chỉ vẽ lại icon khi thật sự đổi, vì mỗi lần lưu xong đều đi qua đây */
const see = (on: boolean) => { if (eye !== on) { eye = on; repaint(); } };

/** Theo dõi cho tới khi không còn Thư viện hay trang Zalo nào nối vào. Chrome tắt service worker rảnh 30 giây, nên thỉnh thoảng gọi nó một tiếng. */
async function watch() {
  if (watching) return nudge();
  if (!(await wantLive())) return showLive(offState());
  if (watching) return;
  watching = true;
  const beat = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000), watcher = new Watcher(around);
  around.show({ at: "starting" });
  try {
    await ready;
    while (await wantLive()) {
      const wait = await watcher.tick();
      await new Promise<void>((ok) => { const t = setTimeout(ok, wait); nudge = () => { clearTimeout(t); ok(); }; });
    }
  } finally { clearInterval(beat); watching = false; see(false); }
  await closeOffscreen();
  if (await wantLive()) return watch();
  showLive(offState());
}
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === STAY_PORT && port.sender?.url?.startsWith(ZALO_URL)) {
    zalos.add(port);
    port.onDisconnect.addListener(() => { zalos.delete(port); if (!zalos.size) nudge(); });
    void watch().catch(console.error);
    return;
  }
  if (port.name !== LIVE_PORT || !port.sender?.url?.startsWith(chrome.runtime.getURL(""))) return;
  libraries.add(port);
  port.onDisconnect.addListener(() => { libraries.delete(port); if (!libraries.size) nudge(); });
  port.postMessage(off ? offState() : liveState);
  void watch().catch(console.error);
});
// Vừa đổi nơi lưu, nhóm, đồng ý: xét lại ngay thay vì đợi hết nhịp
chrome.storage.local.onChanged.addListener((c) => {
  if (c.live) { off = !isLive(c.live.newValue); showLive(off ? offState() : { at: "starting" }); }
  if (c.live || (libraries.size + zalos.size && (c.agreed || c.placeName || c.placeAt || c.rules || c.settings || c.lastRun))) void watch().catch(console.error);
});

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

chrome.runtime.onMessage.addListener((m: ToBackground | FromZalo, sender, reply) => {
  if (m?.to !== "bg") return;
  if (m.type === "here") { if (sender.url?.startsWith(ZALO_URL)) void leaveHidden().then(catchUp).catch(console.error); return; }
  if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return; // còn lại chỉ nghe trang của mình, không nghe phần chạy trong trang Zalo
  const run = (): Promise<unknown> => {
    switch (m.type) {
      case "start": return ready.then(() => begin(m.kind, m.only, m.reach));
      case "move": return ready.then(() => lock(() => startMove(m.anyway)));
      case "moved": return moved(m.report);
      case "roles": return newRoles(m.main).then(sync).then(plan).then(planCopy);
      case "copy": return ready.then(() => startCopy({ hand: true, force: m.force, forget: m.forget, clean: m.clean }));
      case "copy-stop": return toOffscreen({ to: "offscreen", type: "copy-stop" });
      case "copy-halt": return haltCopy();
      case "copying": return chrome.storage.session.set({ copying: m.copying });
      case "copied": return copied(m);
      case "words": return ready.then(() => startWords({ check: true, hand: m.hand }));
      case "words-stop": return toOffscreen({ to: "offscreen", type: "words-stop" });
      case "wording": return chrome.storage.session.set({ wording: m.wording });
      case "worded": return worded(m.report);
      case "stop": case "skip": return toOffscreen({ to: "offscreen", type: m.type });
      case "sync": return sync().then(plan).then(planCopy);
      case "connect": return m.soon ? connectSoon().then((c) => hold(c)) : m.hidden || m.tab ? connectOrOpen(m) : connect();
      case "yield": return leaveHidden();
      case "closing": return probe();
      case "reopen": return reopen();
      case "zalo": return ask(m.target, m.cmd, m.args);
      case "open": return open(m.accountId, m.key);
      case "google": return __DRIVE__ ? answerToken(m.old) : Promise.resolve(null);
      case "progress": return setJob(m.job).then(() => keepPlace(m.job));
      case "finished": return finished(m.run, m.held);
    }
  };
  run().then((v) => reply(v ?? null), (e) => { console.error(e); reply(null); });
  return true;
});
