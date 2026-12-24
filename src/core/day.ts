/** Mọi phép tính ngày dùng múi giờ của kho, không dùng múi giờ của máy. */
const formats = new Map<string, Intl.DateTimeFormat>();

function parts(ts: number, tz: string) {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    formats.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(ts).map((x) => [x.type, x.value])) as Record<string, string>;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}

export const dayOf = (ts: number, tz: string) => parts(ts, tz).date;

function offsetMs(ts: number, tz: string) {
  const p = parts(ts, tz);
  return Date.parse(`${p.date}T${p.time}Z`) - Math.floor(ts / 1000) * 1000;
}

/** 2026-12-22T14:30:05+07:00 */
export function isoLocal(ts: number, tz: string) {
  const p = parts(ts, tz);
  const m = Math.round(offsetMs(ts, tz) / 60000);
  const abs = Math.abs(m);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.date}T${p.time}${m < 0 ? "-" : "+"}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** 20261222-143005 */
export function fileStamp(ts: number, tz: string) {
  const p = parts(ts, tz);
  return `${p.date.replaceAll("-", "")}-${p.time.replaceAll(":", "")}`;
}

export function startOfDay(day: string, tz: string) {
  const utc = Date.parse(`${day}T00:00:00Z`);
  // Tính hai lần vì độ lệch ở lần đầu có thể thuộc về bên kia của mốc đổi giờ
  const first = utc - offsetMs(utc, tz);
  return utc - offsetMs(first, tz);
}

/** Cộng ngày theo lịch, không theo 24 giờ */
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Thêm một khoảng ngày vào danh sách, nối các khoảng liền nhau. */
export function addCoverage(list: { from: string; to: string }[], from: string, to: string) {
  const out: { from: string; to: string }[] = [];
  for (const r of [...list, { from, to }].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = out.at(-1);
    if (last && r.from <= addDays(last.to, 1)) { if (r.to > last.to) last.to = r.to; } else out.push({ ...r });
  }
  return out;
}
/** Ngày đầu tháng, lùi lại chừng này tháng */
export function monthsAgo(day: string, n: number) { const [y, m] = day.split("-").map(Number) as [number, number], at = y * 12 + m - 1 - n; return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}-01`; }
