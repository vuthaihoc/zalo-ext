import { afterEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => vi.stubGlobal("__VERSION__", "thử")); // lúc build mới có
import { send } from "../../src/app/messages.ts";
import { alive, drop, say } from "../../src/zalo/alive.ts";

const cut = () => { throw new Error("Extension context invalidated."); };
afterEach(() => vi.unstubAllGlobals());

describe("Extension vừa được tải lại, phần cũ còn nằm trong trang Zalo", () => {
  it("biết là mình đã bị cắt, kể cả khi Chrome ném lỗi", () => {
    vi.stubGlobal("chrome", { runtime: { id: "a" } }); expect(alive()).toBe(true);
    vi.stubGlobal("chrome", { runtime: {} }); expect(alive()).toBe(false);
    vi.stubGlobal("chrome", {}); expect(alive()).toBe(false);
    vi.stubGlobal("chrome", { get runtime() { return cut(); } }); expect(alive()).toBe(false);
  });
  it("ngắt kết nối và gửi tin không ném lỗi, để việc tự dọn không bị đứt giữa chừng", () => {
    const port = { disconnect: cut, postMessage: cut };
    expect(() => { drop(port); say(port, 1); drop(null); }).not.toThrow();
  });
  it("send trả lỗi qua Promise chứ không ném ngay, để .catch bắt được", async () => {
    vi.stubGlobal("chrome", { runtime: { sendMessage: cut } });
    await expect(send({ to: "bg", type: "closing" }).catch(() => "bắt được")).resolves.toBe("bắt được");
  });
});
