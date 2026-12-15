import { useEffect, useMemo, useRef, useState } from 'react';
import { requestCloseTab } from '../actions';
import { DataError } from '../data/db';
import {
  createRelationship,
  deleteRelationship,
  isUniqueKey,
  KIND_LABEL,
  relationshipKind,
  updateRelationship,
  type RelationshipSpec,
} from '../data/relationships';
import type { Database, Relationship, TableDef } from '../data/types';
import { alertError, confirm, getState, openObject, setCommands, setDb, setState, useAppState, type DocTab } from '../store';
import { ContextMenu, type MenuState } from '../ui/ContextMenu';
import { Icon } from '../ui/icons';

const BOX_W = 180;
const HEAD_H = 24;
const ROW_H = 20;
const STUB = 14;

export type Layout = Record<string, { x: number; y: number }>;

interface DialogState {
  relId?: string;
  spec: RelationshipSpec;
}

const boxHeight = (t: TableDef) => HEAD_H + t.fields.length * ROW_H + 6;

function nextPosition(layout: Layout, tables: TableDef[]): { x: number; y: number } {
  const n = Object.keys(layout).length;
  const col = n % 4;
  const row = Math.floor(n / 4);
  const maxH = Math.max(160, ...tables.map(boxHeight));
  return { x: 30 + col * (BOX_W + 70), y: 30 + row * (maxH + 40) };
}

/** Додає таблиці на схему, розміщуючи їх по сітці. */
function withTables(db: Database, ids: string[]): Database {
  const layout: Layout = { ...db.relationshipLayout };
  for (const id of ids) {
    if (layout[id] || !db.tables.some((t) => t.id === id)) continue;
    layout[id] = nextPosition(layout, db.tables);
  }
  return { ...db, relationshipLayout: layout };
}

export function RelationshipsView({ tab, active }: { tab: DocTab; active: boolean }) {
  const db = useAppState((s) => s.db);
  const layoutDb = db.relationshipLayout ?? {};
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
  const [selTable, setSelTable] = useState<string | null>(null);
  const [selRel, setSelRel] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(() => Object.keys(getState().db.relationshipLayout ?? {}).length === 0);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [fieldDrag, setFieldDrag] = useState<{ tableId: string; fieldId: string; x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const layout: Layout = useMemo(() => {
    const l: Layout = {};
    for (const [id, p] of Object.entries(layoutDb)) if (db.tables.some((t) => t.id === id)) l[id] = p;
    if (dragPos) l[dragPos.id] = { x: dragPos.x, y: dragPos.y };
    return l;
  }, [layoutDb, db.tables, dragPos]);

  const shown = db.tables.filter((t) => layout[t.id]);
  const visibleRels = db.relationships.filter((r) => layout[r.primaryTableId] && layout[r.foreignTableId]);

  const addTables = (ids: string[]) => setDb(withTables(getState().db, ids));

  const hideTable = (id: string) => {
    const d = getState().db;
    const l = { ...d.relationshipLayout };
    delete l[id];
    setDb({ ...d, relationshipLayout: l });
    setSelTable(null);
  };

  const editRel = (id: string) => {
    const r = db.relationships.find((x) => x.id === id);
    if (!r) return;
    const { id: _id, ...spec } = r;
    setDialog({ relId: id, spec });
  };

  const removeRel = async (id: string) => {
    if (!(await confirm('Видалити вибраний зв’язок з бази даних остаточно?'))) return;
    setDb(deleteRelationship(getState().db, id));
    setSelRel(null);
  };

  const directRelationships = () => {
    if (!selTable) return;
    const ids = db.relationships.flatMap((r) => (r.primaryTableId === selTable ? [r.foreignTableId] : r.foreignTableId === selTable ? [r.primaryTableId] : []));
    addTables(ids);
  };

  const allRelationships = () => addTables(db.relationships.flatMap((r) => [r.primaryTableId, r.foreignTableId]));

  const clearLayout = async () => {
    if (!(await confirm('Очистити макет вікна «Зв’язки»?\n\nЗв’язки між таблицями не буде видалено, з макета буде прибрано лише таблиці.', 'WebAccess', 'question')))
      return;
    setDb({ ...getState().db, relationshipLayout: {} });
    setSelTable(null);
    setSelRel(null);
  };

  useEffect(() => {
    if (!active) return;
    setCommands({
      editRelationship: { run: () => (selRel ? editRel(selRel) : setDialog({ spec: emptySpec(selTable, db) })), enabled: db.tables.length > 0 },
      clearLayout: { run: clearLayout, enabled: shown.length > 0 },
      showTables: { run: () => setShowAdd(!showAdd), active: showAdd },
      hideTable: { run: () => selTable && hideTable(selTable), enabled: !!selTable },
      directRelationships: { run: directRelationships, enabled: !!selTable },
      allRelationships: { run: allRelationships, enabled: db.relationships.length > 0 },
      closeTab: { run: () => requestCloseTab(tab.key) },
    });
  });
  useEffect(() => () => setCommands({}), []);

  /* --- Перетягування таблиць --- */
  const startMove = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setSelTable(id);
    setSelRel(null);
    const start = layout[id];
    const sx = e.clientX;
    const sy = e.clientY;
    let last = start;
    const move = (ev: PointerEvent) => {
      last = { x: Math.max(0, start.x + ev.clientX - sx), y: Math.max(0, start.y + ev.clientY - sy) };
      setDragPos({ id, ...last });
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      setDragPos(null);
      if (last !== start) {
        const d = getState().db;
        setDb({ ...d, relationshipLayout: { ...d.relationshipLayout, [id]: last } });
      }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  /* --- Перетягування поля на поле іншої таблиці створює зв'язок --- */
  const startFieldDrag = (e: React.PointerEvent, tableId: string, fieldId: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelTable(tableId);
    setSelRel(null);
    const sx = e.clientX;
    const sy = e.clientY;
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
      dragging = true;
      setFieldDrag({ tableId, fieldId, x: ev.clientX, y: ev.clientY });
    };
    const up = (ev: PointerEvent) => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      setFieldDrag(null);
      if (!dragging) return;
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-field]');
      if (!el) return;
      const toTable = el.dataset.table!;
      const toField = el.dataset.field!;
      if (toTable === tableId && toField === fieldId) return;
      const d = getState().db;
      const src = d.tables.find((t) => t.id === tableId)!;
      const dst = d.tables.find((t) => t.id === toTable)!;
      // Основною стає таблиця, де поле є ключем (Access визначає це так само).
      let spec: RelationshipSpec = {
        primaryTableId: tableId,
        primaryFieldIds: [fieldId],
        foreignTableId: toTable,
        foreignFieldIds: [toField],
        enforceIntegrity: false,
        cascadeUpdate: false,
        cascadeDelete: false,
        joinType: 1,
      };
      if (!isUniqueKey(src, [fieldId]) && isUniqueKey(dst, [toField])) {
        spec = { ...spec, primaryTableId: toTable, primaryFieldIds: [toField], foreignTableId: tableId, foreignFieldIds: [fieldId] };
      }
      setDialog({ spec });
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  /* --- Геометрія ліній --- */
  const fieldY = (t: TableDef, fid: string) => {
    const idx = Math.max(0, t.fields.findIndex((f) => f.id === fid));
    return layout[t.id].y + HEAD_H + idx * ROW_H + ROW_H / 2 + 1;
  };

  const relPath = (r: Relationship, offset: number) => {
    const p = db.tables.find((t) => t.id === r.primaryTableId)!;
    const f = db.tables.find((t) => t.id === r.foreignTableId)!;
    const pl = layout[p.id];
    const fl = layout[f.id];
    const y1 = fieldY(p, r.primaryFieldIds[0]) + offset;
    const y2 = fieldY(f, r.foreignFieldIds[0]) + offset;
    let x1: number, x2: number, d1: number, d2: number;
    if (p.id === f.id) {
      x1 = pl.x + BOX_W;
      x2 = pl.x + BOX_W;
      d1 = 1;
      d2 = 1;
    } else if (pl.x + BOX_W + STUB * 2 <= fl.x) {
      x1 = pl.x + BOX_W;
      x2 = fl.x;
      d1 = 1;
      d2 = -1;
    } else if (fl.x + BOX_W + STUB * 2 <= pl.x) {
      x1 = pl.x;
      x2 = fl.x + BOX_W;
      d1 = -1;
      d2 = 1;
    } else {
      // таблиці одна над одною: обидва кінці праворуч
      x1 = pl.x + BOX_W;
      x2 = fl.x + BOX_W;
      d1 = 1;
      d2 = 1;
    }
    const a = { x: x1 + d1 * STUB, y: y1 };
    const b = { x: x2 + d2 * STUB, y: y2 };
    let mid = '';
    if (d1 === d2) {
      const xr = Math.max(a.x, b.x) + (p.id === f.id ? 16 : 0);
      mid = `L${xr} ${a.y} L${xr} ${b.y}`;
    }
    return {
      d: `M${x1} ${y1} L${a.x} ${a.y} ${mid} L${b.x} ${b.y} L${x2} ${y2}`,
      l1: { x: x1 + d1 * 7, y: y1 - 4 },
      l2: { x: x2 + d2 * 7, y: y2 - 4 },
    };
  };

  const canvasW = Math.max(800, ...shown.map((t) => layout[t.id].x + BOX_W + 80));
  const canvasH = Math.max(500, ...shown.map((t) => layout[t.id].y + boxHeight(t) + 60));

  return (
    <div className="rel-view">
      <div
        className="rel-canvas"
        ref={canvasRef}
        tabIndex={0}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget || (e.target as Element).classList.contains('rel-svg')) {
            setSelTable(null);
            setSelRel(null);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Delete') {
            if (selRel) removeRel(selRel);
            else if (selTable) hideTable(selTable);
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('application/x-webaccess-table')) e.preventDefault();
        }}
        onDrop={(e) => {
          const id = e.dataTransfer.getData('application/x-webaccess-table');
          if (!id) return;
          e.preventDefault();
          const r = canvasRef.current!.getBoundingClientRect();
          const d = getState().db;
          if (d.relationshipLayout?.[id]) return;
          setDb({
            ...d,
            relationshipLayout: {
              ...d.relationshipLayout,
              [id]: { x: Math.max(0, e.clientX - r.left + canvasRef.current!.scrollLeft - 40), y: Math.max(0, e.clientY - r.top + canvasRef.current!.scrollTop - 10) },
            },
          });
        }}
      >
        <svg className="rel-svg" width={canvasW} height={canvasH}>
          {visibleRels.map((r) => {
            const same = visibleRels.filter((x) => x.primaryTableId === r.primaryTableId && x.foreignTableId === r.foreignTableId);
            const offset = (same.indexOf(r) - (same.length - 1) / 2) * 3;
            const g = relPath(r, offset);
            const kind = (() => {
              try {
                return relationshipKind(db, r);
              } catch {
                return 'indeterminate' as const;
              }
            })();
            const sel = selRel === r.id;
            return (
              <g
                key={r.id}
                className={`rel-line${sel ? ' selected' : ''}`}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setSelRel(r.id);
                  setSelTable(null);
                  canvasRef.current?.focus();
                }}
                onDoubleClick={() => editRel(r.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setSelRel(r.id);
                  setMenu({
                    x: e.clientX,
                    y: e.clientY,
                    items: [
                      { label: 'Змінити зв’язок…', icon: 'relationships', onClick: () => editRel(r.id) },
                      { label: 'Видалити', icon: 'delete', onClick: () => removeRel(r.id) },
                    ],
                  });
                }}
              >
                <path d={g.d} className="hit" />
                <path d={g.d} className="line" strokeWidth={r.enforceIntegrity ? 2.5 : 1.2} />
                {r.enforceIntegrity && kind !== 'indeterminate' && (
                  <>
                    <text x={g.l1.x} y={g.l1.y} textAnchor="middle">
                      1
                    </text>
                    <text x={g.l2.x} y={g.l2.y} textAnchor="middle" className={kind === 'oneToMany' ? 'inf' : ''}>
                      {kind === 'oneToMany' ? '∞' : '1'}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
        {shown.map((t) => {
          const p = layout[t.id];
          return (
            <div
              key={t.id}
              className={`rel-table${selTable === t.id ? ' selected' : ''}`}
              style={{ left: p.x, top: p.y, width: BOX_W }}
              onContextMenu={(e) => {
                e.preventDefault();
                setSelTable(t.id);
                setMenu({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    { label: 'Показати прямі зв’язки', onClick: directRelationships },
                    { label: 'Конструктор таблиці', icon: 'designView', onClick: () => openObject('table', t.id, 'design') },
                    { label: 'Відкрити таблицю', icon: 'datasheetView', onClick: () => openObject('table', t.id, 'datasheet') },
                    { separator: true },
                    { label: 'Приховати таблицю', onClick: () => hideTable(t.id) },
                  ],
                });
              }}
            >
              <div className="rel-table-head" onPointerDown={(e) => startMove(e, t.id)} onDoubleClick={() => openObject('table', t.id, 'design')}>
                {t.name}
              </div>
              <div className="rel-table-fields">
                {t.fields.map((f) => (
                  <div
                    key={f.id}
                    className="rel-field"
                    data-table={t.id}
                    data-field={f.id}
                    onPointerDown={(e) => startFieldDrag(e, t.id, f.id)}
                    title="Перетягніть поле на поле іншої таблиці, щоб створити зв’язок"
                  >
                    {t.primaryKey.includes(f.id) ? <Icon name="key" size={12} /> : <span className="rel-nokey" />}
                    <span>{f.name}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        {shown.length === 0 && !showAdd && (
          <div className="rel-empty">Схема порожня. Натисніть «Додати таблиці» на стрічці, щоб показати таблиці.</div>
        )}
      </div>
      {showAdd && <AddTablesPane db={db} layout={layout} onAdd={addTables} onClose={() => setShowAdd(false)} />}
      {fieldDrag && (
        <div className="rel-drag-ghost" style={{ left: fieldDrag.x + 10, top: fieldDrag.y + 6 }}>
          {db.tables.find((t) => t.id === fieldDrag.tableId)?.fields.find((f) => f.id === fieldDrag.fieldId)?.name}
        </div>
      )}
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      {dialog && (
        <RelationshipDialog
          db={db}
          state={dialog}
          onCancel={() => setDialog(null)}
          onSave={(spec) => {
            try {
              let d = getState().db;
              if (dialog.relId) d = updateRelationship(d, dialog.relId, spec);
              else {
                const r = createRelationship(d, spec);
                d = r.db;
                setSelRel(r.rel.id);
              }
              setDb(withTables(d, [spec.primaryTableId, spec.foreignTableId]));
              setDialog(null);
            } catch (e) {
              alertError(e instanceof DataError ? e.message : String(e));
            }
          }}
        />
      )}
    </div>
  );
}

function emptySpec(tableId: string | null, db: Database): RelationshipSpec {
  const first = tableId ?? db.tables[0]?.id ?? '';
  return {
    primaryTableId: first,
    primaryFieldIds: [],
    foreignTableId: db.tables.find((t) => t.id !== first)?.id ?? first,
    foreignFieldIds: [],
    enforceIntegrity: false,
    cascadeUpdate: false,
    cascadeDelete: false,
    joinType: 1,
  };
}

export function AddTablesPane({ db, layout, onAdd, onClose }: { db: Database; layout: Layout; onAdd: (ids: string[]) => void; onClose: () => void }) {
  const [sel, setSel] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const list = [...db.tables]
    .sort((a, b) => a.name.localeCompare(b.name, 'uk'))
    .filter((t) => !q.trim() || t.name.toLocaleLowerCase('uk').includes(q.trim().toLocaleLowerCase('uk')));
  return (
    <div className="add-tables">
      <div className="add-tables-head">
        <span>Додати таблиці</span>
        <button className="nav-toggle" onClick={onClose} title="Закрити">
          ×
        </button>
      </div>
      <div className="add-tables-tabs">
        <span className="on">Таблиці</span>
        <span className="off" title="З’явиться разом із запитами">
          Запити
        </span>
        <span className="off">Усі</span>
      </div>
      <div className="nav-search">
        <input placeholder="Пошук..." value={q} onChange={(e) => setQ(e.target.value)} />
        <Icon name="find" size={14} />
      </div>
      <div className="add-tables-list" role="listbox" aria-multiselectable="true">
        {list.map((t) => (
          <div
            key={t.id}
            role="option"
            aria-selected={sel.includes(t.id)}
            className={`add-tables-item${sel.includes(t.id) ? ' selected' : ''}${layout[t.id] ? ' shown' : ''}`}
            onClick={(e) => setSel(e.ctrlKey || e.metaKey ? (sel.includes(t.id) ? sel.filter((x) => x !== t.id) : [...sel, t.id]) : [t.id])}
            onDoubleClick={() => onAdd([t.id])}
          >
            <Icon name="table" size={14} />
            {t.name}
          </div>
        ))}
        {list.length === 0 && <div className="nav-empty">Таблиць немає.</div>}
      </div>
      <div className="add-tables-foot">
        <button className="btn primary" disabled={!sel.length} onClick={() => onAdd(sel)}>
          Додати вибрані таблиці
        </button>
      </div>
    </div>
  );
}

const MIN_PAIRS = 4;

function RelationshipDialog({
  db,
  state,
  onCancel,
  onSave,
}: {
  db: Database;
  state: DialogState;
  onCancel: () => void;
  onSave: (spec: RelationshipSpec) => void;
}) {
  const [spec, setSpec] = useState<RelationshipSpec>(state.spec);
  const [joinOpen, setJoinOpen] = useState(false);
  const isNew = !state.relId;
  const pt = db.tables.find((t) => t.id === spec.primaryTableId);
  const ft = db.tables.find((t) => t.id === spec.foreignTableId);
  const rows = Math.max(MIN_PAIRS, spec.primaryFieldIds.length + 1, spec.foreignFieldIds.length + 1);

  const setPair = (side: 'primaryFieldIds' | 'foreignFieldIds', i: number, v: string) => {
    const arr = [...spec[side]];
    while (arr.length <= i) arr.push('');
    arr[i] = v;
    while (arr.length && !arr[arr.length - 1]) arr.pop();
    setSpec({ ...spec, [side]: arr });
  };

  const pairsValid = spec.primaryFieldIds.filter(Boolean).length > 0;
  const kind = (() => {
    if (!pt || !ft || !pairsValid) return null;
    try {
      const n = Math.min(spec.primaryFieldIds.length, spec.foreignFieldIds.length);
      return relationshipKind(db, { ...spec, primaryFieldIds: spec.primaryFieldIds.slice(0, n), foreignFieldIds: spec.foreignFieldIds.slice(0, n) });
    } catch {
      return null;
    }
  })();

  const clean = (arr: string[]) => arr.map((x) => x || '');

  return (
    <div className="modal-backdrop">
      <div className="dialog rel-dialog" role="dialog" aria-modal="true" aria-label="Редагування зв’язків" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
        <div className="dialog-title">
          <span>Редагування зв’язків</span>
          <button className="dialog-x" onClick={onCancel} aria-label="Закрити">
            ×
          </button>
        </div>
        <div className="rel-dialog-body">
          <div className="rel-dialog-main">
            <table className="rel-pairs">
              <thead>
                <tr>
                  <th>
                    Таблиця або запит:
                    <select
                      aria-label="Основна таблиця"
                      value={spec.primaryTableId}
                      disabled={!isNew}
                      onChange={(e) => setSpec({ ...spec, primaryTableId: e.target.value, primaryFieldIds: [] })}
                    >
                      {db.tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th>
                    Пов’язана таблиця або запит:
                    <select
                      aria-label="Пов’язана таблиця"
                      value={spec.foreignTableId}
                      disabled={!isNew}
                      onChange={(e) => setSpec({ ...spec, foreignTableId: e.target.value, foreignFieldIds: [] })}
                    >
                      {db.tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: rows }, (_, i) => (
                  <tr key={i}>
                    {(['primaryFieldIds', 'foreignFieldIds'] as const).map((side) => {
                      const t = side === 'primaryFieldIds' ? pt : ft;
                      return (
                        <td key={side}>
                          <select aria-label={`${side === 'primaryFieldIds' ? 'Поле основної таблиці' : 'Поле пов’язаної таблиці'} ${i + 1}`} value={clean(spec[side])[i] ?? ''} onChange={(e) => setPair(side, i, e.target.value)}>
                            <option value="" />
                            {t?.fields.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="rel-check">
              <input
                type="checkbox"
                checked={spec.enforceIntegrity}
                onChange={(e) => setSpec({ ...spec, enforceIntegrity: e.target.checked, cascadeUpdate: e.target.checked && spec.cascadeUpdate, cascadeDelete: e.target.checked && spec.cascadeDelete })}
              />
              Забезпечення цілісності даних
            </label>
            <label className={`rel-check sub${spec.enforceIntegrity ? '' : ' disabled'}`}>
              <input type="checkbox" disabled={!spec.enforceIntegrity} checked={spec.cascadeUpdate} onChange={(e) => setSpec({ ...spec, cascadeUpdate: e.target.checked })} />
              Каскадне оновлення пов’язаних полів
            </label>
            <label className={`rel-check sub${spec.enforceIntegrity ? '' : ' disabled'}`}>
              <input type="checkbox" disabled={!spec.enforceIntegrity} checked={spec.cascadeDelete} onChange={(e) => setSpec({ ...spec, cascadeDelete: e.target.checked })} />
              Каскадне видалення пов’язаних записів
            </label>
            <div className="rel-kind">
              <span>Тип зв’язку:</span>
              <span>{kind ? KIND_LABEL[kind] : ''}</span>
            </div>
          </div>
          <div className="rel-dialog-buttons">
            <button className="btn primary" onClick={() => onSave({ ...spec, primaryFieldIds: spec.primaryFieldIds.filter(Boolean), foreignFieldIds: spec.foreignFieldIds.filter(Boolean) })}>
              {isNew ? 'Створити' : 'OK'}
            </button>
            <button className="btn" onClick={onCancel}>
              Скасувати
            </button>
            <button className="btn" onClick={() => setJoinOpen(!joinOpen)}>
              Тип об’єднання…
            </button>
          </div>
        </div>
        {joinOpen && (
          <div className="rel-join">
            {([1, 2, 3] as const).map((j) => (
              <label key={j}>
                <input type="radio" name="join" checked={(spec.joinType ?? 1) === j} onChange={() => setSpec({ ...spec, joinType: j })} />
                {j === 1 && 'Об’єднання лише тих записів, у яких пов’язані поля обох таблиць збігаються.'}
                {j === 2 && `Об’єднання всіх записів з «${pt?.name ?? ''}» і лише тих записів з «${ft?.name ?? ''}», у яких пов’язані поля збігаються.`}
                {j === 3 && `Об’єднання всіх записів з «${ft?.name ?? ''}» і лише тих записів з «${pt?.name ?? ''}», у яких пов’язані поля збігаються.`}
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Дія для відкриття вікна «Зв'язки» з наявними зв'язками на схемі. */
export function prepareRelationshipsLayout() {
  const d = getState().db;
  if (Object.keys(d.relationshipLayout ?? {}).length === 0 && d.relationships.length) {
    setState({ db: withTables(d, d.relationships.flatMap((r) => [r.primaryTableId, r.foreignTableId])) });
  }
}
