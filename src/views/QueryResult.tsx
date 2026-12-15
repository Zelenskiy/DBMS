import { tokenizeSql } from '../sql/highlight';
import { useEffect, useRef, useState } from 'react';
import { saveQueryTab, switchView } from '../actions';
import { DataError } from '../data/errors';
import { formatValue, isNumericType, storedToDate } from '../data/fieldTypes';
import { queryParameters, queryToSql, runQuery, type QueryResult } from '../data/query';
import type { CellValue } from '../data/types';
import { alertError, getState, prompt, setCommands, updateTab, useAppState, type DocTab } from '../store';

function formatAny(v: CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Так' : 'Ні';
  if (typeof v === 'number') return String(Math.round(v * 1e10) / 1e10).replace('.', ',');
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = storedToDate(v);
    if (d) return d.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  return v;
}

/** Режим таблиці запиту: виконує запит (з введенням параметрів) і показує результат. */
export function QueryResultView({ tab, active }: { tab: DocTab; active: boolean }) {
  const db = useAppState((s) => s.db);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [status, setStatus] = useState<'running' | 'done' | 'cancelled'>('running');
  const [pos, setPos] = useState(0);

  const run = async () => {
    const q = getState().tabs.find((t) => t.key === tab.key)?.queryDraft;
    if (!q) return;
    setStatus('running');
    try {
      const params: Record<string, string> = {};
      for (const p of queryParameters(getState().db, q)) {
        const v = await prompt('Введення значення параметра', p, '');
        if (v === null) {
          setStatus('cancelled');
          return;
        }
        params[p] = v;
      }
      setResult(runQuery(getState().db, q, params));
      setPos(0);
      setStatus('done');
    } catch (e) {
      await alertError(e instanceof DataError ? e.message : String(e));
      setStatus('cancelled');
      if (getState().tabs.some((t) => t.key === tab.key)) switchView('design', tab.key);
    }
  };

  // запит виконується під час відкриття та після кожного «Запуску»
  const lastRun = useRef<number | null>(null);
  useEffect(() => {
    // захист від подвійного запуску (StrictMode), щоб параметри не запитувалися двічі
    if (lastRun.current === (tab.runSeq ?? 0)) return;
    lastRun.current = tab.runSeq ?? 0;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.runSeq]);

  useEffect(() => {
    if (!active) return;
    setCommands({
      refresh: { run: () => updateTab(tab.key, { runSeq: (tab.runSeq ?? 0) + 1 }) },
      run: { run: () => updateTab(tab.key, { runSeq: (tab.runSeq ?? 0) + 1 }) },
    });
  });
  useEffect(() => () => setCommands({}), []);

  if (status === 'cancelled' && !result) {
    return (
      <div className="qr-empty">
        Виконання запиту скасовано.{' '}
        <button className="btn" onClick={run}>
          Виконати ще раз
        </button>
      </div>
    );
  }
  if (!result) return <div className="qr-empty">Виконання запиту…</div>;

  return (
    <div className="datasheet">
      <div className="ds-scroll" tabIndex={0}>
        <table className="ds-table qr-table">
          <thead>
            <tr>
              <th className="corner" style={{ width: 24 }} />
              {result.columns.map((c, i) => (
                <th key={i} style={{ minWidth: 90 }}>
                  <div className="th-inner">
                    <span className="th-label">{c.name}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((r, i) => (
              <tr key={i} className={pos === i ? 'cur-row' : ''} onClick={() => setPos(i)}>
                <td className="row-selector">{pos === i ? '▶' : ''}</td>
                {r.map((v, j) => {
                  const f = result.columns[j].field;
                  const numeric = f ? isNumericType(f.type) || f.type === 'dateTime' : typeof v === 'number';
                  return (
                    <td key={j} className="cell" style={{ textAlign: f?.type === 'yesNo' ? 'center' : numeric ? 'right' : 'left' }}>
                      {f?.type === 'yesNo' ? <input type="checkbox" checked={v === true} readOnly tabIndex={-1} /> : f ? formatValue(f, v) : formatAny(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {result.rows.length === 0 && <div className="qr-none">Немає записів, що відповідають умовам запиту.</div>}
      </div>
      <div className="ds-nav">
        <span>Запис:</span>
        <button onClick={() => setPos(0)}>|◀</button>
        <button onClick={() => setPos(Math.max(0, pos - 1))}>◀</button>
        <input className="ds-nav-pos" readOnly value={result.rows.length ? pos + 1 : ''} aria-label="Поточний запис" />
        <span>з {result.rows.length}</span>
        <button onClick={() => setPos(Math.min(result.rows.length - 1, pos + 1))}>▶</button>
        <button onClick={() => setPos(Math.max(0, result.rows.length - 1))}>▶|</button>
        <span className="ds-sep" />
        <span className="qr-note">{db.queries.some((q) => q.id === tab.objectId) ? '' : 'Запит не збережено'}</span>
      </div>
    </div>
  );
}

/** Режим SQL: редагований текст інструкції з підсвіткою синтаксису. */
export function QuerySqlView({ tab, active = true }: { tab: DocTab; active?: boolean }) {
  const db = useAppState((s) => s.db);
  const q = tab.queryDraft!;
  let generated = '';
  if (tab.sqlDraft === undefined) {
    try {
      generated = queryToSql(db, q);
    } catch (e) {
      generated = `-- ${(e as Error).message}`;
    }
  }
  const sql = tab.sqlDraft ?? generated;
  const preRef = useRef<HTMLPreElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!active) return;
    setCommands({
      save: { run: () => saveQueryTab(tab.key) },
      run: { run: () => switchView('datasheet', tab.key) },
    });
  });
  useEffect(() => () => setCommands({}), []);
  useEffect(() => {
    areaRef.current?.focus({ preventScroll: true });
  }, []);

  const syncScroll = () => {
    if (preRef.current && areaRef.current) {
      preRef.current.scrollTop = areaRef.current.scrollTop;
      preRef.current.scrollLeft = areaRef.current.scrollLeft;
    }
  };

  return (
    <div className="sql-view">
      <div className="sql-editor">
        <pre className="sql-code" ref={preRef} aria-hidden="true">
          {tokenizeSql(sql).map((t, i) => (t.kind === 'text' ? t.text : <span key={i} className={`sql-${t.kind}`}>{t.text}</span>))}
          {'\n'}
        </pre>
        <textarea
          ref={areaRef}
          className="sql-input"
          value={sql}
          aria-label="Інструкція SQL"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          onScroll={syncScroll}
          onChange={(e) => updateTab(tab.key, { sqlDraft: e.target.value, dirty: true })}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault();
              const el = e.currentTarget;
              el.setRangeText('    ', el.selectionStart, el.selectionEnd, 'end');
              updateTab(tab.key, { sqlDraft: el.value, dirty: true });
            }
          }}
        />
      </div>
      <div className="sql-note">Зміни застосовуються, коли ви запускаєте запит, переходите в інше подання або зберігаєте його. З'єднання таблиць визначаються зв'язками бази.</div>
    </div>
  );
}
