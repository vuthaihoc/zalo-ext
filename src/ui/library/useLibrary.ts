import { useCallback, useEffect, useRef, useState } from "react";
import type { LastRun, Roster } from "../../app/messages.ts";
import { messageOf } from "../../core/errors.ts";
import { openCache } from "../../library/cache.ts";
import { accountsIn, openArchive, type Archive, type Loading } from "../../library/library.ts";
import type { Store } from "../../storage/store.ts";
import { useStored } from "../hooks.ts";

export interface Library { archive: Archive | null; accounts: string[]; loading: Loading | null; problem: string | null; choose: (account: string) => void; reload: () => void }

/** Mở mục lục của kho, và đọc thêm phần mới sau mỗi lượt backup. */
export function useLibrary(store: Store | null): Library {
  const [archive, setArchive] = useState<Archive | null>(null);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [chosen, choose] = useState<string | null>(null);
  const [loading, setLoading] = useState<Loading | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const roster = useStored<Roster>("local", "roster"), last = useStored<LastRun>("local", "lastRun");
  const now = useRef<Archive | null>(null);
  const finished = last?.finishedAt, mine = roster?.account.id;
  const ready = !!store && roster !== undefined && last !== undefined;

  useEffect(() => {
    if (!ready) return;
    let alive = true, shown = 0;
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
    })().catch((e) => { if (alive) setProblem(messageOf(e)); }).finally(() => { if (alive) setLoading(null); });
    return () => { alive = false; };
  }, [ready, store, chosen, mine, finished, turn]);

  return { archive, accounts, loading, problem, choose, reload: useCallback(() => setTurn((n) => n + 1), []) };
}
