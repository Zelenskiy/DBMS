import { useEffect, useMemo, useRef, useState } from 'react';
import { requestCloseTab, saveQueryTab, switchView } from '../actions';
import { newColumn, splitAlias } from '../data/query';
import type { QbeColumn, QueryDef, TableDef } from '../data/types';
import { getState, setCommands, updateTab, useAppState, type DocTab } from '../store';
import { ContextMenu, type MenuState } from '../ui/ContextMenu';
import { ExpressionBuilder } from '../ui/ExpressionBuilder';
import { Icon } from '../ui/icons';
import { AddTablesPane } from './Relationships';

const BOX_W = 170;
const HEAD_H = 24;
const ROW_H = 20;
const MAX_ROWS = 9; // видимі рядки полів у полі таблиці; решта прокручується

/**
 * Конструктор запиту (і розширеного фільтра): таблиці вгорі, бланк QBE внизу.
 * mode = 'filter' — бланк розширеного фільтра однієї таблиці (без «Відображення» й «Ім’я таблиці»).
 */
export function QueryDesignView({
  tab,
  active,
  mode = 'query',
  onApplyFilter,
}: {
  tab: DocTab;
  active: boolean;
  mode?: 'query' | 'filter';
  onApplyFilter?: () => void;
}) {
  const db = useAppState((s) => s.db);
  const draft = tab.queryDraft!;
  const [showAdd, setShowAdd] = useState(() => mode === 'query' && draft.tables.length === 0);
  const [selCol, setSelCol] = useState<number | null>(null);
  const [selTable, setSelTable] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<{ tableId: string; field: string; x: number; y: number } | null>(null);
  const [builder, setBuilder] = useState<{ col: number; row: number } | null>(null);
  const [topH, setTopH] = useState(210);
  const canvasRef = useRef<HTMLDivElement>(null);
  const lastPointer = useRef('mouse');

  const setDraft = (q: QueryDef) => updateTab(tab.key, { queryDraft: q, dirty: true });

  const tables = draft.tables.map((qt) => ({ qt, table: db.tables.find((t) => t.id === qt.tableId) })).filter((x) => x.table) as {
    qt: QueryDef['tables'][number];
    table: TableDef;
  }[];

  const colCount = Math.max(mode === 'filter' ? 6 : 8, draft.columns.length + 3);
  const critRows = Math.max(mode === 'filter' ? 3 : 4, ...draft.columns.map((c) => c.criteria.length + 1));
  const cols: (QbeColumn | null)[] = Array.from({ length: colCount }, (_, i) => draft.columns[i] ?? null);

  /** Змінює стовпець i (створюючи порожні стовпці перед ним за потреби). */
  const setColumn = (i: number, patch: Partial<QbeColumn>) => {
    const list = draft.columns.slice();
    while (list.length <= i) list.push(newColumn());
    list[i] = { ...list[i], ...patch };
    // прибираємо порожні стовпці в кінці
    while (list.length && !list[list.length - 1].field.trim() && !list[list.length - 1].criteria.some((c) => c.trim())) list.pop();
    setDraft({ ...draft, columns: list });
  };

  const addFieldToGrid = (tableId: string, field: string, at?: number) => {
    const idx = at ?? draft.columns.findIndex((c) => !c.field.trim());
    const i = idx < 0 ? draft.columns.length : idx;
    setColumn(i, { tableId, field, show: true });
    setSelCol(i);
  };

  const addTables = (ids: string[]) => {
    const existing = new Set(draft.tables.map((t) => t.tableId));
    const next = draft.tables.slice();
    for (const id of ids) {
      if (existing.has(id)) continue;
      const n = next.length;
      next.push({ tableId: id, x: 20 + n * (BOX_W + 60), y: 16 });
      existing.add(id);
    }
    setDraft({ ...draft, tables: next });
  };

  const removeTable = (id: string) => {
    setDraft({ ...draft, tables: draft.tables.filter((t) => t.tableId !== id), columns: draft.columns.filter((c) => c.tableId !== id) });
    setSelTable(null);
  };

  const insertColumn = () => {
    const at = selCol ?? 0;
    const list = draft.columns.slice();
    list.splice(Math.min(at, list.length), 0, newColumn());
    setDraft({ ...draft, columns: list });
  };

  const deleteColumn = () => {
    if (selCol === null || selCol >= draft.columns.length) return;
    setDraft({ ...draft, columns: draft.columns.filter((_, i) => i !== selCol) });
  };

  useEffect(() => {
    if (!active) return;
    if (mode === 'filter') {
      setCommands({
        toggleFilter: { run: () => onApplyFilter?.() },
        clearFilters: { run: () => setDraft({ ...draft, columns: [] }), enabled: draft.columns.length > 0 },
        insertColumns: { run: insertColumn },
        deleteColumns: { run: deleteColumn, enabled: selCol !== null && selCol < draft.columns.length },
        closeTab: { run: () => requestCloseTab(tab.key) },
      });
      return;
    }
    setCommands({
      save: { run: () => saveQueryTab(tab.key) },
      run: { run: () => switchView('datasheet', tab.key) },
      showTables: { run: () => setShowAdd(!showAdd), active: showAdd },
      insertColumns: { run: insertColumn },
      deleteColumns: { run: deleteColumn, enabled: selCol !== null && selCol < draft.columns.length },
    });
  });
  useEffect(() => () => setCommands({}), []);

  /* --- Переміщення таблиць --- */
  const startMove = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setSelTable(id);
    const qt = draft.tables.find((t) => t.tableId === id)!;
    const sx = e.clientX;
    const sy = e.clientY;
    let last = { x: qt.x, y: qt.y };
    const el = (e.currentTarget as HTMLElement).parentElement!;
    const move = (ev: PointerEvent) => {
      last = { x: Math.max(0, qt.x + ev.clientX - sx), y: Math.max(0, qt.y + ev.clientY - sy) };
      el.style.left = `${last.x}px`;
      el.style.top = `${last.y}px`;
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      const cur = getState().tabs.find((t) => t.key === tab.key)?.queryDraft ?? draft;
      updateTab(tab.key, { queryDraft: { ...cur, tables: cur.tables.map((t) => (t.tableId === id ? { ...t, ...last } : t)) }, dirty: true });
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  /* --- Перетягування поля в бланк --- */
  const startFieldDrag = (e: React.PointerEvent, tableId: string, field: string) => {
    lastPointer.current = e.pointerType;
    if (e.button !== 0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      dragging = true;
      setDrag({ tableId, field, x: ev.clientX, y: ev.clientY });
    };
    const up = (ev: PointerEvent) => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      setDrag(null);
      if (!dragging) return;
      const target = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-qbe-col]');
      if (!target) return;
      const at = Number(target.dataset.qbeCol);
      // як в Access: поле, кинуте на зайнятий стовпець, вставляється перед ним
      if (draft.columns[at]?.field.trim()) {
        const list = draft.columns.slice();
        list.splice(at, 0, newColumn({ tableId, field }));
        setDraft({ ...draft, columns: list });
        setSelCol(at);
      } else addFieldToGrid(tableId, field, at);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  /* --- Лінії з'єднань між таблицями --- */
  const fieldY = (qt: { y: number }, t: TableDef, fid: string) => {
    const idx = t.fields.findIndex((f) => f.id === fid);
    const visibleIdx = Math.min(idx + 1, MAX_ROWS); // +1 — рядок «*»
    return qt.y + HEAD_H + visibleIdx * ROW_H + ROW_H / 2 + 2;
  };
  const joins = useMemo(
    () =>
      db.relationships
        .map((r) => {
          const a = tables.find((x) => x.table.id === r.primaryTableId);
          const b = tables.find((x) => x.table.id === r.foreignTableId);
          if (!a || !b || a === b) return null;
          return { r, a, b };
        })
        .filter(Boolean) as { r: (typeof db.relationships)[number]; a: (typeof tables)[number]; b: (typeof tables)[number] }[],
    [db.relationships, tables],
  );

  const fieldOptions = useMemo(() => {
    const opts: { value: string; tableId: string }[] = [];
    for (const { table } of tables) {
      if (mode === 'query') opts.push({ value: `${table.name}.*`, tableId: table.id });
      for (const f of table.fields) opts.push({ value: f.name, tableId: table.id });
    }
    return opts;
  }, [tables, mode]);

  const onFieldInput = (i: number, value: string) => {
    const c = draft.columns[i];
    const match = fieldOptions.filter((o) => o.value.toLocaleLowerCase('uk') === value.trim().toLocaleLowerCase('uk'));
    let tableId = c?.tableId;
    let field = value;
    if (match.length) {
      const m = match.find((o) => o.tableId === tableId) ?? match[0];
      tableId = m.tableId;
      if (m.value.endsWith('.*')) field = '*';
    } else if (splitAlias(value).alias) tableId = undefined;
    setColumn(i, { field, tableId });
  };

  const tableName = (id?: string) => db.tables.find((t) => t.id === id)?.name ?? '';
  const displayField = (c: QbeColumn) => (c.field === '*' && c.tableId ? `${tableName(c.tableId)}.*` : c.field);

  const listId = `qbe-fields-${tab.key}`;

  return (
    <div className="qd-view">
      <div className="qd-main">
        <div
          className="qd-tables"
          ref={canvasRef}
          style={{ height: topH }}
          onPointerDown={(e) => e.target === e.currentTarget && setSelTable(null)}
          onDragOver={(e) => {
            if (mode === 'query' && e.dataTransfer.types.includes('application/x-webaccess-table')) e.preventDefault();
          }}
          onDrop={(e) => {
            const id = e.dataTransfer.getData('application/x-webaccess-table');
            if (id) {
              e.preventDefault();
              addTables([id]);
            }
          }}
        >
          <svg className="rel-svg" width={Math.max(900, ...tables.map((x) => x.qt.x + BOX_W + 40))} height={Math.max(topH, ...tables.map((x) => x.qt.y + 260))}>
            {joins.map(({ r, a, b }) => {
              const left = a.qt.x <= b.qt.x ? a : b;
              const right = left === a ? b : a;
              const lf = left === a ? r.primaryFieldIds[0] : r.foreignFieldIds[0];
              const rf = left === a ? r.foreignFieldIds[0] : r.primaryFieldIds[0];
              const x1 = left.qt.x + BOX_W;
              const y1 = fieldY(left.qt, left.table, lf);
              const x2 = right.qt.x;
              const y2 = fieldY(right.qt, right.table, rf);
              return (
                <g key={r.id} className="rel-line">
                  <path className="line" d={`M${x1} ${y1} L${x1 + 12} ${y1} L${x2 - 12} ${y2} L${x2} ${y2}`} strokeWidth={1.4} />
                  {r.enforceIntegrity && (
                    <>
                      <text x={x1 + 6} y={y1 - 4} textAnchor="middle">
                        {left === a ? '1' : '∞'}
                      </text>
                      <text x={x2 - 6} y={y2 - 4} textAnchor="middle" className={left === a ? 'inf' : ''}>
                        {left === a ? '∞' : '1'}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </svg>
          {tables.map(({ qt, table }) => (
            <div
              key={table.id}
              className={`rel-table qd-table${selTable === table.id ? ' selected' : ''}`}
              style={{ left: qt.x, top: qt.y, width: BOX_W }}
              onContextMenu={(e) => {
                if (mode === 'filter') return;
                e.preventDefault();
                setSelTable(table.id);
                setMenu({ x: e.clientX, y: e.clientY, items: [{ label: 'Видалити таблицю', icon: 'delete', onClick: () => removeTable(table.id) }] });
              }}
            >
              <div className="rel-table-head" onPointerDown={(e) => startMove(e, table.id)}>
                {table.name}
              </div>
              <div className="rel-table-fields" style={{ maxHeight: MAX_ROWS * ROW_H + 6, overflowY: 'auto' }}>
                {[{ id: '*', name: '*' }, ...table.fields].map((f) =>
                  mode === 'filter' && f.id === '*' ? null : (
                    <div
                      key={f.id}
                      className="rel-field"
                      onPointerDown={(e) => startFieldDrag(e, table.id, f.name === '*' ? '*' : f.name)}
                      onDoubleClick={() => addFieldToGrid(table.id, f.name === '*' ? '*' : f.name)}
                      onClick={() => lastPointer.current === 'touch' && addFieldToGrid(table.id, f.name === '*' ? '*' : f.name)}
                      title="Перетягніть у бланк або двічі клацніть, щоб додати поле"
                    >
                      {table.primaryKey.includes(f.id) ? <Icon name="key" size={12} /> : <span className="rel-nokey" />}
                      <span>{f.name}</span>
                    </div>
                  ),
                )}
              </div>
            </div>
          ))}
          {tables.length === 0 && <div className="rel-empty">Додайте таблиці: кнопка «Додати таблиці» на стрічці або перетягніть таблицю з області навігації.</div>}
        </div>
        <div
          className="qd-splitter"
          onPointerDown={(e) => {
            e.preventDefault();
            const sy = e.clientY;
            const sh = topH;
            const move = (ev: PointerEvent) => setTopH(Math.max(80, Math.min(window.innerHeight - 260, sh + ev.clientY - sy)));
            const up = () => {
              document.removeEventListener('pointermove', move);
              document.removeEventListener('pointerup', up);
            };
            document.addEventListener('pointermove', move);
            document.addEventListener('pointerup', up);
          }}
        />
        <div className="qd-grid">
          <datalist id={listId}>
            {fieldOptions.map((o, i) => (
              <option key={i} value={o.value} />
            ))}
          </datalist>
          <table>
            <tbody>
              <tr className="qd-selrow">
                <th />
                {cols.map((_, i) => (
                  <td key={i} className={selCol === i ? 'on' : ''} onClick={() => setSelCol(i)} title="Виділити стовпець" />
                ))}
              </tr>
              <tr>
                <th>Поле:</th>
                {cols.map((c, i) => (
                  <td key={i} data-qbe-col={i} className={selCol === i ? 'sel' : ''}>
                    <input
                      list={listId}
                      value={c ? displayField(c) : ''}
                      onFocus={() => setSelCol(i)}
                      onChange={(e) => onFieldInput(i, e.target.value)}
                      aria-label={`Поле ${i + 1}`}
                    />
                  </td>
                ))}
              </tr>
              {mode === 'query' && (
                <tr>
                  <th>Ім’я таблиці:</th>
                  {cols.map((c, i) => (
                    <td key={i} data-qbe-col={i} className={selCol === i ? 'sel' : ''}>
                      <select value={c?.tableId ?? ''} onFocus={() => setSelCol(i)} onChange={(e) => setColumn(i, { tableId: e.target.value || undefined })} aria-label={`Ім’я таблиці ${i + 1}`}>
                        <option value="" />
                        {tables.map(({ table }) => (
                          <option key={table.id} value={table.id}>
                            {table.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  ))}
                </tr>
              )}
              <tr>
                <th>Сортування:</th>
                {cols.map((c, i) => (
                  <td key={i} data-qbe-col={i} className={selCol === i ? 'sel' : ''}>
                    <select value={c?.sort ?? ''} onFocus={() => setSelCol(i)} onChange={(e) => setColumn(i, { sort: e.target.value as QbeColumn['sort'] })} aria-label={`Сортування ${i + 1}`}>
                      <option value="" />
                      <option value="asc">За зростанням</option>
                      <option value="desc">За спаданням</option>
                    </select>
                  </td>
                ))}
              </tr>
              {mode === 'query' && (
                <tr>
                  <th>Відображення:</th>
                  {cols.map((c, i) => (
                    <td key={i} data-qbe-col={i} className={`center${selCol === i ? ' sel' : ''}`}>
                      <input
                        type="checkbox"
                        checked={c ? c.show : false}
                        disabled={!c?.field.trim()}
                        onFocus={() => setSelCol(i)}
                        onChange={(e) => setColumn(i, { show: e.target.checked })}
                        aria-label={`Відображення ${i + 1}`}
                      />
                    </td>
                  ))}
                </tr>
              )}
              {Array.from({ length: critRows }, (_, r) => (
                <tr key={`c${r}`}>
                  <th>{r === 0 ? 'Умова відбору:' : r === 1 ? 'або:' : ''}</th>
                  {cols.map((c, i) => (
                    <td key={i} data-qbe-col={i} className={selCol === i ? 'sel' : ''}>
                      <input
                        value={c?.criteria[r] ?? ''}
                        onFocus={() => setSelCol(i)}
                        onChange={(e) => {
                          const crit = (c?.criteria ?? []).slice();
                          while (crit.length <= r) crit.push('');
                          crit[r] = e.target.value;
                          while (crit.length && !crit[crit.length - 1].trim()) crit.pop();
                          setColumn(i, { criteria: crit });
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setMenu({ x: e.clientX, y: e.clientY, items: [{ label: 'Побудувати…', icon: 'properties', onClick: () => setBuilder({ col: i, row: r }) }] });
                        }}
                        aria-label={`${r === 0 ? 'Умова відбору' : 'або'} ${i + 1}${r > 1 ? ` (${r})` : ''}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {showAdd && mode === 'query' && (
        <AddTablesPane
          db={db}
          layout={Object.fromEntries(draft.tables.map((t) => [t.tableId, { x: t.x, y: t.y }]))}
          onAdd={addTables}
          onClose={() => setShowAdd(false)}
        />
      )}
      {drag && (
        <div className="rel-drag-ghost" style={{ left: drag.x + 10, top: drag.y + 6 }}>
          {drag.field}
        </div>
      )}
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      {builder && (
        <ExpressionBuilder
          initial={draft.columns[builder.col]?.criteria[builder.row] ?? ''}
          mode="criteria"
          fields={tables.flatMap(({ table }) => table.fields.map((f) => (tables.length > 1 ? `${table.name}].[${f.name}` : f.name)))}
          onOk={(v) => {
            const c = draft.columns[builder.col];
            const crit = (c?.criteria ?? []).slice();
            while (crit.length <= builder.row) crit.push('');
            crit[builder.row] = v;
            setColumn(builder.col, { criteria: crit });
            setBuilder(null);
          }}
          onCancel={() => setBuilder(null)}
        />
      )}
    </div>
  );
}
