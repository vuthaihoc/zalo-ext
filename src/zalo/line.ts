/** Đường dây tới khung Zalo nhúng trong một trang của extension: side panel, hoặc trang ngầm. Khung đó không thuộc tab nào nên phải tự nối ra, xem bridge.ts. */
import type { Command, Reply } from "./protocol.ts";

export class Line {
  private port: chrome.runtime.Port | null = null;
  private waiting = new Map<number, (r: Reply | undefined) => void>();
  private seq = 0;
  constructor(private name: string) { chrome.runtime.onConnect.addListener(this.join); }
  private join = (p: chrome.runtime.Port) => {
    if (p.name !== this.name) return;
    this.port = p;
    p.onMessage.addListener((m: { id: number; reply: Reply }) => { this.waiting.get(m.id)?.(m.reply); this.waiting.delete(m.id); });
    p.onDisconnect.addListener(() => { if (this.port === p) this.drop(); });
  };
  private drop() { this.port = null; const all = [...this.waiting.values()]; this.waiting.clear(); for (const done of all) done(undefined); }
  get on() { return !!this.port; }
  /** undefined: khung vừa đóng hoặc vừa tải lại */
  ask(cmd: Command, args: unknown): Promise<Reply | undefined> {
    const { port } = this, id = ++this.seq;
    if (!port) return Promise.resolve(undefined);
    return new Promise((done) => { this.waiting.set(id, done); port.postMessage({ id, cmd, args }); });
  }
  close() { chrome.runtime.onConnect.removeListener(this.join); this.drop(); }
}
