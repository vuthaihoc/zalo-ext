import { describe, expect, it, vi } from "vitest";
import type { LiveState } from "../../src/app/live.ts";

vi.stubGlobal("__VERSION__", "thử"); // lúc build mới có
const { liveLine } = await import("../../src/ui/library/Live.tsx");

const line = (s: LiveState) => { const { text, act } = liveLine(s, "999"); return act ? `${text} [${act[0]}]` : text; }, bad = (code: Extract<LiveState, { at: "trouble" }>["code"]) => line({ at: "trouble", code, message: "chi tiết" });

describe("Dòng trạng thái của Live mode", () => {
  it("nói đúng tình trạng, và đưa đúng nút", () => {
    expect([line({ at: "off" }), line({ at: "watching" }), line({ at: "saving" }), line({ at: "waiting" })]).toEqual(["Không theo dõi Zalo", "Đang theo dõi Zalo", "Đang lưu tin mới…", "Đợi lượt đang chạy xong"]);
    expect([bad("no-zalo"), bad("login"), bad("permission"), bad("network")]).toEqual(["Chưa mở Zalo [Mở Zalo]", "Zalo chưa đăng nhập [Mở Zalo]", "Chưa ghi được vào nơi lưu [Xem nơi lưu]", "Chưa ghi được vào nơi lưu [Xem nơi lưu]"]);
    expect([bad("consent"), bad("no-backup"), bad("changed"), bad("other")]).toEqual(["Bạn chưa đồng ý cho đọc Zalo", "Tài khoản này chưa có trong kho", "Chưa đọc được Zalo", "Đang lỗi, sẽ tự thử lại"]);
  });
  it("Zalo đang mở tài khoản khác với tài khoản đang xem", () => {
    expect(line({ at: "watching", account: { id: "12345678", name: "A" } })).toBe("Zalo đang mở tài khoản khác (…5678)");
    expect(line({ at: "watching", account: { id: "999", name: "A" }, savedAt: new Date(2026, 11, 24, 9, 5).getTime() })).toBe("Đang theo dõi, lưu lúc 09:05");
  });
});
