import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import type { LastRun, Roster, ToPages } from "../../app/messages.ts";
import { messageOf } from "../../core/errors.ts";
import { openCache } from "../../library/cache.ts";
import { accountsIn, addWords, doze, hungry, openArchive, refreshArchive, wake, type Archive, type Loading, type Needed } from "../../library/library.ts";
import type { Store } from "../../storage/store.ts";
import { useStored } from "../hooks.ts";

/** Đang cần tin từ ngày nào tới ngày nào, của mọi cuộc hay chỉ một cuộc. Kho lớn thì chỉ mở sẵn vài năm gần đây, xem library.ts */
export interface Need { since?: string; until?: string; only?: string }
const wants = (needs: Need[]): Needed => (c, y) => needs.some((n) => (!n.only || n.only === c.key) && (!n.since || y >= n.since.slice(0, 4)) && (!n.until || y <= n.until.slice(0, 4)));

export interface Library { /** Đang mở thêm năm này */ waking: string | null; archive: Archive | null; accounts: string[]; loading: Loading | null; problem: string | null; choose: (account: string) => void; reload: () => void }

/** Hai lần vẽ lại do Live mode cách nhau ít nhất chừng này: kho lớn thì mỗi lần vẽ phải quét lại mọi tin */
const REST = 1500;
/** Cứ chừng này lại bỏ khỏi bộ nhớ những năm không còn cần */
const TIDY = 60_000;

/** Mở mục lục của kho, đọc thêm phần mới sau mỗi lượt backup, và đọc lại đúng những cuộc Live mode vừa ghi. */
export function useLibrary(store: Store | null, needs: Need[]): Library {
  const [archive, setArchive] = useState<Archive | null>(null);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [chosen, choose] = useState<string | null>(null);
  const [loading, setLoading] = useState<Loading | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [turn, setTurn] = useState(0), [waking, setWaking] = useState<string | null>(null);
  const roster = useStored<Roster>("local", "roster"), last = useStored<LastRun>("local", "lastRun");
  const now = useRef<Archive | null>(null);
  const finished = last?.finishedAt, mine = roster?.account.id;
  const ready = !!store && roster !== undefined && last !== undefined;

  /** Những thư mục Live mode vừa ghi mà ở đây chưa đọc lại. "": cách xếp và ảnh đại diện. "#2025-03": tháng vừa có chữ của tin cũ */
  const dirty = useRef(new Map<string, Set<string>>()), opening = useRef(0), pumping = useRef(false);
  /** Năm vừa mở không được, đợi tới khi cần thứ khác mới thử lại */
  const need = useRef(needs), stuck = useRef("");
  const pump = useCallback(async () => {
    if (pumping.current) return;
    pumping.current = true;
    try {
      for (let base = now.current; base && !opening.current; base = now.current) {
        const list = dirty.current.get(base.account) ?? new Set<string>(), wanted = wants(need.current), year = hungry(base, wanted);
        if (!list.size) {
          if (!year || year === stuck.current) break;
          setWaking(year);
          // Mỗi lần một năm, từ mới tới cũ, để có gì hiện nấy
          const next = await openCache().then((cache) => wake(base, cache, (c, y) => y === year && wanted(c, y))).catch(() => null);
          if (!next) stuck.current = year;
          if (next && now.current === base && !opening.current) { now.current = next; startTransition(() => setArchive(next)); }
          await new Promise((r) => setTimeout(r));
          continue;
        }
        dirty.current.delete(base.account);
        const months = [...list].filter((x) => x.startsWith("#")).map((x) => x.slice(1)), dirs = [...list].filter((x) => x && !x.startsWith("#"));
        const next = await refreshArchive(base, dirs, list.has("")).then((a) => (months.length ? addWords(a, months) : a)).catch(() => null);
        // Kho vừa được mở lại từ đầu trong lúc đang đọc: làm lại trên bản mới
        if (now.current !== base || opening.current) { dirty.current.set(base.account, new Set([...list, ...(dirty.current.get(base.account) ?? [])])); continue; }
        if (next && next !== base) { now.current = next; startTransition(() => setArchive(next)); }
        await new Promise((r) => setTimeout(r, REST));
      }
    } finally { pumping.current = false; setWaking(null); }
  }, []);
  const asked = JSON.stringify(needs);
  useEffect(() => { need.current = needs; stuck.current = ""; void pump(); }, [asked, pump]);
  useEffect(() => {
    const t = setInterval(() => {
      const base = now.current, next = base && !pumping.current && !opening.current ? doze(base, wants(need.current)) : base;
      if (next && next !== base) { now.current = next; startTransition(() => setArchive(next)); }
    }, TIDY);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const hear = (m: ToPages) => {
      if (m?.to !== "pages" || (m.type !== "saved" && m.type !== "words")) return;
      dirty.current.set(m.account, (dirty.current.get(m.account) ?? new Set()).add(m.type === "words" ? `#${m.month}` : m.dir));
      void pump();
    };
    chrome.runtime.onMessage.addListener(hear);
    return () => chrome.runtime.onMessage.removeListener(hear);
  }, [pump]);

  useEffect(() => {
    if (!ready) return;
    let alive = true, shown = 0;
    opening.current++;
    (async () => {
      setProblem(null);
      const all = await accountsIn(store!);
      if (!alive) return;
      setAccounts(all);
      const account = chosen ?? (mine && all.includes(mine) ? mine : all[0]);
      if (!account) { setArchive(null); return; }
      const before = now.current?.account === account && now.current.store === store ? now.current : undefined;
      const a = await openArchive(store!, account, await openCache(), (l) => {
        // Vẽ lại vài lần mỗi giây là đủ
        if (!alive || before || (performance.now() - shown < 120 && l.done < l.total)) return;
        shown = performance.now();
        setLoading(l);
      }, before);
      if (!alive) return;
      now.current = a;
      setArchive(a);
    })().catch((e) => { if (alive) setProblem(messageOf(e)); }).finally(() => { opening.current--; if (alive) setLoading(null); void pump(); });
    return () => { alive = false; };
  }, [ready, store, chosen, mine, finished, turn, pump]);

  return { waking, archive, accounts, loading, problem, choose, reload: useCallback(() => setTurn((n) => n + 1), []) };
}
