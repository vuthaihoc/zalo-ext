import { beforeEach, describe, expect, it } from "vitest";
import type { Avatars, Bytes, ZaloConversation } from "../../src/core/types.ts";
import { AppError } from "../../src/core/errors.ts";
import { kindOf } from "../../src/core/usage.ts";
import { MediaError, type Deps, type ZaloSource } from "../../src/engine/types.ts";
import { say, ts, World } from "./kit.ts";

const TODAY = "2026-12-22", jpeg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, n]) as Bytes;
const at = (hash: string, sign = "1") => `https://s120-ava-talk.zadn.vn/a/b/${hash}.jpg?key=${sign}&time=${sign}`;

describe("Ảnh đại diện", () => {
  let w: World, urls: { people: Record<string, string>; groups: Record<string, string> }, got: string[], asked: { people: string[]; groups: string[] }[], reply: (url: string) => Bytes;
  const zalo = (): ZaloSource => ({ ...w.deps().zalo, avatars: async (people, groups) => {
    asked.push({ people, groups });
    const pick = (from: Record<string, string>, ids: string[]) => Object.fromEntries(ids.filter((i) => from[i]).map((i) => [i, from[i]!]));
    return { people: pick(urls.people, people), groups: pick(urls.groups, groups) };
  } });
  const run = (over: Partial<Deps> = {}, o = {}) => w.run("today", o, { zalo: zalo(), fetchMedia: async (url) => { got.push(new URL(url).pathname); return { bytes: reply(url), mime: "image/jpeg", from: url.includes("da-xoa") ? "https://s120-ava-talk.zadn.vn/default" : url }; }, ...over });
  const saved = () => w.store.json<Avatars>("999/avatars.json"), files = () => [...w.store.files.keys()].filter((k) => k.includes("/avatars/"));
  const user = (id: string, x: Partial<ZaloConversation> = {}): ZaloConversation => ({ key: id, id, type: "user", name: `U${id}`, blocked: false, last: null, ...x });
  beforeEach(() => {
    w = new World(); w.now = ts(TODAY, "20:00"); got = []; asked = []; reply = (u) => jpeg(u.length % 7);
    w.convs = [w.group("1", ts(TODAY)), user("42")];
    w.local.g1 = [say(1, ts(TODAY)), say(2, ts(TODAY, "11:00"), { from: "222", fromName: "C" })];
    urls = { people: { 999: at("toi"), 111: at("b"), 222: at("cc"), 42: at("bonhai"), 777: at("la") }, groups: { 1: at("nhom") } };
  });

  it("lưu ảnh của nhóm, người trong danh sách, người gửi và chính mình; không lấy người không liên quan", async () => {
    await run();
    const a = await saved();
    expect(Object.keys(a.people).sort()).toEqual(["111", "222", "42", "999"]);
    expect(a.groups["1"]).toMatchObject({ src: "/a/b/nhom.jpg", path: expect.stringMatching(/^media\/avatars\/g_1__[0-9a-f]{12}\.jpg$/) });
    for (const x of [...Object.values(a.people), ...Object.values(a.groups)]) expect(w.store.files.has(`999/${x.path}`)).toBe(true);
    expect(JSON.stringify(a)).not.toContain("key="); // chữ ký của Zalo không nằm lại trong kho
    expect(kindOf(`999/${a.groups["1"]!.path}`)).toBe("other");
  });

  it("chữ ký đổi thì không tải lại, đổi ảnh thì lưu thêm file mới và giữ file cũ", async () => {
    await run();
    const n = got.length, before = await saved(), json = w.store.files.get("999/avatars.json");
    urls.people[111] = at("b", "2");
    await run();
    expect(got).toHaveLength(n);
    expect(w.store.files.get("999/avatars.json")).toBe(json);
    urls.people[111] = at("anh-moi-hon");
    await run();
    expect(got.slice(n)).toEqual(["/a/b/anh-moi-hon.jpg"]);
    const after = await saved();
    expect(after.people[111]!.path).not.toBe(before.people[111]!.path);
    expect(files()).toEqual(expect.arrayContaining([`999/${before.people[111]!.path}`, `999/${after.people[111]!.path}`]));
  });

  it("ảnh hết hạn thì giữ ảnh cũ, trong ngày không thử lại, hôm sau thử lại", async () => {
    await run();
    const old = (await saved()).people[111]!.path;
    urls.people[111] = at("het-han"); got = [];
    const plain = reply;
    reply = (u) => { if (u.includes("het-han")) throw new MediaError("expired", "HTTP 404"); return plain(u); };
    await run(); await run();
    expect(got).toHaveLength(1);
    expect((await saved()).people[111]).toEqual({ path: old, src: "/a/b/het-han.jpg", tried: TODAY });
    w.now += 864e5; w.local.g1!.push(say(9, w.now - 1000)); reply = plain;
    await run();
    expect((await saved()).people[111]).toEqual({ path: expect.not.stringContaining(old!), src: "/a/b/het-han.jpg" });
  });

  it("ảnh đã xoá, Zalo trả về hình mặc định thay cho lỗi: vẫn giữ ảnh cũ", async () => {
    await run();
    const old = (await saved()).people[111]!.path, n = files().length;
    urls.people[111] = at("da-xoa");
    await run();
    expect((await saved()).people[111]).toEqual({ path: old, src: "/a/b/da-xoa.jpg", tried: TODAY });
    expect(files()).toHaveLength(n);
  });

  it("bỏ qua ảnh mặc định, địa chỉ hỏng, thứ không phải ảnh, và cuộc đang tắt hoặc bị chặn", async () => {
    urls = { people: { 999: "https://s120-ava-talk.zadn.vn/default", 111: "", 222: at("web"), 42: at("bonhai"), 43: at("tat"), 44: at("chan") }, groups: { 1: "https://" } };
    w.convs.push(user("43"), user("44", { blocked: true }));
    reply = (u) => (u.includes("web") ? new Uint8Array([60, 104, 116]) as Bytes : jpeg(1));
    await run({ rules: { u_43: { on: false } } });
    expect(asked[0]).toEqual({ people: ["999", "42"], groups: ["1"] });
    expect(await saved()).toMatchObject({ people: { 42: { path: expect.any(String) }, 222: { src: "/a/b/web.jpg", tried: TODAY } }, groups: {} });
    expect(Object.keys((await saved()).people).sort()).toEqual(["222", "42"]);
  });

  it("hỏng phần này thì tin nhắn vẫn lưu đủ; mất mạng thì thôi sớm", async () => {
    const report = await run({ zalo: { ...zalo(), avatars: async () => { throw new Error("Zalo đổi mã"); } } });
    expect(report).toMatchObject({ outcome: "done", errors: [], totals: { messages: 2 } });
    expect(w.store.files.has("999/avatars.json")).toBe(false);

    for (let i = 0; i < 40; i++) { w.convs.push(user(String(500 + i))); urls.people[500 + i] = at(`x${i}`); }
    reply = () => { throw new MediaError("failed", "lỗi mạng"); };
    expect(await run()).toMatchObject({ outcome: "done", errors: [] });
    expect(got.length).toBeLessThanOrEqual(10);
    expect(w.store.files.has("999/avatars.json")).toBe(false); // lượt sau thử lại ngay
  });

  it("mất kho giữa chừng thì cả lượt phải dừng", async () => {
    const write = w.store.write.bind(w.store);
    w.store.write = async (p, d) => { if (p.includes("/avatars/")) throw new AppError("missing", "Không thấy thư mục"); return write(p, d); };
    expect(await run()).toMatchObject({ outcome: "failed", error: { code: "missing" } });
  });

  it("kho có từ trước: xét người trong mục lục đúng một lần, và lần đó phải tới nơi", async () => {
    let called = 0, list: string[] = [];
    const known = async () => { called++; return list; };
    await run({ known }); // chưa mở Thư viện lần nào
    expect((await saved()).swept).toBeUndefined();
    list = ["777", "không phải số"];
    const plain = reply;
    reply = (u) => { if (u.includes("/la.jpg")) throw new MediaError("failed", "lỗi mạng"); return plain(u); };
    await run({ known });
    expect((await saved()).swept).toBeUndefined();
    reply = plain;
    await run({ known });
    expect(await saved()).toMatchObject({ swept: true, people: { 777: { path: expect.any(String) } } });
    await run({ known });
    expect(called).toBe(3);
    // Backup riêng một cuộc thì không xét cả kho
    w.store.files.delete("999/avatars.json");
    await run({ known }, { only: { key: "u_42", days: 1 } });
    expect(called).toBe(3);
    expect(Object.keys((await saved()).people).sort()).toEqual(["42", "999"]);
  });

  it("bấm Dừng khi đang tải thì ảnh đã lưu vẫn được ghi vào danh sách", async () => {
    const stop = new AbortController();
    for (let i = 0; i < 40; i++) { w.convs.push(user(String(500 + i))); urls.people[500 + i] = at(`x${i}`); }
    let n = 0;
    reply = () => { if (++n === 8) stop.abort(); return jpeg(n); };
    expect(await run({ signal: stop.signal })).toMatchObject({ outcome: "stopped" });
    const a = await saved();
    expect(Object.keys(a.people).length + Object.keys(a.groups).length).toBe(files().length);
    expect(files().length).toBeGreaterThan(0);
  });
});
