import { describe, expect, it } from "vitest";
import { embed, sniff } from "../../src/core/image/embed.ts";
import { concat, type ImageMeta } from "../../src/core/image/meta.ts";
import type { Bytes } from "../../src/core/types.ts";

const from64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) as Bytes;
/** Ảnh 1–2 điểm ảnh, tạo sẵn */
const SAMPLES: Record<string, Bytes> = {
  jpg: from64("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=="),
  png: from64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  webp: from64("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA"),
  jxl: from64("/woIELASCAgQAFwASxLFgkWAHL0xqnCBCV0qDp901Te/5QM="),
};
const META: ImageMeta = {
  accountId: "1234567890123456789", msgId: "7000000000001", convId: "g_9876543210987654321", convName: "Nhóm “gia đình” & <bạn>", senderId: "1112223334445556667", senderName: "Trần Thị B 🎉",
  sentAt: "2026-12-22T14:30:05+07:00", caption: "", context: "Hoá đơn tiền điện\n".repeat(16).trim(), contextSource: "same-sender-before",
};

/** Đọc lại các trường khochat: từ XMP */
function read(b: Uint8Array) {
  const s = new TextDecoder().decode(b);
  const un = (v: string) => v.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return Object.fromEntries([...s.matchAll(/khochat:(\w+)="([^"]*)"/g)].map((m) => [m[1], un(m[2]!)]));
}
const count = (b: Uint8Array, s: string) => new TextDecoder("latin1").decode(b).split(s).length - 1;

describe.each(Object.keys(SAMPLES))("chèn thông tin vào %s", (kind) => {
  const src = SAMPLES[kind]!;
  it("giữ định dạng, đọc lại đúng mọi trường", () => {
    const out = embed(src, META)!;
    expect(sniff(out)?.ext).toBe(kind);
    const { caption: _c, ...rest } = META;
    expect(read(out)).toEqual({ v: "1", ...rest });
  });
  it("chèn lần hai: không thêm EXIF thứ hai", () => {
    const once = embed(src, META)!, twice = embed(once, { ...META, msgId: "2" })!;
    const tag = { jpg: "Exif\0\0", png: "eXIf", webp: "EXIF", jxl: "Exif" }[kind]!;
    expect(count(once, tag)).toBe(1);
    expect(count(twice, tag)).toBe(1);
    expect(count(twice, "</rdf:RDF>")).toBe(1);
  });
  it("EXIF có sẵn mà không có ngày thì ghi ngày gửi vào XMP", () => {
    const once = embed(src, META)!;
    const blank = new TextEncoder().encode("2026:12:22 14:30:05");
    const i = Array.from(once).findIndex((_, k) => blank.every((c, n) => once[k + n] === c));
    const undated = once.slice() as Bytes; undated.fill(32, i, i + 19);
    expect(count(embed(undated, META)!, 'photoshop:DateCreated="2026-12-22T14:30:05+07:00"')).toBe(1);
    expect(count(embed(once, META)!, "DateCreated")).toBe(0);
  });
  it("file cụt thì không làm hỏng: trả về null hoặc vẫn giữ nguyên dữ liệu gốc", () => {
    for (const n of [3, 12, 20, src.length - 1]) {
      const cut = src.slice(0, n) as Bytes;
      const out = embed(cut, META);
      if (out) expect(out.length).toBeGreaterThan(cut.length);
    }
  });
});

it("định dạng không hỗ trợ thì trả về null", () => {
  expect(embed(from64("R0lGODlhAQABAAAAACw="), META)).toBeNull();
  expect(embed(concat([1, 2, 3]), META)).toBeNull();
});
