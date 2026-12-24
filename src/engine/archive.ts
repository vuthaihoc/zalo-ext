/** Cách xếp file trong kho. Dùng chung cho lượt backup và cho việc ghi phần giữ tạm xuống kho. */
import { addCoverage, addDays } from "../core/day.ts";
import { AppError, type ErrorCode } from "../core/errors.ts";
import { toMarkdown } from "../core/markdown.ts";
import type { StickerId } from "../core/stickers.ts";
import type { ConversationInfo, DayFile, Folders, Media, Message, ZaloConversation } from "../core/types.ts";
import { exists, readJson, writeJson, type Store } from "../storage/store.ts";

export const TIMEZONE = "Asia/Ho_Chi_Minh";
/** Lỗi khiến mọi cuộc trò chuyện đều không ghi được. Lỗi khác chỉ hỏng riêng một cuộc, ví dụ một file bị sửa tay thành sai định dạng. */
export const FATAL = new Set<ErrorCode>(["no-folder", "permission", "missing", "full", "network", "key", "no-zalo", "login", "silent", "account", "changed", "refused"]);

export interface ArchiveInfo { schema: "khochat/archive@1"; accountId: string; timezone: string; createdAt: string }
interface IndexEntry extends Pick<ConversationInfo, "id" | "type" | "name" | "dir" | "newest" | "coverage" | "totals"> {}
export interface ConversationIndex { schema: "khochat/conversations@1"; updatedAt: string; conversations: IndexEntry[] }

/** Mọi thư mục của mỗi cuộc, theo mã, vì tên cuộc trò chuyện có thể đã đổi. Thường chỉ có một, xem engine/join.ts */
export async function allDirs(store: Store, root: string) {
  const out = new Map<string, string[]>();
  for (const d of await store.list(`${root}conversations`)) { const key = d.split("__")[0]!; out.set(key, [...(out.get(key) ?? []), d]); }
  return out;
}
/** Trong các thư mục của một cuộc, thư mục nào đang dùng: chưa bị dồn đi chỗ khác, và có nhiều tin nhất */
export async function bestDir(store: Store, root: string, dirs: string[]) {
  if (dirs.length < 2) return dirs[0]!;
  const seen = await Promise.all(dirs.map(async (dir) => ({ dir, info: await readJson<ConversationInfo>(store, `${root}conversations/${dir}/info.json`).catch(() => null) })));
  const rank = (i: ConversationInfo | null) => (!i ? -2 : i.joined ? -1 : i.totals?.messages ?? 0);
  return seen.reduce((a, b) => (rank(b.info) > rank(a.info) ? b : a)).dir;
}
/** Thư mục đang dùng của từng cuộc */
export const conversationDirs = async (store: Store, root: string) => new Map(await Promise.all([...(await allDirs(store, root))].map(async ([key, dirs]): Promise<[string, string]> => [key, await bestDir(store, root, dirs)])));

export function statsOf(messages: Message[]): DayFile["stats"] {
  const count = (test: (m: Media) => boolean) => messages.reduce((n, m) => n + (m.media?.filter(test).length ?? 0), 0);
  return { messages: messages.length, images: count((m) => m.kind === "image"), files: count((m) => m.kind !== "image") };
}

/** Thử tải từng này lần không được thì thôi */
export const TRIES = 5;
const unsaved = (messages: Message[]) => messages.reduce((n, m) => n + (m.recalled ? 0 : m.media?.filter((x) => x.status === "failed" && x.urls?.length && (x.tries ?? 0) < TRIES).length ?? 0), 0);
export const hasFailed = (file: Pick<DayFile, "messages"> | null) => !!file && unsaved(file.messages) > 0;

/** Không có gì đổi thì không ghi và giữ nguyên updatedAt, để thời điểm sửa của file còn có nghĩa. Trả về true khi có đổi. */
export async function writeDay(store: Store, path: string, saved: DayFile | null, file: DayFile, markdown: boolean, sticker?: (s: StickerId) => string) {
  const same = !!saved && JSON.stringify({ ...saved, updatedAt: "" }) === JSON.stringify({ ...file, updatedAt: "" });
  if (!same) await writeJson(store, `${path}.json`, file);
  if (markdown && (!same || !(await exists(store, `${path}.md`)))) await store.write(`${path}.md`, toMarkdown(same ? saved : file, sticker));
  if (same) file.updatedAt = saved.updatedAt;
  return !same;
}

export function updateInfo(old: ConversationInfo | null, x: {
  conv: Pick<ZaloConversation, "id" | "type">; name: string; dir: string; today: string;
  /** Các file ngày vừa ghi, theo thứ tự ngày */
  files: DayFile[]; covered: { from: string; to: string }[];
  /** Bỏ trống thì giữ như cũ */
  history?: ConversationInfo["history"];
}): ConversationInfo {
  const days = { ...old?.days, ...Object.fromEntries(x.files.map((f) => [f.date, { ...f.stats, at: f.updatedAt, ...(unsaved(f.messages) && { pending: unsaved(f.messages) }) }])) };
  // Hôm nay chưa hết ngày nên chưa thể coi là đã quét đủ
  const yesterday = addDays(x.today, -1), covered = x.covered.map((r) => ({ from: r.from, to: r.to < yesterday ? r.to : yesterday })).filter((r) => r.from <= r.to);
  const sum = (k: keyof DayFile["stats"]) => Object.values(days).reduce((n, d) => n + d[k], 0);
  const edge = (m: Message | undefined) => (m ? { id: m.id, time: m.time } : null);
  const first = edge(x.files[0]?.messages[0]), last = edge(x.files.at(-1)?.messages.at(-1));
  const history = x.history ?? old?.history;
  const nameHistory = [...(old?.nameHistory ?? [])];
  if (old && old.name !== x.name) nameHistory.push({ name: old.name, until: x.today });
  return {
    schema: "khochat/conversation@1", id: x.conv.id, type: x.conv.type, name: x.name, nameHistory, dir: x.dir,
    coverage: covered.reduce((list, r) => addCoverage(list, r.from, r.to), old?.coverage ?? []),
    oldest: old?.oldest && (!first || old.oldest.time < first.time) ? old.oldest : first,
    newest: old?.newest && (!last || old.newest.time > last.time) ? old.newest : last,
    ...(history && { history }), days, totals: { messages: sum("messages"), images: sum("images"), files: sum("files"), days: Object.keys(days).length },
    ...(old?.reactedAt && { reactedAt: old.reactedAt }),
  };
}

/** Chạy lại khi có máy khác vừa ghi vào cùng file: lần sau sẽ đọc được bản mới của máy kia rồi gộp vào. */
export async function again<T>(fn: () => Promise<T>, times = 2): Promise<T> {
  for (let i = 1; ; i++) try { return await fn(); } catch (e) { if (i > times || !(e instanceof AppError && e.code === "conflict")) throw e; }
}

export const foldersPath = (root: string) => `${root}folders.json`;
/** Ghi cách xếp cuộc trò chuyện trong Zalo. Phần nào không đọc được (null) thì giữ như đã lưu. */
export const saveFolders = (store: Store, root: string, next: Folders) => again(async () => {
  const old = await readJson<Folders>(store, foldersPath(root)), out = { ...next, other: next.other ?? old?.other ?? null, pinned: next.pinned ?? old?.pinned ?? null, labels: next.labels ?? old?.labels ?? null };
  if (!old && !out.other?.length && !out.pinned?.length && !out.labels?.length) return;
  if (JSON.stringify({ ...out, updatedAt: "" }) !== JSON.stringify({ ...old, updatedAt: "" })) await writeJson(store, foldersPath(root), out);
});

export const updateIndex = (store: Store, root: string, infos: ConversationInfo[], updatedAt: string) => again(async () => {
  const path = `${root}conversations.json`;
  const all = new Map((await readJson<ConversationIndex>(store, path))?.conversations.map((c) => [c.dir, c]));
  for (const { id, type, name, dir, newest, coverage, totals } of infos) all.set(dir, { id, type, name, dir, newest, coverage, totals });
  const conversations = [...all.values()].sort((a, b) => (b.newest?.time ?? "").localeCompare(a.newest?.time ?? "") || a.dir.localeCompare(b.dir));
  await writeJson(store, path, { schema: "khochat/conversations@1", updatedAt, conversations } satisfies ConversationIndex);
});
