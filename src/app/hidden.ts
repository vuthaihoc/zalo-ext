/** Zalo Web chạy ẩn trong trang ngầm, cho lượt tự động lúc Zalo đang đóng: không có tab nào, dùng chung đăng nhập và dữ liệu với Zalo ở tab. Chỉ mở trong lúc cần, vì Zalo chỉ nhận tin ở một nơi mỗi lúc. */
import { Line } from "../zalo/line.ts";
import { HIDDEN, limitOf, ZALO_URL, type Command, type Reply } from "../zalo/protocol.ts";

/** out: Zalo đang ở trang đăng nhập. dead: trang tải xong mà không phải Zalo, thường là mất mạng. */
export type HiddenState = "none" | "loading" | "on" | "out" | "dead";
/** Trang đăng nhập có thể chỉ hiện thoáng qua rồi tự về Zalo */
const SURE = 3000;
/** Mã của ta được nạp trước khi trang tải xong, nên tải xong từng này mà chưa thấy gì thì sẽ không thấy nữa */
const LATE = 8000;
const NONE: Reply = { ok: false, code: "no-zalo", error: "Mất kết nối với Zalo." };
export class HiddenZalo {
  private line = new Line(HIDDEN);
  private frame = document.createElement("iframe");
  private outAt = 0;
  private loadedAt = 0;
  constructor() {
    this.frame.name = HIDDEN; // để bridge.ts biết mình nằm ở đâu
    this.frame.width = "1280"; this.frame.height = "800";
    this.frame.src = ZALO_URL;
    this.frame.addEventListener("load", () => { this.loadedAt = Date.now(); });
    document.body.append(this.frame);
  }
  signedOut() { this.outAt = Date.now(); }
  get state(): HiddenState {
    if (this.line.on) { this.outAt = 0; return "on"; }
    const now = Date.now();
    return this.outAt && now - this.outAt > SURE ? "out" : !this.outAt && this.loadedAt && now - this.loadedAt > LATE ? "dead" : "loading";
  }
  async ask(cmd: Command, args: unknown): Promise<Reply> {
    if (this.state === "out") return { ok: false, code: "login", error: "Zalo chưa đăng nhập." };
    let t: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Reply>((ok) => { t = setTimeout(ok, limitOf(cmd) + 5000, { ok: false, code: "silent", error: "Zalo không trả lời." } satisfies Reply); });
    try { return await Promise.race([this.line.ask(cmd, args).then((r) => r ?? NONE), late]); } finally { clearTimeout(t); }
  }
  close() { this.frame.remove(); this.line.close(); }
}
