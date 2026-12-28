import { whyGone } from "./gone.ts";
import { emojiOf } from "./reactions.ts";
import type { StickerId } from "./stickers.ts";
import type { DayFile, Media, Message } from "./types.ts";

const TYPE = { user: "Cá nhân", group: "Nhóm", me: "Cloud của tôi", oa: "Tài khoản OA" };
const LABEL: Partial<Record<Message["type"], string>> = { sticker: "[Nhãn dán]", call: "[Cuộc gọi]", contact: "[Danh thiếp]", location: "[Vị trí]", poll: "[Bình chọn]", unknown: "[Tin chưa nhận diện]" };

const escapeInline = (s: string) => s.replace(/[\\`*_[\]<>|~]/g, "\\$&");

/** Thoát ký tự Markdown nhưng giữ đường dẫn bấm được. */
export function escapeText(text: string) {
  return text.split(/\r?\n/).map((line) =>
    line.split(/(https?:\/\/[^\s<>]+)/).map((p, i) => (i % 2 ? `<${p}>` : escapeInline(p))).join("")
      .replace(/^(\s*)([#>+-]|=+$)/, "$1\\$2").replace(/^(\s*\d+)([.)])/, "$1\\$2")).join("  \n");
}

function mediaLine(m: Media) {
  const what = { image: "Ảnh", video: "Video", voice: "Tin nhắn thoại", file: m.name ?? "File" }[m.kind];
  if (m.status !== "saved" || !m.path) return `_[${escapeInline(what)}: ${{ pending: "chưa tải", expired: "Zalo không còn file", skipped: "bỏ qua theo cài đặt", failed: "tải lỗi", saved: "" }[m.status]}]_`;
  // Từ conversations/<cuộc>/<năm>/ lên thư mục tài khoản
  const url = `../../../${m.path.split("/").map(encodeURIComponent).join("/")}`;
  return `${m.kind === "image" ? "!" : ""}[${escapeInline(what)}](${url})`;
}

/** sticker: chữ thay cho một nhãn dán, khi biết tên nó */
export function toMarkdown(day: DayFile, sticker?: (s: StickerId) => string) {
  const name = (uid: string, fallback?: string) => escapeInline(day.participants[uid]?.name || fallback || uid);
  const [y, m, d] = day.date.split("-");
  const s = day.stats;
  const head = [TYPE[day.conversation.type], `id ${day.conversation.id}`, `${s.messages} tin`, s.images && `${s.images} ảnh`, s.files && `${s.files} file`, `cập nhật ${day.updatedAt.slice(11, 16)}`].filter(Boolean).join(" · ");

  const blocks = day.messages.map((x) => {
    if (x.type === "system") return `_${x.time.slice(11, 16)} · ${escapeText(x.text || "Thông báo").replace(/\s*\n/g, " ")}_`;
    const lines = [`**${x.time.slice(11, 16)} · ${name(x.from)}**${x.recalled ? ` _(${escapeInline(whyGone(x, day))})_` : ""}`];
    if (x.quote) lines.push(`> Trả lời ${name(x.quote.from, x.quote.fromName)}: ${escapeText(x.quote.text.replace(/\s*\n\s*/g, " "))}`, "");
    const label = (x.sticker && sticker?.(x.sticker)) ?? LABEL[x.type];
    const text = [label && escapeInline(label), x.text && escapeText(x.text)].filter(Boolean).join(" ");
    if (text) lines.push(text);
    if (x.link && !x.text.includes(x.link.url)) lines.push(`<${x.link.url}>`);
    const about = [x.link?.title, x.link?.description].filter((s) => s && !x.text.includes(s)).join(" · ");
    if (about) lines.push(`> ${escapeText(about.replace(/\s*\n\s*/g, " "))}`);
    for (const f of x.media ?? []) lines.push(mediaLine(f));
    if (x.reactions?.length) lines.push("", x.reactions.map((r) => {
      const who = Object.entries(r.by), shown = who.slice(0, 10).map(([uid, n]) => name(uid) + (n > 1 ? ` ×${n}` : ""));
      return `${escapeInline(emojiOf(r.icon))} ${shown.join(", ")}${who.length > 10 ? ` và ${who.length - 10} người khác` : ""}`;
    }).join(" · "));
    return lines.join("\n");
  });
  return `# ${escapeInline(day.conversation.name)}, ${d}/${m}/${y}\n\n> ${head}\n\n${blocks.join("\n\n")}\n`;
}
