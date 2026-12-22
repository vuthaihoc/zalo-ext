import { RW, errText, loadHandle, writeAndVerify } from "./shared.js";

chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.to !== "offscreen") return;
  run(m).then(reply);
  return true;
});

async function run({ entry, history }) {
  const t0 = performance.now();
  const out = { perm: null, ok: false };
  try {
    const dir = await loadHandle();
    if (!dir) return { perm: "chưa chọn", ok: null };
    out.dir = dir.name;
    out.perm = await dir.queryPermission(RW);
    // Cố ý vẫn thử ghi khi quyền không phải "granted", để biết Chrome trả lỗi gì.
    const stamp = entry.t.slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    const name = `tu-dong__phien-${entry.session}__${stamp}.txt`;
    await writeAndVerify(dir, name, `Ghi tự động, không ai bấm.\n${JSON.stringify(entry)}\n`);
    out.ok = true;
    out.file = name;
    const now = { ...entry, ...out };
    await writeAndVerify(dir, "nhat-ky-0.9.json",
      JSON.stringify({ ua: navigator.userAgent, grants: history.grants ?? [], log: [...(history.log ?? []), now] }, null, 1));
  } catch (e) {
    out.error = errText(e);
  }
  out.ms = Math.round(performance.now() - t0);
  return out;
}
