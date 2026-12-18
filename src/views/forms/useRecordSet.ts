import { useEffect, useMemo, useRef, useState } from 'react';
import { loadRecordSet, sourceParameters, type RecordSet } from '../../data/forms';
import type { Value } from '../../expr/evaluate';
import { getState, prompt, useAppState } from '../../store';

export type RecordSetState =
  | { status: 'pending' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string }
  | { status: 'ready'; rs: RecordSet };

/**
 * Записи джерела форми чи звіту. Параметри запиту запитуються під час відкриття (і після «Оновити»),
 * а самі записи перераховуються після кожної зміни бази.
 */
export function useRecordSet(source: string, runSeq: number | undefined): RecordSetState {
  const db = useAppState((s) => s.db);
  const [params, setParams] = useState<Record<string, Value> | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const last = useRef<string | null>(null);

  useEffect(() => {
    const key = `${source}\u0000${runSeq ?? 0}`;
    if (last.current === key) return;
    last.current = key;
    let names: string[] = [];
    try {
      names = sourceParameters(getState().db, source);
    } catch {
      names = [];
    }
    if (!names.length) {
      setParams({});
      setCancelled(false);
      return;
    }
    setParams(null);
    (async () => {
      const p: Record<string, Value> = {};
      for (const n of names) {
        const v = await prompt('Введення значення параметра', n, '');
        if (v === null) {
          setCancelled(true);
          return;
        }
        p[n] = v;
      }
      setCancelled(false);
      setParams(p);
    })();
  }, [source, runSeq]);

  return useMemo<RecordSetState>(() => {
    if (cancelled) return { status: 'cancelled' };
    if (!params) return { status: 'pending' };
    try {
      return { status: 'ready', rs: loadRecordSet(db, source, params) };
    } catch (e) {
      return { status: 'error', message: (e as Error).message };
    }
  }, [db, source, params, cancelled]);
}
