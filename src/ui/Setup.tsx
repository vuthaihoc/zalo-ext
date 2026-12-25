import { useEffect, useState, type ReactNode } from "react";
import { openPlace } from "../app/go.ts";
import { send, type Connected } from "../app/messages.ts";
import { readReady, READY_KEYS, type Ready } from "../app/ready.ts";
import type { StepKey } from "../core/ready.ts";
import { startRun, when } from "./hooks.ts";

export function useReady() {
  const [ready, set] = useState<Ready>();
  useEffect(() => {
    let alive = true;
    const load = () => void readReady().then((r) => { if (alive) set(r); });
    const hear = (c: Record<string, unknown>) => { if (READY_KEYS.some((k) => k in c)) load(); };
    load();
    chrome.storage.local.onChanged.addListener(hear);
    window.addEventListener("focus", load);
    return () => { alive = false; chrome.storage.local.onChanged.removeListener(hear); window.removeEventListener("focus", load); };
  }, []);
  return [ready, () => readReady().then(set)] as const;
}

const Mark = ({ ok }: { ok: boolean }) => (
  <svg className={ok ? "mark ok" : "mark"} viewBox="0 0 20 20" width="20" height="20" role="img" aria-label={ok ? "Đã xong" : "Chưa xong"}>
    <circle cx="10" cy="10" r="8.5" />{ok && <path d="M6.2 10.3l2.6 2.6 5-5.4" />}
  </svg>
);

type Text = { title: string; how?: ReactNode; act?: [string, () => void] };

/** Tự động backup đã sẵn sàng chưa; chưa thì còn thiếu gì và làm thế nào. */
export function Setup({ showZalo, choose, busy }: { showZalo: () => void; choose: () => void; /** Đang có lượt chạy */ busy?: boolean }) {
  const [r, reload] = useReady();
  const waiting = r?.steps.some((s) => s.key === "zalo" && !s.ok) ?? false;
  // Đăng nhập Zalo xong ở tab khác thì mục này tự có tick, không cần bấm gì
  useEffect(() => {
    if (!waiting) return;
    const look = () => { if (!document.hidden) void send<Connected>({ to: "bg", type: "connect" }).catch(() => {}); };
    look();
    const t = setInterval(look, 5000);
    return () => clearInterval(t);
  }, [waiting]);
  if (!r || (r.quiet && r.place)) return null;

  const { place, settings, daily } = r, next = daily?.next && daily.next > Date.now() ? when(daily.next) : null;
  const saveDaily = (x: Partial<typeof settings.daily>) => void chrome.storage.local.set({ settings: { ...settings, daily: { ...settings.daily, ...x } } });
  if (r.ok && daily?.missed && !busy) return (
    <section className="setup" role="status">
      <p><strong>Chưa backup được từ {when(daily.missed)} vì chưa vào được Zalo.</strong> Mở Zalo thì ZaloKeep Pro tự backup ngay.</p>
      <button className="main" onClick={showZalo}>Mở Zalo</button>
    </section>
  );
  if (r.ok) return (
    <section className="setup ready" role="status">
      <Mark ok /><p><strong>Tự động backup đã sẵn sàng.</strong> {next ? `Lần tới: ${next}.` : ""}</p>
    </section>
  );

  const write: Record<string, Text> = {
    done: { title: place?.kind === "s3" ? "Kết nối được tới kho S3" : __DRIVE__ && place?.kind === "drive" ? "Đã đăng nhập Google Drive" : "Tự ghi được, kể cả khi không mở trang nào" },
    later: { title: "Cho phép tự ghi", how: "Làm sau khi chọn nơi lưu." },
    connect: __DRIVE__ && place?.kind === "drive" ? { title: "Đăng nhập lại Google", how: "Google không còn nhận lần đăng nhập trước, nên chưa ghi lên Drive được. Tin mới vẫn được giữ tạm.", act: ["Mở trang Nơi lưu", () => void openPlace()] } : { title: "Cho phép kết nối tới kho S3", how: "Chrome đang chặn kết nối tới máy chủ của kho. Bấm nút rồi chọn Cho phép.", act: ["Cho phép", () => void place!.allow().then(reload, () => {})] },
    lost: { title: "Cho phép ghi vào thư mục", how: <>Mở trang Nơi lưu, bấm <b>Cho phép ghi lại</b>, rồi chọn <b>Cho phép mỗi lần truy cập</b> (Allow on every visit).</>, act: ["Mở trang Nơi lưu", () => void openPlace()] },
    "open-only": { title: "Cho phép ghi khi không mở trang nào", how: <>Hiện Chrome chỉ cho ghi khi còn mở trang của extension. Bấm nút, các trang này sẽ đóng rồi trang Nơi lưu mở lại. Ở đó bấm <b>Cho phép ghi lại</b> và chọn <b>Cho phép mỗi lần truy cập</b> (Allow on every visit).</>, act: ["Bắt đầu", () => void send({ to: "bg", type: "reopen" })] },
    check: { title: "Kiểm tra quyền ghi vừa cho phép", how: "Chrome chỉ cho biết kết quả khi mọi trang của extension đã đóng. Bấm nút để đóng, kiểm tra rồi tự mở lại, mất khoảng 10 giây.", act: ["Kiểm tra", () => void send({ to: "bg", type: "reopen" })] },
  };
  const texts: Record<StepKey, (ok: boolean, why?: string) => Text> = {
    place: (ok) => (ok ? { title: `Lưu vào ${place!.label}` } : { title: "Chọn nơi lưu", how: `Một thư mục trên máy bạn, ${__DRIVE__ ? "Google Drive, " : ""}hoặc kho S3 của bạn. Chỉ cần chọn một lần.`, act: ["Chọn nơi lưu", () => void openPlace()] }),
    write: (_, why) => write[why ?? "done"]!,
    zalo: (ok) => (ok ? { title: "Đã kết nối với Zalo" } : { title: "Đăng nhập Zalo Web", how: "Mở Zalo Web và đăng nhập. Đăng nhập xong thì mục này tự có tick xanh.", act: ["Mở Zalo", showZalo] }),
    choose: () => ({ title: "Chọn ít nhất một cuộc trò chuyện", how: "Mọi cuộc đang tắt nên không có gì để lưu.", act: ["Chọn nhóm", choose] }),
    on: (ok) => (ok ? { title: `Đã bật lịch${next ? `, lần tới ${next}` : ""}` } : { title: "Bật tự động backup", how: `Chạy ${settings.daily.every ? "nhiều lần trong ngày" : `mỗi ngày lúc ${settings.daily.time}`}. ${place ? "Đổi giờ, hoặc cho chạy cách vài giờ một lần, ở ngay bên dưới." : "Đổi giờ được sau, trong Cài đặt."}`, act: ["Bật", () => saveDaily({ on: true })] }),
    last: () => ({ title: "Lượt tự động gần nhất chưa xong", how: daily?.problem, act: ["Chạy lại ngay", () => void startRun(place && { place, state: "granted" }, async () => {}, "daily")] }),
  };
  const left = r.steps.filter((s) => !s.ok), first = left.find((s) => s.why !== "later")?.key;
  return (
    <section className="setup" aria-label="Tự động backup">
      <h2>{r.set ? "Tự động backup đang gặp lỗi" : `Còn ${left.length} việc để tự động backup chạy được`}</h2>
      <ul>
        {r.steps.map((s) => {
          const t = texts[s.key](s.ok, s.why);
          return (
            <li key={s.key} className={s.ok ? "ok" : ""}>
              <Mark ok={s.ok} />
              <div><p>{t.title}</p>{!s.ok && t.how && <small>{t.how}</small>}{!s.ok && t.act && <button className={s.key === first ? "main" : ""} onClick={t.act[1]}>{t.act[0]}</button>}</div>
            </li>
          );
        })}
      </ul>
      {!settings.daily.on && place && <button className="link" onClick={() => saveDaily({ skip: true })}>Tôi không cần tự động backup</button>}
    </section>
  );
}
