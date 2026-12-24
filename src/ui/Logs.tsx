import { useState } from "react";
import { lanes } from "../core/lanes.ts";
import { messageOf } from "../core/errors.ts";
import { loadPlace } from "../storage/place.ts";
import { saveText } from "./Seal.tsx";

/** Lượt chạy tay và lượt tự động có giờ ở đầu tên; lượt lặp lại và Live mode dùng lại vài chục tên, ghi đè mỗi ngày */
const RECENT = 40, stamped = (n: string) => /^\d{8}/.test(n);

/** Gộp nhật ký gần đây thành một file. Kho mã hoá thì đây là cách duy nhất để xem nhật ký mà không cần rclone. */
export function SaveLogs() {
  const [said, say] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    say("");
    try {
      const place = await loadPlace();
      if (!place) return say("Chưa chọn nơi lưu.");
      if ((await place.allowed()) !== "granted" && (await place.allow()) !== "granted") return say(place.need);
      const store = place.open(), all = (await store.list("_logs")).filter((n) => n.endsWith(".jsonl")).sort();
      const names = [...all.filter(stamped).slice(-RECENT), ...all.filter((n) => !stamped(n))];
      if (!names.length) return say("Chưa có nhật ký nào.");
      const parts = await lanes(6, names, async (n) => `=== ${n}\n${(await (await store.read(`_logs/${n}`))?.text()) ?? ""}`);
      saveText(parts.join("\n"), "ZaloKeep-nhat-ky.txt");
    } catch (e) { say(messageOf(e)); } finally { setBusy(false); }
  };
  return <><div className="row"><button disabled={busy} onClick={() => void save()}>{busy ? "Đang đọc…" : "Tải nhật ký gần đây"}</button></div>{said && <p className="hint" role="status">{said}</p>}</>;
}
