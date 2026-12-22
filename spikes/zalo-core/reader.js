// Chạy trong trang Zalo (MAIN world). CHỈ ĐỌC: không gửi tin, không ghi, không gọi API mạng của Zalo.
(() => {
  const MAX_TIME = "9999999999999999";
  const DAY = 864e5;
  let req;

  /** Lấy hàm nạp module của webpack 4 bằng một module rỗng do ta thêm vào. */
  function webpack() {
    if (req) return req;
    const queue = window.webpackJsonp;
    if (!queue) throw new Error("Không thấy webpackJsonp.");
    const id = `khochat-${Math.random().toString(36).slice(2)}`;
    queue.push([[id], { [id]: (_m, _e, r) => { req = r; } }, [[id]]]);
    if (!req) throw new Error("webpack không trả về hàm nạp module.");
    return req;
  }

  /** Tìm module theo đặc điểm, không theo mã, vì mã đổi mỗi bản Zalo. */
  function find(test) {
    for (const m of Object.values(webpack().c ?? {})) {
      const e = m?.exports;
      if (!e || (typeof e !== "object" && typeof e !== "function")) continue;
      try { const hit = test(e); if (hit) return hit; } catch { /* getter của module chưa sẵn sàng */ }
    }
  }
  const memo = {};
  const lazy = (key, make) => (memo[key] ??= make());

  const dbClass = () => lazy("db", () => find((e) => typeof e.default?.getInstance === "function" && /createQueryBuilder/.test(String(e.default.getInstance)) && e.default));
  const types = () => lazy("types", () => find((e) => e.MSG_PHOTO_2 !== undefined && e.MSG_FILE !== undefined && Object.fromEntries(Object.entries(e).filter(([k, v]) => /^MSG_[A-Z0-9_]+$/.test(k) && typeof v !== "object")))) ?? {};
  const maxId = () => lazy("maxId", () => find((e) => Object.values(e).find((v) => v && typeof v === "object" && typeof v.MAX_MSG_ID === "string")?.MAX_MSG_ID)) ?? "99999999999999999999";
  // Cùng module còn có hằng số trạng thái (MSG_SENT = 1) và loại phụ, trùng số với loại tin (MSG_TEXT = 1).
  const NOT_A_TYPE = /^MSG_(SEEN|DELIVERED|LOCAL|SENT|FAIL|CANCEL|READ|AFTER_READ|PHOTO_THUMB_DONE|SUBTYPE_\w+)$/;
  const typeName = (t) => Object.entries(types()).find(([k, v]) => String(v) === String(t) && !NOT_A_TYPE.test(k))?.[0] ?? `loại ${t}`;
  const photoTypes = () => new Set(["MSG_PHOTO", "MSG_PHOTO_2"].map((k) => String(types()[k])));

  function core() {
    const c = dbClass();
    if (!c) throw new Error("Không tìm thấy lớp dữ liệu của Zalo.");
    const db = c.getInstance();
    if (typeof db?.Core?.Message?.getAll !== "function") throw new Error("Lớp dữ liệu không có Core.Message.getAll.");
    return db.Core;
  }

  const limitTime = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`Quá ${ms / 1000} giây: ${what}`)), ms))]);

  /** Tin của một cuộc trò chuyện trong khoảng [from, to], tính bằng mili giây. */
  function messages(conv, { from = 0, to, limit, dir = "next", predicate, lg = true } = {}) {
    return limitTime(core().Message.getAll(
      { from: [conv, from ? String(from) : "", ""], to: [conv, to ? String(to) : MAX_TIME, maxId()], excludeFrom: false, excludeTo: false },
      { index: "userId_sendDttm_msgId", partition: conv, direction: dir, limit, predicate, useLGKeyRange: lg },
    ), 20000, "đọc tin nhắn").then((r) => r ?? []);
  }
  const convIds = async () => ((await limitTime(core().Conversation.getAll(), 20000, "đọc danh sách cuộc trò chuyện")) ?? []);
  const isGroup = (id) => /^g/.test(id);
  const startOfDay = (offset = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return +d; };

  async function pool(items, n, fn) {
    const out = []; let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
    return out;
  }

  // ---- Mô tả hình dạng dữ liệu, không kèm giá trị ----
  const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "string" ? (v === "" ? "chuỗi rỗng" : /^\d+$/.test(v) ? `chuỗi số ${v.length}` : "chuỗi") : typeof v);
  function shape(rows) {
    const out = {};
    for (const r of rows) for (const [k, v] of Object.entries(r ?? {})) {
      if (!/^[A-Za-z_]\w{0,30}$/.test(k) || /\d{5}/.test(k)) continue; // khoá có thể là mã người dùng
      const t = kind(v); (out[k] ??= {})[t] = (out[k][t] ?? 0) + 1;
    }
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Object.entries(v).map(([t, n]) => `${t}×${n}`).join(", ")]));
  }
  const month = (ms) => day(Number(ms))?.slice(0, 7) ?? "?";
  // Kho của Zalo mã hoá nội dung thành chuỗi có ký tự điều khiển; loại base64 phòng khi đổi cách.
  const encrypted = (s) => /[\u0000-\u0008\u000e-\u001f]/.test(s) || s.length >= 24 && s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);

  // ---- Lệnh ----
  const commands = {
    health() {
      const out = { visibility: document.visibilityState, inFrame: window !== top, width: innerWidth, loadedMs: Math.round(performance.now()), bundles: [...document.scripts].map((s) => s.src.split("/").pop()).filter((s) => /render|main/.test(s)) };
      try {
        out.modules = Object.keys(webpack().c ?? {}).length;
        out.database = !!dbClass(); out.messageTypes = Object.keys(types()).length; out.maxIdLength = maxId().length;
        if (out.database) { core(); out.core = true; }
      } catch (e) { out.error = e.message; }
      return out;
    },

    /** 0.6: đếm nhanh, dùng cho tab nền. */
    async quick() {
      const h = commands.health(); const t = performance.now();
      const convs = await convIds();
      const today = await pool(convs, 4, (c) => messages(c.userId, { from: startOfDay() }));
      return { visibility: h.visibility, loadedMs: h.loadedMs, convs: convs.length, todayMessages: today.flat().length, ms: Math.round(performance.now() - t) };
    },

    /** 0.1 và 0.3. */
    async overview(_, progress) {
      const t0 = performance.now();
      const C = core(); const convs = await convIds(); const ids = convs.map((c) => c.userId).filter(Boolean);
      const [friends, groups, previews] = await Promise.all(["Friend", "Group", "PreviewMsg"].map((k) => limitTime(Promise.resolve(C[k].getAll()), 20000, k).catch((e) => ({ error: e.message }))));
      const arr = (x) => (Array.isArray(x) ? x : []);
      const named = new Set([...arr(friends), ...arr(groups)].filter((x) => x.displayName || x.dName || x.zaloName || x.name).map((x) => String(x.userId)));

      const week = []; const oldest = { nhóm: {}, "cá nhân": {} }; let empty = 0; let lgDiff = 0;
      await pool(ids, 4, async (id, i) => {
        const [rows, first] = [await messages(id, { from: startOfDay(-6) }), (await messages(id, { limit: 1 }))[0]];
        if (i < 20) lgDiff += Math.abs(rows.length - (await messages(id, { from: startOfDay(-6), lg: false }).catch(() => [])).length);
        week.push(...rows);
        const box = oldest[isGroup(id) ? "nhóm" : "cá nhân"];
        if (first) { const m = month(first.sendDttm); box[m] = (box[m] ?? 0) + 1; } else empty++;
        if (i % 20 === 0) progress(`Đọc ${i + 1}/${ids.length} cuộc trò chuyện`);
      });

      const texts = week.map((m) => m.message).filter((m) => typeof m === "string" && m);
      const byType = {};
      for (const m of week) { const b = (byType[typeName(m.msgType)] ??= { n: 0, rows: [] }); b.n++; if (m.message && typeof m.message === "object") b.rows.push(m.message); }
      const inRange = (a, b) => week.filter((m) => Number(m.sendDttm) >= a && Number(m.sendDttm) < b).length;
      return {
        conversations: { total: convs.length, groups: ids.filter(isGroup).length, withName: ids.filter((i) => named.has(String(i))).length, empty, fields: shape(convs) },
        tables: { friends: arr(friends).length || friends?.error, groups: arr(groups).length || groups?.error, previews: arr(previews).length || previews?.error, friendFields: shape(arr(friends).slice(0, 200)), groupFields: shape(arr(groups).slice(0, 200)) },
        messages: { last7days: week.length, today: inRange(startOfDay(), Infinity), yesterday: inRange(startOfDay(-1), startOfDay()), fields: shape(week.slice(0, 3000)), idBeyond2p53: week.filter((m) => Number(m.msgId) > Number.MAX_SAFE_INTEGER).length, duplicateIds: week.length - new Set(week.map((m) => `${m.toUid}|${m.fromUid}|${m.msgId}`)).size, countDiffWithoutLG: lgDiff },
        decrypted: { textMessages: texts.length, lookEncrypted: texts.filter(encrypted).length, senderNameEncrypted: week.filter((m) => typeof m.dName === "string" && encrypted(m.dName)).length },
        byType: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, { n: v.n, content: shape(v.rows.slice(0, 300)) }])),
        oldestMonth: oldest, ms: Math.round(performance.now() - t0),
      };
    },

    /** 0.8: đường dẫn ảnh mới và cũ. Chỉ trả cho bảng điều khiển để tải thử, không đưa vào báo cáo. */
    async photos({ max = 60 }) {
      const want = photoTypes(); const predicate = (m) => want.has(String(m?.msgType)); const out = [];
      for (const c of (await convIds()).slice(0, 80)) {
        if (out.length >= max) break;
        for (const dir of ["prev", "next"]) for (const m of await messages(c.userId, { dir, limit: 4, predicate })) {
          const p = m.message ?? {};
          const urls = Object.fromEntries(["oriUrl", "hdUrl", "normalUrl", "thumbUrl", "thumb"].filter((k) => /^https?:/.test(p[k] ?? "")).map((k) => [k, p[k]]));
          if (Object.keys(urls).length && !out.some((x) => x.id === m.msgId)) out.push({ id: m.msgId, age: Math.floor((Date.now() - Number(m.sendDttm)) / DAY), urls });
        }
      }
      return out;
    },

    /** Backup hôm nay có sót không: tin cuối của mỗi cuộc trò chuyện (bảng xem trước) đã nằm trong kho tin nhắn chưa. */
    async coverage() {
      const rows = (await limitTime(core().PreviewMsg.getAll(), 20000, "đọc tin cuối")) ?? []; const out = {};
      await pool(rows, 4, async (p) => {
        const t = Number(p.messageTime); const age = (startOfDay(1) - t) / DAY;
        const b = (out[!t ? "không rõ giờ" : age <= 1 ? "hôm nay" : age <= 7 ? "2–7 ngày" : age <= 30 ? "8–30 ngày" : "cũ hơn"] ??= { conversations: 0, lastMessageInStore: 0, newerInStore: 0, missing: 0, storeEmpty: 0, missingByType: {} });
        b.conversations++;
        const [last] = await messages(String(p.convId), { dir: "prev", limit: 1 });
        if (last && String(last.msgId) === String(p.msgId)) b.lastMessageInStore++;
        else if (last && Number(last.sendDttm) >= t) b.newerInStore++;
        else { b.missing++; if (!last) b.storeEmpty++; const k = typeName(p.messageType); b.missingByType[k] = (b.missingByType[k] ?? 0) + 1; }
      });
      return { lastMessages: rows.length, byAge: out };
    },

    /**
     * 0.2 và 0.3: cuộn cuộc trò chuyện ĐANG MỞ lên trên. Có hai chặng: hết tin sẵn có trong máy, rồi mới tới tin Zalo phải tải về.
     * Dừng khi 3 lần liền không có gì mới, đã tải thêm được 6 lượt (đủ để kết luận), hoặc quá 4 phút.
     */
    async scroll({ rounds = 150 }, progress) {
      const view = document.getElementById("messageView");
      if (!view) throw new Error("Chưa mở cuộc trò chuyện nào.");
      const id = openConversation(view);
      if (!id) throw new Error("Không xác định được cuộc trò chuyện đang mở.");
      const box = scroller(view);
      if (!box) throw new Error("Không tìm thấy vùng cuộn.");
      // Trên màn hình, Zalo gắn tin theo cliMsgId chứ không phải msgId.
      const measure = async () => { const all = await messages(id); return { count: all.length, oldest: all[0] ? Number(all[0].sendDttm) : null, first: String(all[0]?.cliMsgId), ids: new Set(all.map((m) => String(m.cliMsgId))) }; };
      const onScreen = () => [...view.querySelectorAll('[id^="bb_msg_id_"]')].map((e) => e.id.slice(10));
      const older = (x, y) => (x.oldest ?? Infinity) < (y.oldest ?? Infinity);

      const start = performance.now(); const before = await measure(); const steps = []; const seen = new Set(onScreen());
      let still = 0, last = before, localEnd = before.count ? null : 0, loads = 0, i = 0, stopped = "đủ số lần cuộn";
      for (; i < rounds; i++) {
        if (still >= 3) { stopped = "3 lần liền không có gì mới"; break; }
        if (loads >= 6) { stopped = "đã tải thêm 6 lượt, đủ kết luận"; break; }
        if (performance.now() - start > 24e4) { stopped = "quá 4 phút"; break; }
        const h = box.scrollHeight; const t = performance.now(); const local = localEnd === null;
        box.scrollTop = 1; box.scrollTop = 0; box.dispatchEvent(new Event("scroll", { bubbles: true }));
        while (performance.now() - t < 6000) { await sleep(100); if (box.scrollHeight !== h) break; }
        await sleep(local ? 300 : 800 + Math.random() * 1700); // còn đọc trong máy thì không phải giãn nhịp
        onScreen().forEach((x) => seen.add(x));
        const now = await measure(); const moved = box.scrollHeight !== h;
        if (older(now, last)) { loads++; localEnd ??= i; }
        else if (local && seen.has(before.first)) localEnd = i + 1;
        still = older(now, last) || moved ? 0 : still + 1;
        if (!local || older(now, last) || !moved) steps.push({ round: i + 1, ms: Math.round(performance.now() - t), added: now.count - last.count, oldest: day(now.oldest), screenGrew: moved });
        last = now; progress(`Cuộn ${i + 1}: ${localEnd === null ? "đang đi qua tin có sẵn" : "đã hết tin có sẵn"}, ${now.count} tin, cũ nhất ${day(now.oldest)}`);
      }
      const ids = [...seen];
      return { kind: isGroup(id) ? "nhóm" : "cá nhân", before: { count: before.count, oldest: day(before.oldest) }, after: { count: last.count, oldest: day(last.oldest) }, rounds: i, roundsToLocalEnd: localEnd, loadsOfOlder: loads, stopped, seenOnScreen: ids.length, seenAlsoInStore: ids.filter((x) => last.ids.has(x)).length, seconds: Math.round((performance.now() - start) / 1000), steps };
    },
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const day = (ms) => (ms ? new Date(ms).toLocaleDateString("sv-SE") : null);
  const fiberOf = (el) => el[Object.keys(el).find((k) => /^__react(InternalInstance|Fiber)\$/.test(k))];
  function openConversation(view) {
    for (let f = fiberOf(view), i = 0; f && i < 60; f = f.return, i++) {
      const id = f.memoizedProps?.conversation?.userId;
      if (id) return String(id);
    }
  }
  function scroller(view) {
    const inner = document.getElementById("messageViewScroll");
    const all = [...(inner ? ancestors(inner, view) : []), ...view.querySelectorAll("*")];
    return all.find((e) => e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY));
  }
  function ancestors(el, stop) { const out = []; for (; el; el = el.parentElement) { out.push(el); if (el === stop) break; } return out; }

  document.addEventListener("khochat:req", async (ev) => {
    const { id, cmd, args } = JSON.parse(ev.detail);
    const send = (o) => document.dispatchEvent(new CustomEvent("khochat:res", { detail: JSON.stringify({ id, ...o }) }));
    try { send({ ok: true, value: await commands[cmd](args ?? {}, (text) => send({ progress: text })) }); }
    catch (e) { send({ ok: false, error: String(e?.message ?? e).replace(/https?:\S+/g, "<url>").replace(/\d{5,}/g, "#").slice(0, 300) }); }
  });
})();
