import { isoLocal } from "./day.ts";
import { gather } from "./reactions.ts";
import type { Media, MediaKind, Message, MessageType, ZaloMessage } from "./types.ts";

export type SkipReason = "e2ee" | "self-destruct" | "local";
type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) && n > 0 ? n : undefined; };
const json = (v: unknown): Obj => { if (typeof v !== "string") return obj(v); try { return obj(JSON.parse(v)); } catch { return {}; } };
const isUrl = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//.test(v);

/** Các cỡ ảnh, tốt nhất trước */
const IMAGE_URLS = [["original", "oriUrl"], ["hd", "hdUrl"], ["normal", "normalUrl"], ["link", "href"], ["thumb", "thumbUrl"], ["thumb", "thumb"]] as const;
const FILE_URLS = [["original", "oriUrl"], ["original", "href"], ["original", "m4aUrl"], ["original", "voiceUrl"], ["original", "fileUrl"], ["normal", "normalUrl"]] as const;

function media(kind: MediaKind, m: Obj, params: Obj): Media {
  const seen = new Set<string>();
  const urls = (kind === "image" ? IMAGE_URLS : FILE_URLS).flatMap(([quality, field]) => {
    const url = m[field];
    if (!isUrl(url) || seen.has(url)) return [];
    seen.add(url);
    return [{ quality, url }];
  });
  const out: Media = { kind, status: "pending", urls };
  if (kind === "image" || kind === "video") { out.width = num(params.width); out.height = num(params.height); }
  if (kind === "video" || kind === "voice") out.duration = num(m.duration) ?? num(params.duration);
  if (kind !== "image") out.size = num(params.fileSize);
  if (kind === "file" && str(m.title)) out.name = str(m.title);
  if (!urls.length) { out.status = "failed"; out.reason = "Zalo không có đường dẫn tải"; delete out.urls; }
  return out;
}

const callLength = (v: unknown) => { const s = num(v); return s ? [s >= 60 && `${Math.floor(s / 60)} phút`, s % 60 && `${s % 60} giây`].filter(Boolean).join(" ") : ""; };

const QUOTE_LABEL: Record<string, string> = { 31: "[Tin nhắn thoại]", 32: "[Hình ảnh]", 36: "[Nhãn dán]", 37: "[Hình vẽ]", 38: "[Liên kết]", 43: "[Vị trí]", 44: "[Video]", 46: "[File]", 49: "[Ảnh động]" };
const SYSTEM = /^MSG_(INFO|INFO_CHAT|GROUP_NOTI|ERROR_INFO|KICK_GROUP|DISBAND_GROUP|TODO|TODO_DONE|FRIEND_SENT_REQUEST)$/;
/** Dòng chỉ có trên máy này: gợi ý, đang đồng bộ, đang gửi */
const LOCAL = /^MSG_(SYNCING\w*|SUGGEST_IN_CHAT|VANISH|UPLOAD_LOCAL|LOCAL|UNKNOWN)$/;

export function normalize(raw: ZaloMessage, selfId: string, tz: string): Message | SkipReason {
  if (raw.e2ee || /^MSG_E2EE/.test(raw.type)) return "e2ee";
  if (raw.ttl > 0) return "self-destruct";
  // Thông báo do Zalo Web tự tạo ("đã thêm thành viên"…) có id không phải số nhưng vẫn là một phần cuộc trò chuyện
  if (!raw.ts || LOCAL.test(raw.type) || !(/^\d+$/.test(raw.id) || (SYSTEM.test(raw.type) && raw.cliMsgId))) return "local";

  const uid = (v: unknown) => (str(v) === "0" ? selfId : str(v));
  const m = obj(raw.message);
  const params = json(m.params);
  const plain = typeof raw.message === "string" ? raw.message : str(m.title);
  const out: Message = { id: raw.id, cliMsgId: raw.cliMsgId, ts: raw.ts, time: isoLocal(raw.ts, tz), from: uid(raw.from), type: "text", text: "" };
  const set = (type: MessageType, text = "") => { out.type = type; out.text = text; };
  const keepRaw = () => { out.raw = { type: raw.type, message: raw.message }; };

  switch (raw.type) {
    case "MSG_UNDO": case "MSG_DEL_EVERYONE":
      out.recalled = true; // Zalo đã thay nội dung bằng câu thông báo
      if (raw.type === "MSG_DEL_EVERYONE") out.deletedBy = uid(raw.deletedBy?.uid);
      return out;
    case "MSG_TEXT": set("text", plain); break;
    case "MSG_PHOTO": case "MSG_PHOTO_2": case "MSG_DOODLE":
      set("image", str(m.title)); out.media = [media("image", m, params)]; break;
    case "MSG_GIF": set("gif", str(m.title)); out.media = [media("image", m, params)]; break;
    case "MSG_VIDEO": set("video", str(m.title)); out.media = [media("video", m, params)]; break;
    case "MSG_VOICE": set("voice"); out.media = [media("voice", m, params)]; break;
    case "MSG_FILE": case "MSG_FOLDER": set("file"); out.media = [media("file", m, params)]; break;
    case "MSG_LOCATION": set("location", str(m.title) || str(m.desc) || str(m.description)); keepRaw(); break;
    case "MSG_POLL": set("poll", str(params.question) || plain); keepRaw(); break;
    case "MSG_CONTACT": {
      const action = str(m.action);
      if (/call/.test(action)) { set("call", [plain, callLength(params.duration) || str(m.description)].filter(Boolean).join(", ")); keepRaw(); } else if (isUrl(m.href) && !/\.(user|vip)$/.test(action)) {
        set("link", plain);
        out.link = { url: m.href };
        if (str(params.mediaTitle)) out.link.title = str(params.mediaTitle);
        if (str(m.description)) out.link.description = str(m.description);
        if (isUrl(m.thumb)) out.link.thumb = m.thumb;
      } else { set("contact", [plain, str(m.description)].filter(Boolean).join(" · ")); keepRaw(); }
      break;
    }
    case "MSG_ZINSTANT": case "MSG_ZINSTANT_V2": case "MSG_ZINSTANT_OLD": {
      // Thẻ do Zalo dựng sẵn, thường là bài viết của trang OA
      const post = obj(json(obj(params.item).bundle_data).post);
      const title = str(post.title) || str(obj(obj(params.customMsg).msg).vi) || plain;
      if (isUrl(post.url)) { set("link"); out.link = { url: post.url, ...(title && { title }), ...(str(post.description) && { description: str(post.description) }) }; } else set("unknown", title);
      keepRaw();
      break;
    }
    default:
      if (/STICKER/.test(raw.type)) { set("sticker"); out.sticker = { id: Number(m.id) || 0, catId: Number(m.catId) || 0 }; } else if (SYSTEM.test(raw.type)) { set("system", plain || str(m.description)); if (typeof raw.message !== "string") keepRaw(); } else { set("unknown", plain); keepRaw(); }
  }

  if (Array.isArray(raw.mentions)) {
    const list = raw.mentions.map(obj).filter((x) => x.uid != null).map((x) => ({ uid: uid(x.uid), pos: Number(x.pos) || 0, len: Number(x.len) || 0 }));
    if (list.length) out.mentions = list;
  }
  const q = obj(raw.quote);
  if (str(q.globalMsgId) || str(q.cliMsgId)) {
    out.quote = { id: str(q.globalMsgId) || str(q.cliMsgId), from: uid(q.ownerId), text: str(q.msg) || QUOTE_LABEL[str(q.cliMsgType)] || "[Tin nhắn]" };
    if (str(q.fromD)) out.quote.fromName = str(q.fromD);
  }
  if (raw.reactions) out.reactions = gather(raw.reactions, uid);
  return out;
}
