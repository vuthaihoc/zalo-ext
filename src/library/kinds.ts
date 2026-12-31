import type { MediaKind } from "../core/types.ts";

/** Cách làm ảnh thu nhỏ cho một file. null: không làm được, chỉ có biểu tượng. image: cắt vuông, cho lưới ảnh. picture: giữ cả tấm */
export type Preview = "image" | "picture" | "video" | "pdf" | "docx" | "xlsx" | "pptx";
const EXT: Record<string, Preview> = {
  jpg: "image", jpeg: "image", png: "image", webp: "image", gif: "image", avif: "image", jxl: "image", bmp: "image",
  mp4: "video", mov: "video", m4v: "video", pdf: "pdf",
  docx: "docx", docm: "docx", dotx: "docx", xlsx: "xlsx", xlsm: "xlsx", xltx: "xlsx", pptx: "pptx", pptm: "pptx", ppsx: "pptx", potx: "pptx",
};
export const extOf = (path: string) => /\.([a-z0-9]{1,5})$/i.exec(path)?.[1]?.toLowerCase() ?? "";
export const previewOf = (kind: MediaKind, path: string): Preview | null => (kind === "image" || kind === "video" ? kind : kind === "file" ? EXT[extOf(path)] ?? null : null);

/** Nhóm để tô màu biểu tượng */
export type Group = "pdf" | "word" | "excel" | "slides" | "image" | "video" | "sound" | "zip" | "text" | "other";
const GROUPS: Record<Exclude<Group, "other">, string> = {
  pdf: "pdf", word: "doc docx docm dot dotx rtf odt pages", excel: "xls xlsx xlsm xlsb xltx csv ods numbers", slides: "ppt pptx pptm pps ppsx potx odp key", image: "jpg jpeg png webp gif avif jxl bmp heic heif svg psd ai tif tiff cdr",
  video: "mp4 mov m4v avi mkv webm 3gp wmv", sound: "mp3 m4a aac wav ogg amr flac", zip: "zip rar 7z tar gz iso apk exe msi dmg", text: "txt md log json xml html htm css js",
};
const OF = new Map(Object.entries(GROUPS).flatMap(([g, l]) => l.split(" ").map((e) => [e, g as Group])));
export const groupOf = (kind: MediaKind, path: string): Group => (kind === "voice" ? "sound" : OF.get(extOf(path)) ?? "other");
