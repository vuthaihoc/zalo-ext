import { describe, expect, it } from "vitest";
import type { Job } from "../../src/app/messages.ts";
import type { ConversationInfo } from "../../src/core/types.ts";
import { choices } from "../../src/ui/choices.ts";

const group = { id: "1", type: "group" as const, blocked: false }, user = { id: "5", type: "user" as const, blocked: false };
const info = (messages: number, end?: "end" | "limit" | "local" | "stuck") => ({ totals: { messages, images: 0, files: 0, days: 1 }, ...(end && { history: { from: "2026-01-01", end, at: "2026-12-22" } }) }) as unknown as ConversationInfo;
const job = (key?: string): Job => ({ kind: "one", startedAt: 0, progress: null, ...(key && { only: { key, days: 8 } }) });

describe("bảng nhỏ ở đầu cuộc trò chuyện", () => {
  it("chưa lưu gì: backup được, chưa có gì để xem", () => {
    expect(choices(group, null, null)).toEqual({ own: false, backup: true, read: false, all: "Lấy toàn bộ tin cũ", note: null });
    expect(choices(user, null, null).all).toBe("Lưu mọi tin có trên máy này"); // Zalo không giữ tin cũ của chat cá nhân
  });
  it("đã tới tin đầu tiên thì thôi mời lấy tin cũ; mới tới mốc hoặc dở dang thì vẫn mời", () => {
    expect(choices(group, info(9, "end"), null)).toMatchObject({ read: true, all: null });
    for (const e of ["limit", "stuck"] as const) expect(choices(group, info(9, e), null).all).toBeTruthy();
    expect(choices(user, info(9, "local"), null).all).toBeTruthy(); // sau này đồng bộ thêm từ điện thoại
  });
  it("đang có lượt chạy: không bấm chồng, và chỉ nói đợi khi đó là lượt của cuộc khác", () => {
    expect(choices(group, info(9), job("g_1"))).toMatchObject({ own: true, backup: false, read: true, note: null });
    expect(choices(group, info(9), job("g_2"))).toMatchObject({ own: false, backup: false, note: expect.stringContaining("lượt backup khác") });
    expect(choices(group, info(9), job()).own).toBe(false); // backup tất cả
  });
  it("bật Chặn chia sẻ: không backup, nhưng vẫn xem được phần đã lưu trước đó", () => {
    expect(choices({ ...group, blocked: true }, info(9), null)).toMatchObject({ backup: false, read: true, all: null, note: expect.stringContaining("Chặn chia sẻ") });
  });
});
