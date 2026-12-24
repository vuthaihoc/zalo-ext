import { afterEach, describe, expect, it, vi } from "vitest";
import { kindOf, tally } from "../../src/core/usage.ts";
import { measure } from "../../src/engine/usage.ts";
import { cleanConfig, S3Store } from "../../src/storage/s3.ts";
import type { ListedStore } from "../../src/storage/store.ts";
import { sizeOf } from "../../src/ui/library/parts.tsx";
import { roomText } from "../../src/ui/room.ts";

afterEach(() => vi.unstubAllGlobals());

describe("Dung lượng", () => {
  it("chia theo loại dựa vào đường dẫn", () => {
    expect(["9/media/images/a.jxl", "9/media/videos/a.mp4", "9/media/voices/a.m4a", "9/media/files/a.pdf", "9/conversations/g_1__x/2026/2026-12-22.json", "9/conversations/g_1__x/info.json", "9/backup.json", "9/_runs/a.json", "_logs/a.jsonl"].map(kindOf))
      .toEqual(["images", "videos", "voices", "files", "messages", "messages", "other", "other", "other"]);
  });
  it("tổng luôn bằng cộng các loại", () => {
    const u = tally([{ path: "9/media/images/a.jpg", size: 100 }, { path: "9/media/images/b.jpg", size: 50 }, { path: "9/backup.json", size: 7 }]);
    expect(u).toMatchObject({ files: 3, bytes: 157, kinds: { images: { files: 2, bytes: 150 }, other: { files: 1, bytes: 7 }, videos: { files: 0, bytes: 0 } } });
    expect(Object.values(u.kinds).reduce((a, k) => a + k.bytes, 0)).toBe(u.bytes);
    expect(tally([])).toMatchObject({ files: 0, bytes: 0 });
  });
  it("chỉ đếm file backup, bỏ qua thứ khác của người dùng trong cùng thư mục", async () => {
    const all: Record<string, number> = { "9/backup.json": 2, "9/media/images/a.jpg": 30, "9/media/images/.DS_Store": 9, "9/media/images/dut.jpg": 0, "_logs/1.jsonl": 5, "2024/anh-cuoi.jpg": 1000, "ghi-chu.txt": 1000 };
    const store = {
      list: async (d: string) => [...new Set(Object.keys(all).filter((k) => k.startsWith(d && `${d}/`)).map((k) => k.slice(d ? d.length + 1 : 0).split("/")[0]!))],
      files: async (d: string) => Object.entries(all).filter(([k]) => k.startsWith(`${d}/`)).map(([path, size]) => ({ path, size, mark: "" })),
    } as unknown as ListedStore;
    expect(await measure(store)).toMatchObject({ files: 3, bytes: 37 });
  });
  it("trên S3: đếm đủ khi có hơn 1.000 file, và báo lỗi khi máy chủ từ chối", async () => {
    const files = [["x/111/backup.json", 300], ["x/_logs/a.jsonl", 1000], ["x/anh-rieng/khac.jpg", 9e9], ...Array.from({ length: 1200 }, (_, i) => [`x/111/media/images/${String(i).padStart(5, "0")}.jxl`, 1000])] as [string, number][];
    let pages = 0;
    vi.stubGlobal("fetch", async (at: string) => {
      const q = new URL(at).searchParams, prefix = q.get("prefix") ?? "", from = Number(q.get("continuation-token") ?? 0), dirs = new Set<string>();
      if (from) pages++;
      const found = files.filter(([k]) => k.startsWith(prefix)).filter(([k]) => { const cut = k.indexOf("/", prefix.length); if (!q.get("delimiter") || cut < 0) return true; dirs.add(k.slice(0, cut + 1)); return false; });
      return new Response(`<ListBucketResult><IsTruncated>${found.length > from + 1000}</IsTruncated><NextContinuationToken>${from + 1000}</NextContinuationToken>${found.slice(from, from + 1000).map(([k, n]) => `<Contents><Key>${k}</Key><Size>${n}</Size></Contents>`).join("")}${[...dirs].map((d) => `<CommonPrefixes><Prefix>${d}</Prefix></CommonPrefixes>`).join("")}</ListBucketResult>`);
    });
    const s = new S3Store(cleanConfig({ endpoint: "https://s3.vi-du.invalid", region: "", bucket: "kho", prefix: "x", accessKeyId: "a", secretAccessKey: "b" }), undefined, async () => {});
    expect(await measure(s)).toMatchObject({ files: 1202, bytes: 1_201_300, kinds: { images: { files: 1200, bytes: 1_200_000 } } });
    expect(pages).toBe(1);
    vi.stubGlobal("fetch", async () => new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 }));
    await expect(measure(s)).rejects.toThrow();
  });
  it("chỗ trống của Google Drive: còn dưới 1 GB thì cảnh báo", () => {
    const limit = 15 * 1024 ** 3, at = (free: number) => roomText({ limit, used: limit - free });
    expect(at(2.1 * 1024 ** 3)).toEqual({ text: "Tài khoản Google còn trống 2,1 GB trên 15 GB, dùng chung với Gmail và Google Photos.", low: false });
    expect(at(300 * 1024 ** 2)).toMatchObject({ low: true }); expect(at(300 * 1024 ** 2).text).toContain("chỉ còn trống 300 MB trên 15 GB");
    for (const free of [0, -5e6]) { expect(at(free).low).toBe(true); expect(at(free).text).toContain("đã hết 15 GB"); }
  });
  it("ghi đơn vị dễ đọc", () => {
    expect([1, 2048, 1536 * 1024, 369 * 1024 ** 2, 1023.9 * 1024 ** 2, 12.345 * 1024 ** 3].map(sizeOf)).toEqual(["1 KB", "2 KB", "1,5 MB", "369 MB", "1 GB", "12,35 GB"]);
  });
});
