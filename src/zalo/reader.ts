/**
 * Chạy trong trang Zalo (MAIN world), đọc tin qua lớp dữ liệu của chính Zalo để được giải mã sẵn.
 * CHỈ ĐỌC: không gửi tin, không sửa gì, không tự gọi API mạng của Zalo.
 * Riêng lệnh `older` nhờ hàm có sẵn của Zalo tải tin cũ về máy, như khi người dùng cuộn lên; chỉ chạy khi bấm "Backup tất cả".
 * Riêng lệnh `open` đổi cuộc trò chuyện đang hiện trên màn hình, và chỉ chạy khi người dùng bấm nút.
 */
import type { Account, ConvType, ZaloConversation, ZaloMessage } from "../core/types.ts";
import type { Mark, Older } from "../engine/types.ts";
import { Fresh } from "./fresh.ts";
import type { Command, Commands, Reply } from "./protocol.ts";

// Module nội bộ của Zalo không có kiểu
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const w = window as Any;

class ReaderError extends Error { constructor(readonly code: "login" | "changed" | "account" | "retry", message: string) { super(message); } }
const changed = (what: string) => new ReaderError("changed", `Zalo vừa đổi cấu trúc trang nên không đọc được (${what}). Hãy báo lại để cập nhật extension.`);

let req: Any;
/** Lấy hàm nạp module của webpack 4 bằng một module rỗng do ta thêm vào. */
function webpack() {
  if (req) return req;
  const queue = w.webpackJsonp;
  if (!queue) return null;
  const id = `khochat-${Math.random().toString(36).slice(2)}`;
  queue.push([[id], { [id]: (_m: Any, _e: Any, r: Any) => { req = r; } }, [[id]]]);
  return req;
}

/** Tìm module theo đặc điểm, không theo mã, vì mã đổi mỗi bản Zalo. Chỉ nhớ khi đã tìm thấy. */
const found = new Map<string, Any>();
function find(key: string, test: (exports: Any) => Any) {
  if (found.has(key)) return found.get(key);
  for (const m of Object.values<Any>(webpack()?.c ?? {})) {
    const e = m?.exports;
    if (!e || (typeof e !== "object" && typeof e !== "function")) continue;
    try { const hit = test(e); if (hit) { found.set(key, hit); return hit; } } catch { /* getter của module chưa sẵn sàng */ }
  }
}

/** Zalo rút gọn tên xuất ra (có lúc là `a`, có lúc là `default`), nên xét mọi giá trị của module. */
const exported = (test: (v: Any) => boolean) => (e: Any) => Object.values<Any>(e).find((v) => v && (typeof v === "object" || typeof v === "function") && test(v));

const database = () => find("database", exported((v) => typeof v.getInstance === "function" && /createQueryBuilder/.test(String(v.getInstance))));
const profiles = () => find("profiles", exported((v) => typeof v.getUserId === "function" && typeof v.setDNameAndAvataMe === "function"));
const privacy = () => find("privacy", (e) => typeof e.ConversationPrivacy?.GetModule === "function" && e.ConversationPrivacy);
const config = () => find("config", exported((v) => "sendToMeId" in v && "storageName" in v));
const constants = () => find("constants", (e) => e.MSG_PHOTO_2 !== undefined && e.MSG_FILE !== undefined && e);
/** Bộ mở cuộc trò chuyện của Zalo. Chỉ có sau khi giao diện chính tải xong. */
function opener() {
  const container = find("container", (e) => typeof e.ModuleContainer?.resolve === "function" && e.ModuleContainer);
  const token = find("openerToken", (e) => e.openConvParam && e.ConversationController);
  try { const c = container && token && container.resolve(token); return typeof c?.openConversation === "function" ? c : null; } catch { return null; }
}
/** Bộ tải tin của Zalo, và sổ ghi những đoạn đã tải từ máy chủ. */
const loader = () => find("loader", exported((v) => typeof v.loadOldMessagesFromCloudForConversation === "function" && v.cacheMessageLoader instanceof Map));
const segments = () => find("segments", exported((v) => typeof v.getSegmentByConvId === "function" && typeof v.checkCloudVerifyExistedMsg === "function"));
const maxId = (): string => find("maxId", (e) => Object.values<Any>(e).find((v) => v && typeof v === "object" && typeof v.MAX_MSG_ID === "string")?.MAX_MSG_ID) ?? "9".repeat(20);

// Cùng module còn có hằng số trạng thái (MSG_SENT = 1) và loại phụ, trùng số với loại tin (MSG_TEXT = 1)
const NOT_A_TYPE = /^MSG_(SEEN|DELIVERED|LOCAL|SENT|FAIL|CANCEL|READ|AFTER_READ|PHOTO_THUMB_DONE|SUBTYPE_\w+)$/;
let typeNames: Map<string, string> | undefined;
function typeName(t: unknown) {
  if (!typeNames) {
    const c = constants();
    if (!c) throw changed("loại tin");
    typeNames = new Map();
    for (const k of Object.keys(c)) if (/^MSG_[A-Z0-9_]+$/.test(k) && !NOT_A_TYPE.test(k) && !typeNames.has(String(c[k]))) typeNames.set(String(c[k]), k);
  }
  return typeNames.get(String(t)) ?? `MSG_${t}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Khi chưa đăng nhập, mọi truy vấn của Zalo treo mãi, nên lần gọi nào cũng phải có hạn. */
const within = <T>(p: Promise<T>, what: string, ms = 15_000) => Promise.race([p, sleep(ms).then(() => { throw new ReaderError("retry", `Zalo không trả lời khi ${what}.`); })]) as Promise<T>;

function core() {
  const Core = database()?.getInstance()?.Core;
  if (typeof Core?.Message?.getAll !== "function") throw changed("kho tin nhắn");
  return Core;
}
const all = async (table: string, what: string): Promise<Any[]> => (await within(Promise.resolve(core()[table].getAll()), what)) ?? [];

/** Tin trên máy của một cuộc, từ cũ tới mới hoặc ngược lại. */
const rowsOf = async (key: string, from: [string, string], to: [string, string], direction: "next" | "prev", limit?: number): Promise<Any[]> =>
  ((await within(core().Message.getAll({ from: [key, ...from], to: [key, ...to], excludeFrom: false, excludeTo: false }, { index: "userId_sendDttm_msgId", partition: key, direction, useLGKeyRange: true, ...(limit && { limit }) }), "đọc tin nhắn")) as Any[]) ?? [];
const markOf = (m: Any): Mark | null => (m && Number(m.sendDttm) ? { id: String(m.msgId), ts: Number(m.sendDttm) } : null);
const oldestOf = (list: Any[]) => list.map(markOf).reduce<Mark | null>((a, b) => (b && (!a || b.ts < a.ts) ? b : a), null);

const fresh = new Fresh<Any>();
/** Mã tin là số tăng dần theo thời gian; dài hơn số thường nên so bằng BigInt. "0" là chưa có. */
const isId = (v: unknown) => /^[1-9]\d*$/.test(String(v ?? ""));
const olderId = (a: unknown, b: unknown) => isId(a) && isId(b) && BigInt(String(a)) < BigInt(String(b));

/** Tìm một tin theo mã trong số tin không mới hơn `until`. Kho của Zalo chỉ tra được theo giờ, mà mã tăng theo giờ, nên đi từ tin cũ nhất. */
async function locate(key: string, id: string, until: number): Promise<Mark | null> {
  const held = fresh.of(key).find((m) => String(m.msgId) === id);
  if (held) return markOf(held);
  for (let from: [string, string] = ["", ""]; ;) {
    const rows = await rowsOf(key, from, [String(until), maxId()], "next", 500), at = rows.find((m) => isId(m.msgId) && !olderId(m.msgId, id)), last = rows.at(-1);
    if (at || rows.length < 500) return at && String(at.msgId) === id ? markOf(at) : null;
    from = [String(last.sendDttm), String(last.msgId)];
  }
}

function signedIn(accountId: string) {
  const id = String(profiles()?.getUserId() ?? "");
  if (!id) throw new ReaderError("login", "Zalo chưa đăng nhập.");
  if (id !== accountId) throw new ReaderError("account", "Tài khoản Zalo vừa được đổi giữa chừng.");
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const nameOf = (id: string) => { try { const n = text(profiles()?.getDName(id)); return n && n !== id ? n : ""; } catch { return ""; } };

const commands: { [C in Command]: (args: Commands[C]["args"]) => Promise<Commands[C]["value"]> } = {
  async health() {
    return {
      visibility: document.visibilityState, inPanel: window !== top, ageMs: Math.round(performance.now()),
      bundles: [...document.scripts].map((s) => s.src.split("/").pop() ?? "").filter((s) => /render|main/.test(s)),
      cloud: (({ enable, scroll_top_enable, count } = {} as Any) => ({ enable, scroll_top_enable, count }))(config()?.cloud), sendToMe: config()?.cloud_send2me?.enable,
      modules: Object.keys(webpack()?.c ?? {}).length,
      found: Object.fromEntries(Object.entries({ database, profiles, privacy, config, constants, loader, segments }).map(([k, f]) => [k, !!f()])),
    };
  },

  /**
   * Trang vừa mở thì đợi Zalo nạp xong và đăng nhập; trang đã mở lâu mà chưa có tài khoản thì là chưa đăng nhập.
   * Tính theo giờ thật, vì trong khung bị ẩn Chrome kéo mỗi lần chờ lên tới một giây.
   */
  async account(): Promise<Account> {
    const until = Math.max(performance.now() + 1500, 14_000);
    while (!(database() && profiles()?.getUserId()) && performance.now() < until) await sleep(300);
    if (!webpack()) throw changed("bộ nạp module");
    if (!profiles() || !database()) throw document.querySelector("#main-tab, #messageView, #conversationList") ? changed("kho tin nhắn") : new ReaderError("login", "Zalo chưa đăng nhập hoặc chưa tải xong.");
    const id = String(profiles().getUserId() ?? "");
    if (!id) throw new ReaderError("login", "Zalo chưa đăng nhập.");
    return { id, name: text(profiles().getMyDName?.()) || "Tôi" };
  },

  async conversations({ accountId }): Promise<ZaloConversation[]> {
    signedIn(accountId);
    const [rows, previews, friends, groups] = await Promise.all([
      all("Conversation", "đọc danh sách cuộc trò chuyện"), all("PreviewMsg", "đọc tin cuối"), all("Friend", "đọc danh bạ"), all("Group", "đọc danh sách nhóm"),
    ]);
    const people = new Map([...friends, ...groups].map((x) => [String(x.userId), x]));
    const last = new Map(previews.map((p) => [String(p.convId), p]));
    const cloud = String(config()?.sendToMeId ?? "");

    // Không kiểm tra được "Chặn chia sẻ" thì dừng, không đoán là được phép
    const module = privacy()?.GetModule();
    const guard = module && Object.values<Any>(module).find((v) => typeof v?.isConversationContentProtectedAsync === "function");
    if (!guard || typeof guard.hydrate_ !== "function" || !guard.state_?.map) throw changed("cài đặt Chặn chia sẻ");
    // Hỏi qua hàm của Zalo thì trước khi cờ tính năng nạp xong, mọi cuộc đều được trả lời là không chặn. Đọc thẳng danh sách.
    await within(Promise.resolve(guard.hydrate_()), "đọc danh sách Chặn chia sẻ");
    const protectedMap = guard.state_.map;

    const keys = [...new Set([...rows.map((r) => String(r.userId)), ...last.keys()])].filter((k) => /^[a-z]?\d+$/i.test(k));
    return keys.map((key): ZaloConversation => {
      const p = people.get(key), l = last.get(key);
      const type: ConvType = key.startsWith("g") ? "group" : cloud && key === cloud ? "me" : Number(p?.type) >= 1 ? "oa" : "user";
      const name = type === "me" ? "Cloud của tôi" : text(p?.displayName) || text(p?.zaloName) || text(p?.dName) || text(p?.name) || (type === "group" ? "" : nameOf(key));
      return {
        key, id: type === "group" ? key.slice(1) : key, type, name: name || null,
        blocked: !!protectedMap[key],
        last: l && Number(l.messageTime) ? { id: String(l.msgId), ts: Number(l.messageTime) } : null,
      };
    });
  },

  async messages({ accountId, key, from, to }): Promise<ZaloMessage[]> {
    signedIn(accountId);
    const rows = fresh.merge(key, await rowsOf(key, [String(from), ""], [String(to - 1), maxId()], "next"), from, to);
    const c = constants();
    if (c?.MSG_E2EE === undefined) throw changed("trạng thái mã hoá");
    const values = (test: (name: string) => boolean) => new Set(Object.keys(c).filter(test).map((k) => String(c[k])));
    const unsent = values((k) => k === "MSG_FAIL" || k === "MSG_LOCAL" || k === "MSG_CANCEL");
    const encrypted = values((k) => k.startsWith("MSG_E2EE")); // tin thường là -1
    return rows.filter((m) => Number(m.sendDttm) >= from && Number(m.sendDttm) < to).map((m) => {
      const sender = String(m.fromUid ?? "");
      return {
        id: String(m.msgId ?? ""), cliMsgId: String(m.cliMsgId ?? ""), from: sender, fromName: text(m.dName) || (sender === "0" ? "" : nameOf(sender)),
        ts: Number(m.sendDttm), type: unsent.has(String(m.status)) ? "MSG_LOCAL" : typeName(m.msgType), ttl: Number(m.ttl) || 0, e2ee: encrypted.has(String(m.e2eeStatus)),
        message: m.message, quote: m.quote || undefined, mentions: m.mentions?.length ? m.mentions : undefined,
      };
    });
  },

  async current() {
    const accountId = String(profiles()?.getUserId() ?? ""), key = opener()?.sidebar?.getState?.()?.selectedId;
    if (!accountId || typeof key !== "string" || !/^g?\d+$/.test(key)) return null;
    const first = await rowsOf(key, ["", ""], [String(Date.now() + 864e5), maxId()], "next", 50);
    // Dòng thông báo do Zalo tự thêm ("đã tạo nhóm"…) có thể mang giờ rất cũ, không phải là tin thật
    return { accountId, key, oldest: markOf(first.find((m) => !typeName(m.msgType).startsWith("MSG_INFO")) ?? first[0]) };
  },

  async oldest({ accountId, key }) {
    signedIn(accountId);
    return oldestOf([...(await rowsOf(key, ["", ""], [String(Date.now() + 864e5), maxId()], "next", 1)), ...fresh.of(key)]);
  },

  /**
   * Bộ tải của Zalo trả về: danh sách kèm hasMore khi vừa tải; undefined khi nó cho là không cần hỏi máy chủ; null khi lỗi.
   * undefined ngay từ tin mới nhất nghĩa là cuộc này không có bản trên máy chủ.
   *
   * Gặp đoạn đã tải từ trước, Zalo nhảy thẳng xuống đáy đoạn. Đoạn đó có thể không còn trên máy (chưa kịp ghi, hoặc đã dọn),
   * nên chỉ cho nhảy khi tin ở đáy còn đó; không thì hỏi máy chủ lần lượt từng trang.
   */
  async older({ accountId, key, before }) {
    signedIn(accountId);
    const l = loader();
    if (!l) throw changed("bộ tải tin cũ");
    const take = (r: Any): Older => {
      if (!r) return { state: "fail", mark: before, got: 0, asked: true };
      const got: Any[] = r.messages ?? [];
      fresh.add(key, got);
      return { state: r.hasMore ? "more" : "end", mark: oldestOf(got) ?? before, got: got.length, asked: true };
    };
    const load = (msgId: string) => within(Promise.resolve(l.loadOldMessagesFromCloudForConversation(key, { msgId })), "tải tin cũ", 80_000);
    if (!before) { const r: Any = await load(maxId()); return r === undefined ? { state: "none", mark: null, got: 0, asked: false } : take(r); }

    const s = segments();
    if (!s) throw changed("sổ tin đã tải");
    const book: Any = await within(Promise.resolve(s.getSegmentByConvId(key)), "đọc sổ tin đã tải").catch(() => null);
    if (!book) return { state: "fail", mark: before, got: 0, asked: false };
    const done = Number(book.hasMore) === 0, inside = ([low, high]: [unknown, unknown]) => olderId(low, before.id) && !olderId(high, before.id);
    const low = (book.cloudSegmentCheck as [unknown, unknown][] | undefined)?.find(inside)?.[0];
    const bottom = low === undefined ? null : await locate(key, String(low), before.ts);
    if (low === undefined || bottom) {
      const r: Any = await load(before.id);
      if (r !== undefined) return take(r);
      if (done && !olderId(book.cloudFirstSmsLocalId, before.id)) return { state: "end", mark: before, got: 0, asked: false };
      if (done && bottom && String(low) === String(book.cloudFirstSmsLocalId)) return { state: "end", mark: bottom, got: 0, asked: false };
    }
    // Người dùng rời cuộc này thì Zalo bỏ bộ tải của nó; hỏi trang mới nhất để Zalo tạo lại
    if (!l.cacheMessageLoader.has(key)) fresh.add(key, (await load(maxId()) as Any)?.messages ?? []);
    const own = l.cacheMessageLoader.get(key);
    if (typeof own?.getMoreTopFromCloud !== "function") throw changed("bộ tải tin cũ");
    const direct = () => within(Promise.resolve(own.getMoreTopFromCloud(before.id, [before.id])).then((r: Any) => ({ messages: r?.groupMsgs, hasMore: r?.hasMore }), (e: Any) => (e && e.hasMore != null && !e.hasMore ? { messages: [], hasMore: 0, again: !!e.isOld } : null)), "tải tin cũ", 80_000);
    const r = await direct();
    return take(r && "again" in r && r.again ? await direct() : r);
  },

  async saved({ key, from, to }) { fresh.drop(key, from, to); return true; },

  async open({ accountId, key }) {
    signedIn(accountId);
    const until = performance.now() + 12_000; // tab vừa mở thì giao diện tải sau dữ liệu
    while (!opener() && performance.now() < until) await sleep(300);
    const c = opener();
    if (!c) throw changed("mở cuộc trò chuyện");
    // Hàm của Zalo trả false cả khi cuộc này đang mở sẵn, và có lúc không trả lời dù đã mở xong, nên nhìn cả cuộc đang được chọn
    const selected = () => c.sidebar?.getState?.()?.selectedId === key;
    const watch = async () => { for (const end = performance.now() + 14_000; performance.now() < end; await sleep(200)) if (selected()) return true; return false; };
    const asked = Promise.resolve(c.openConversation(key)).then((ok) => ok || selected());
    if (!(await within(Promise.race([asked, watch()]), "mở cuộc trò chuyện"))) throw new ReaderError("retry", "Zalo không mở được cuộc trò chuyện này.");
    return true;
  },
};

async function answer(e: Event) {
  const { id, cmd, args } = JSON.parse((e as CustomEvent<string>).detail) as { id: string; cmd: Command; args: Any };
  let reply: Reply;
  try { reply = { ok: true, value: await commands[cmd](args) }; } catch (err) {
    reply = { ok: false, code: err instanceof ReaderError ? err.code : "retry", error: err instanceof Error ? err.message : String(err) };
  }
  document.dispatchEvent(new CustomEvent("khochat-backup:answer", { detail: JSON.stringify({ id, reply }) }));
}

// Extension được cập nhật thì nạp lại vào trang đang mở: gỡ bản cũ trước
w.__khochatBackup?.();
document.addEventListener("khochat-backup:ask", answer);
w.__khochatBackup = () => document.removeEventListener("khochat-backup:ask", answer);
