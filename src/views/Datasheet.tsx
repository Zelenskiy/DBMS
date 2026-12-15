import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openAdvancedFilter, registerBeforeClose } from '../actions';
import { DataError, defaultValues, deleteRows, insertRow, updateRow, validateFieldValue } from '../data/db';
import { cascadeDeleteCount } from '../data/relationships';
import { filterTableRows } from '../data/query';
import { editText, formatValue, isNumericType, parseInput } from '../data/fieldTypes';
import type { CellValue, FieldDef, Row, TableDef } from '../data/types';
import { evaluate, toBool } from '../expr/evaluate';
import { parseCriteria } from '../expr/parser';
import { storedToDate } from '../data/fieldTypes';
import {
  alertError,
  confirm,
  getState,
  setCommands,
  setDb,
  setState,
  updateTab,
  type ColumnFilter,
  type DocTab,
  type SortSpec,
} from '../store';
import { ContextMenu, type MenuState } from '../ui/ContextMenu';
import { Icon } from '../ui/icons';
import { isCoarsePointer } from '../ui/touch';

const NEW = '__new__';
/** Порожній рядок «*», що з'являється під новим записом, щойно в нього почали вводити дані. */
const NEW2 = '__new2__';
const ROW_H = 21;

interface Buffer {
  rowId: string; // NEW для нового запису
  values: Record<string, CellValue>;
  dirty: boolean;
}

interface Pos {
  row: number; // індекс у видимому списку; === visible.length — рядок нового запису
  col: number;
}

/* ---------------------- Сортування й фільтр ---------------------- */

function sortValue(f: FieldDef, v: CellValue): number | string | null {
  if (v === null || v === undefined || v === '') return null;
  if (f.type === 'dateTime' && typeof v === 'string') return storedToDate(v)?.getTime() ?? null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

export function sortRows(table: TableDef, rows: Row[], sort: SortSpec[]): Row[] {
  if (!sort.length) return rows;
  const specs = sort.map((s) => ({ ...s, f: table.fields.find((x) => x.id === s.fieldId)! })).filter((s) => s.f);
  return [...rows].sort((a, b) => {
    for (const s of specs) {
      const va = sortValue(s.f, a[s.f.id]);
      const vb = sortValue(s.f, b[s.f.id]);
      let c = 0;
      if (va === null && vb === null) c = 0;
      else if (va === null) c = -1;
      else if (vb === null) c = 1;
      else if (typeof va === 'number' && typeof vb === 'number') c = va - vb;
      else c = String(va).localeCompare(String(vb), 'uk', { sensitivity: 'base', numeric: true });
      if (c) return s.dir === 'asc' ? c : -c;
    }
    return 0;
  });
}

function exprValue(f: FieldDef, v: CellValue) {
  if (v === undefined) return null;
  if (f.type === 'dateTime' && typeof v === 'string') return storedToDate(v);
  return v;
}

export function matchesFilters(table: TableDef, row: Row, filters: ColumnFilter[]): boolean {
  for (const flt of filters) {
    const f = table.fields.find((x) => x.id === flt.fieldId);
    if (!f) continue;
    const v = row[f.id] ?? null;
    if (flt.values) {
      if (!flt.values.includes(formatValue(f, v))) return false;
    }
    if (flt.criteria) {
      try {
        const r = evaluate(parseCriteria(flt.criteria), { implicit: exprValue(f, v) });
        if (r === null || !toBool(r)) return false;
      } catch {
        return false;
      }
    }
  }
  return true;
}

/* ---------------------- Компонент ---------------------- */

export function DatasheetView({ tab, table, active }: { tab: DocTab; table: TableDef; active: boolean }) {
  const fields = table.fields;
  const sort = tab.sort ?? [];
  const filters = tab.filters ?? [];
  const filterOn = tab.filterOn ?? false;

  const [refreshTick, setRefreshTick] = useState(0);
  /** Порядок видимих записів і всі ідентифікатори таблиці на момент обчислення (щоб відрізняти нові записи від відфільтрованих). */
  const orderRef = useRef<{ key: string; ids: string[]; all: Set<string> }>({ key: '', ids: [], all: new Set() });
  const [pos, setPos] = useState<Pos>({ row: 0, col: 0 });
  const [buffer, setBuffer] = useState<Buffer | null>(null);
  /** auto — поле введення показано автоматично (сенсорний екран) і не отримує фокус програмно. */
  const [editingRaw, setEditing] = useState<{ text: string; original: string; cell: string; auto?: boolean } | null>(null);
  const coarse = useMemo(isCoarsePointer, []);
  // Редагування належить конкретній клітинці; після переходу на іншу воно вже не діє.
  const editing = editingRaw && editingRaw.cell === `${pos.row}:${pos.col}` ? editingRaw : null;
  const [selRows, setSelRows] = useState<number[]>([]);
  const [selCols, setSelCols] = useState<number[]>([]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [filterMenu, setFilterMenu] = useState<{ fieldId: string; x: number; y: number } | null>(null);
  const [search, setSearch] = useState('');

  const gridRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  /* --- Видимий порядок записів: зберігається між редагуваннями, як в Access, до «Оновити все» --- */
  const visible: Row[] = useMemo(() => {
    const adv = filterOn ? (tab.advFilter ?? []) : [];
    const key = JSON.stringify([sort, filterOn ? filters : [], adv, refreshTick]);
    const byId = new Map(table.rows.map((r) => [r._id, r]));
    if (orderRef.current.key !== key) {
      let base = table.rows;
      if (adv.length) {
        try {
          base = filterTableRows(getState().db, table, adv);
        } catch {
          base = [];
        }
      }
      if (filterOn && filters.length) base = base.filter((r) => matchesFilters(table, r, filters));
      orderRef.current = { key, ids: sortRows(table, base, sort).map((r) => r._id), all: new Set(byId.keys()) };
    } else {
      const known = orderRef.current.all;
      const kept = orderRef.current.ids.filter((id) => byId.has(id));
      // нові записи (додані після обчислення порядку) показуються в кінці, як в Access
      const added = table.rows.filter((r) => !known.has(r._id)).map((r) => r._id);
      orderRef.current = { key, ids: [...kept, ...added], all: new Set(byId.keys()) };
    }
    return orderRef.current.ids.map((id) => byId.get(id)!);
  }, [table, sort, filters, filterOn, refreshTick, tab.advFilter]);

  const newRowIndex = visible.length;
  const newPending = (buffer?.rowId === NEW && buffer.dirty) || (pos.row === newRowIndex && !!editing && editing.text !== editing.original);
  const totalRows = visible.length + 1 + (newPending ? 1 : 0);
  const rowIdAt = (i: number) => (i < visible.length ? visible[i]._id : i === newRowIndex ? NEW : NEW2);
  const rowAt = (i: number): Row | null => (i < visible.length ? visible[i] : null);

  const newDefaults = useMemo(() => defaultValues(table), [table]);

  const valueAt = (i: number, f: FieldDef): CellValue => {
    const id = rowIdAt(i);
    if (buffer && buffer.rowId === id && f.id in buffer.values) return buffer.values[f.id];
    if (id === NEW || id === NEW2) return null;
    return rowAt(i)![f.id] ?? null;
  };

  /* --- Позиція --- */
  const clampPos = (p: Pos): Pos => ({
    row: Math.max(0, Math.min(totalRows - 1, p.row)),
    col: Math.max(0, Math.min(fields.length - 1, p.col)),
  });

  useEffect(() => {
    // якщо записи зникли (видалення/фільтр), позиція лишається в межах
    setPos((p) => clampPos(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalRows, fields.length]);

  useEffect(() => {
    if (!active) return;
    const f = fields[pos.col];
    setState({ statusText: f?.description || 'Готово' });
  }, [active, pos.col, fields]);

  useEffect(() => {
    if (editing && !editing.auto) inputRef.current?.focus();
  }, [editing]);

  // На сенсорному екрані поточна клітинка одразу стає полем введення:
  // повторний дотик до неї відкриває екранну клавіатуру (програмний фокус її не відкриває).
  useEffect(() => {
    if (!coarse || !active || editing) return;
    const f = fields[pos.col];
    if (!f || f.type === 'autoNumber' || f.type === 'yesNo') return;
    const text = editText(f, valueAt(pos.row, f));
    setEditing({ text, original: text, cell: `${pos.row}:${pos.col}`, auto: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coarse, active, editing, pos, buffer, table]);

  const focusGrid = () => gridRef.current?.focus({ preventScroll: true });

  const scrollIntoView = (p: Pos) => {
    const el = gridRef.current?.querySelector(`[data-pos="${p.row}:${p.col}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  /* --- Збереження клітинки й запису --- */

  const commitCell = useCallback(async (): Promise<boolean> => {
    if (!editing) return true;
    const f = fields[pos.col];
    if (editing.text === editing.original) {
      setEditing(null);
      return true;
    }
    const parsed = parseInput(f, editing.text);
    if (!parsed.ok) {
      await alertError(parsed.error);
      inputRef.current?.focus();
      return false;
    }
    const err = validateFieldValue({ ...f, required: false }, parsed.value);
    if (err) {
      await alertError(err);
      inputRef.current?.focus();
      return false;
    }
    const rowId = rowIdAt(pos.row);
    setBuffer((b) => {
      const base = b && b.rowId === rowId ? b : { rowId, values: {}, dirty: false };
      return { ...base, values: { ...base.values, [f.id]: parsed.value }, dirty: true };
    });
    setEditing(null);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, pos, fields, visible]);

  /** Зберігає поточний запис. Буфер передається явно, бо setBuffer асинхронний. */
  const saveBuffer = async (b: Buffer | null): Promise<boolean> => {
    if (!b || !b.dirty) {
      setBuffer(null);
      return true;
    }
    try {
      const db = getState().db;
      if (b.rowId === NEW) setDb(insertRow(db, table.id, b.values).db);
      else setDb(updateRow(db, table.id, b.rowId, b.values));
      setBuffer(null);
      return true;
    } catch (e) {
      await alertError(e instanceof DataError ? e.message : String(e));
      focusGrid();
      if (e instanceof DataError && e.fieldId) {
        const col = fields.findIndex((f) => f.id === e.fieldId);
        if (col >= 0) setPos((p) => ({ ...p, col }));
      }
      return false;
    }
  };

  /** Завершує редагування клітинки й зберігає запис. */
  const commitRow = async (): Promise<boolean> => {
    let b = buffer;
    if (editing) {
      const f = fields[pos.col];
      if (editing.text !== editing.original) {
        const parsed = parseInput(f, editing.text);
        if (!parsed.ok) {
          await alertError(parsed.error);
          return false;
        }
        const err = validateFieldValue({ ...f, required: false }, parsed.value);
        if (err) {
          await alertError(err);
          return false;
        }
        const rowId = rowIdAt(pos.row);
        const base = b && b.rowId === rowId ? b : { rowId, values: {}, dirty: false };
        b = { ...base, values: { ...base.values, [f.id]: parsed.value }, dirty: true };
        setBuffer(b);
      }
      setEditing(null);
    }
    return saveBuffer(b);
  };

  const moveTo = async (target: Pos, opts: { keepSelection?: boolean } = {}) => {
    if (busy.current) return;
    busy.current = true;
    try {
      // Перехід за межі нового запису (Tab з останнього поля): зберегти запис і почати наступний новий.
      const pastNew = pos.row === newRowIndex && target.row > newRowIndex;
      const hadData = !!buffer?.dirty || (!!editing && editing.text !== editing.original);
      let t = clampPos(target);
      if (pastNew) {
        if (!(await commitRow())) return;
        t = { row: hadData ? newRowIndex + 1 : newRowIndex, col: hadData ? target.col : pos.col };
      } else if (t.row !== pos.row) {
        if (!(await commitRow())) return;
      } else if (!(await commitCell())) return;
      // після вставлення нового запису він стає останнім видимим рядком
      setPos(t);
      if (!opts.keepSelection) {
        setSelRows([]);
        setSelCols([]);
      }
      requestAnimationFrame(() => scrollIntoView(t));
      focusGrid();
    } finally {
      busy.current = false;
    }
  };

  const cancelRow = () => {
    setEditing(null);
    setBuffer(null);
  };

  useEffect(() => {
    registerBeforeClose(tab.key, () => commitRow());
    return () => registerBeforeClose(tab.key, null);
  });

  /* --- Редагування --- */

  const startEdit = (initial?: string) => {
    const f = fields[pos.col];
    if (!f || f.type === 'autoNumber') return;
    if (f.type === 'yesNo') {
      toggleCheckbox(pos.row, pos.col);
      return;
    }
    const current = editText(f, valueAt(pos.row, f));
    setEditing({ text: initial ?? current, original: current, cell: `${pos.row}:${pos.col}` });
  };

  const setCellValue = (row: number, f: FieldDef, value: CellValue) => {
    const rowId = rowIdAt(row);
    setBuffer((b) => {
      const base = b && b.rowId === rowId ? b : { rowId, values: {}, dirty: false };
      return { ...base, values: { ...base.values, [f.id]: value }, dirty: true };
    });
  };

  const toggleCheckbox = async (row: number, col: number) => {
    if (row !== pos.row || col !== pos.col) {
      await moveTo({ row, col });
    }
    const f = fields[col];
    const v = valueAt(row, f);
    const base = row >= newRowIndex && buffer?.rowId !== rowIdAt(row) ? newDefaults[f.id] : v;
    setCellValue(row, f, !(base === true));
  };

  /* --- Команди стрічки --- */

  /**
   * Сортування за поточним стовпцем або за кількома виділеними:
   * спочатку за найлівішим, далі за наступними (як в Access).
   */
  const setSort = (dir: 'asc' | 'desc' | null, col?: number) => {
    const cols = col !== undefined ? [col] : selCols.length ? [...selCols].sort((a, b) => a - b) : [pos.col];
    const ids = cols.map((c) => fields[c]?.id).filter(Boolean) as string[];
    if (!ids.length) return;
    commitRow().then((ok) => {
      if (!ok) return;
      updateTab(tab.key, { sort: dir ? ids.map((fieldId) => ({ fieldId, dir })) : [] });
    });
  };

  const setFilters = (next: ColumnFilter[], on = true) => {
    commitRow().then((ok) => {
      if (!ok) return;
      const adv = on ? tab.advFilter : undefined;
      updateTab(tab.key, { filters: next, advFilter: adv, filterOn: on && (next.length > 0 || !!adv?.length) });
      setPos({ row: 0, col: pos.col });
    });
  };

  const filterBySelection = (mode: 'eq' | 'ne' = 'eq') => {
    const f = fields[pos.col];
    if (!f || pos.row >= visible.length) return;
    const text = formatValue(f, valueAt(pos.row, f));
    const rest = filters.filter((x) => x.fieldId !== f.id);
    if (mode === 'eq') setFilters([...rest, { fieldId: f.id, values: [text] }]);
    else {
      const all = [...new Set(table.rows.map((r) => formatValue(f, r[f.id] ?? null)))].filter((t) => t !== text);
      setFilters([...rest, { fieldId: f.id, values: all }]);
    }
  };

  const deleteSelected = async () => {
    const rows = (selRows.length ? selRows : [pos.row]).filter((i) => i < visible.length);
    if (!rows.length) {
      cancelRow();
      return;
    }
    const n = rows.length;
    const ids = rows.map((i) => visible[i]._id);
    let cascade = 0;
    try {
      cascade = cascadeDeleteCount(getState().db, table.id, ids);
    } catch (e) {
      await alertError(e instanceof DataError ? e.message : String(e));
      focusGrid();
      return;
    }
    const ok = await confirm(
      cascade > 0
        ? `Зв’язки, для яких указано каскадне видалення, призведуть до видалення ${n + cascade} записів у цій і пов’язаних таблицях (у пов’язаних таблицях — ${cascade}).\n\nДійсно видалити ці записи?`
        : `Ви збираєтеся видалити ${n} ${n === 1 ? 'запис' : n < 5 ? 'записи' : 'записів'}.\n\nЯкщо натиснути кнопку «Так», цю операцію видалення не можна буде скасувати.\nДійсно видалити ці записи?`,
    );
    if (!ok) return;
    setEditing(null);
    setBuffer(null);
    try {
      setDb(deleteRows(getState().db, table.id, ids));
    } catch (e) {
      await alertError(e instanceof DataError ? e.message : String(e));
    }
    setSelRows([]);
    focusGrid();
  };

  const findNext = (text: string, from: Pos = pos) => {
    const q = text.trim().toLocaleLowerCase('uk');
    if (!q) return;
    const n = visible.length * fields.length;
    const start = from.row * fields.length + from.col;
    for (let k = 1; k <= n; k++) {
      const idx = (start + k) % n;
      const r = Math.floor(idx / fields.length);
      const c = idx % fields.length;
      if (formatValue(fields[c], visible[r][fields[c].id] ?? null).toLocaleLowerCase('uk').includes(q)) {
        const p = { row: r, col: c };
        setPos(p);
        requestAnimationFrame(() => scrollIntoView(p));
        return;
      }
    }
  };

  useEffect(() => {
    if (!active) return;
    const hasFilter = filters.length > 0 || !!tab.advFilter?.length;
    setCommands({
      save: { run: () => void commitRow(), enabled: !!buffer?.dirty || !!editing },
      sortAsc: { run: () => setSort('asc') },
      sortDesc: { run: () => setSort('desc') },
      clearSort: { run: () => setSort(null), enabled: sort.length > 0 },
      filter: {
        run: () => {
          const th = gridRef.current?.querySelector(`[data-col="${pos.col}"]`)?.getBoundingClientRect();
          if (th) setFilterMenu({ fieldId: fields[pos.col].id, x: th.left, y: th.bottom });
        },
      },
      filterBySelection: { run: () => filterBySelection('eq'), enabled: pos.row < visible.length },
      toggleFilter: { run: () => updateTab(tab.key, { filterOn: !filterOn }), enabled: hasFilter, active: filterOn && hasFilter },
      clearFilters: { run: () => setFilters([], false), enabled: hasFilter },
      advancedFilter: { run: () => commitRow().then((ok) => ok && openAdvancedFilter()) },
      newRecord: { run: () => moveTo({ row: newRowIndex, col: 0 }) },
      deleteRecord: { run: deleteSelected, enabled: pos.row < visible.length || selRows.length > 0 },
      find: { run: () => searchRef.current?.focus() },
      refresh: {
        run: () =>
          commitRow().then((ok) => {
            if (ok) setRefreshTick((t) => t + 1);
          }),
      },
    });
  });
  useEffect(() => () => setCommands({}), []);

  /* --- Клавіатура --- */

  const onGridKey = (e: React.KeyboardEvent) => {
    if (editing) return;
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (k === 'ArrowDown') moveTo({ row: pos.row + 1, col: pos.col });
    else if (k === 'ArrowUp') moveTo({ row: pos.row - 1, col: pos.col });
    else if (k === 'ArrowRight') moveTo({ row: pos.row, col: pos.col + 1 });
    else if (k === 'ArrowLeft') moveTo({ row: pos.row, col: pos.col - 1 });
    else if (k === 'Home') moveTo({ row: ctrl ? 0 : pos.row, col: 0 });
    else if (k === 'End') moveTo({ row: ctrl ? totalRows - 1 : pos.row, col: fields.length - 1 });
    else if (k === 'PageDown') moveTo({ row: pos.row + 20, col: pos.col });
    else if (k === 'PageUp') moveTo({ row: pos.row - 20, col: pos.col });
    else if (k === 'Tab' || k === 'Enter') {
      if (k === 'Enter' && ctrl) return;
      const dir = e.shiftKey ? -1 : 1;
      let { row, col } = pos;
      col += dir;
      if (col >= fields.length) {
        col = 0;
        row++;
      } else if (col < 0) {
        col = fields.length - 1;
        row--;
      }
      if (row < 0 || row > totalRows) return;
      moveTo({ row, col });
    } else if (k === 'F2') startEdit();
    else if (k === 'Escape') cancelRow();
    else if (k === 'Delete') {
      if (selRows.length) deleteSelected();
      else {
        const f = fields[pos.col];
        if (f && f.type !== 'autoNumber' && f.type !== 'yesNo') setCellValue(pos.row, f, null);
      }
    } else if (k === ' ' && fields[pos.col]?.type === 'yesNo') toggleCheckbox(pos.row, pos.col);
    else if (ctrl && (k === 's' || k === 'S')) {
      e.preventDefault();
      commitRow();
      return;
    } else if (ctrl && (k === 'f' || k === 'F')) {
      searchRef.current?.focus();
    } else if (ctrl && k === '+') moveTo({ row: newRowIndex, col: 0 });
    else if (k.length === 1 && !ctrl && !e.altKey) {
      startEdit(k);
    } else return;
    e.preventDefault();
  };

  const onInputKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    const k = e.key;
    if (k === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditing(null);
      focusGrid();
      return;
    }
    if (k === 'Enter' || k === 'Tab' || k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      let { row, col } = pos;
      if (k === 'ArrowDown') row++;
      else if (k === 'ArrowUp') row--;
      else {
        col += e.shiftKey ? -1 : 1;
        if (col >= fields.length) {
          col = 0;
          row++;
        } else if (col < 0) {
          col = fields.length - 1;
          row--;
        }
      }
      if (row < 0) row = 0;
      if (row > totalRows) row = totalRows;
      await moveTo({ row, col });
    }
    if ((e.ctrlKey || e.metaKey) && (k === 's' || k === 'S')) {
      e.preventDefault();
      await commitRow();
    }
  };

  /* --- Ширина стовпців --- */

  const colWidth = (f: FieldDef) =>
    widths[f.id] ?? (f.type === 'yesNo' ? 70 : f.type === 'autoNumber' ? 70 : isNumericType(f.type) ? 100 : f.type === 'dateTime' ? 140 : f.type === 'longText' ? 220 : 150);

  const startResize = (e: React.MouseEvent, f: FieldDef) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidth(f);
    const move = (ev: MouseEvent) => setWidths((w) => ({ ...w, [f.id]: Math.max(30, startW + ev.clientX - startX) }));
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  };

  /* --- Контекстні меню --- */

  const headerMenu = (col: number, x: number, y: number) => {
    const f = fields[col];
    const numeric = isNumericType(f.type) || f.type === 'dateTime';
    setMenu({
      x,
      y,
      items: [
        { label: numeric ? 'Сортувати від найменшого до найбільшого' : 'Сортувати від А до Я', icon: 'sortAsc', onClick: () => setSort('asc', col) },
        { label: numeric ? 'Сортувати від найбільшого до найменшого' : 'Сортувати від Я до А', icon: 'sortDesc', onClick: () => setSort('desc', col) },
        { separator: true },
        {
          label: `Очистити фільтр з «${f.caption || f.name}»`,
          icon: 'clearFilter',
          disabled: !filters.some((x) => x.fieldId === f.id),
          onClick: () => setFilters(filters.filter((x) => x.fieldId !== f.id)),
        },
        { label: 'Фільтр…', icon: 'filter', onClick: () => setFilterMenu({ fieldId: f.id, x, y }) },
        { separator: true },
        { label: 'Ширина поля за вмістом', onClick: () => setWidths((w) => ({ ...w, [f.id]: autoWidth(f) })) },
      ],
    });
  };

  const autoWidth = (f: FieldDef) => {
    const texts = [f.caption || f.name, ...visible.slice(0, 500).map((r) => formatValue(f, r[f.id] ?? null))];
    const longest = Math.max(...texts.map((t) => t.length));
    return Math.min(500, Math.max(50, longest * 7.5 + 28));
  };

  const cellMenu = (row: number, col: number, x: number, y: number) => {
    const f = fields[col];
    const isNew = row >= visible.length;
    setMenu({
      x,
      y,
      items: [
        { label: 'Фільтр за виділеним', icon: 'filterSelection', disabled: isNew, onClick: () => filterBySelection('eq') },
        { label: 'Виключити виділене', disabled: isNew, onClick: () => filterBySelection('ne') },
        { separator: true },
        { label: 'Сортувати за зростанням', icon: 'sortAsc', onClick: () => setSort('asc', col) },
        { label: 'Сортувати за спаданням', icon: 'sortDesc', onClick: () => setSort('desc', col) },
        { separator: true },
        {
          label: 'Копіювати',
          icon: 'copy',
          disabled: isNew,
          onClick: () => navigator.clipboard?.writeText(formatValue(f, valueAt(row, f))).catch(() => {}),
        },
        { label: 'Видалити запис', icon: 'deleteRecord', disabled: isNew, onClick: deleteSelected },
      ],
    });
  };

  /* --- Рендер --- */

  const sortDir = (f: FieldDef) => sort.find((s) => s.fieldId === f.id)?.dir;
  const filtered = (f: FieldDef) => filterOn && filters.some((x) => x.fieldId === f.id);
  const editingRowId = buffer?.dirty ? buffer.rowId : editing && editing.text !== editing.original ? rowIdAt(pos.row) : null;

  const renderCell = (i: number, f: FieldDef, col: number) => {
    const isCur = pos.row === i && pos.col === col;
    const isNewRow = i >= newRowIndex;
    const newPristine = isNewRow && buffer?.rowId !== rowIdAt(i);
    let content: React.ReactNode;
    if (isCur && editing) {
      content = (
        <input
          ref={inputRef}
          className="cell-input"
          value={editing.text}
          onChange={(e) => setEditing({ ...editing, text: e.target.value, auto: false })}
          onKeyDown={onInputKey}
          aria-label={f.name}
        />
      );
    } else if (f.type === 'yesNo') {
      const v = newPristine ? newDefaults[f.id] : valueAt(i, f);
      content = (
        <input
          type="checkbox"
          tabIndex={-1}
          checked={v === true}
          onChange={() => toggleCheckbox(i, col)}
          aria-label={f.name}
        />
      );
    } else if (f.type === 'autoNumber' && isNewRow) {
      content = <span className="placeholder">{newPristine && !(isCur && editing) ? '(Новий)' : ''}</span>;
    } else if (newPristine) {
      content = <span className="placeholder">{formatValue(f, newDefaults[f.id] ?? null)}</span>;
    } else {
      content = formatValue(f, valueAt(i, f));
    }
    const align = isNumericType(f.type) || f.type === 'dateTime' ? 'right' : f.type === 'yesNo' ? 'center' : 'left';
    return (
      <td
        key={f.id}
        data-pos={`${i}:${col}`}
        className={`cell${isCur ? ' current' : ''}${isCur && editing ? ' editing' : ''}${selCols.includes(col) ? ' col-selected' : ''}`}
        style={{ textAlign: align }}
        onMouseDown={(e) => {
          if (e.button !== 0 || (isCur && editing)) return;
          if ((e.target as HTMLElement).tagName === 'INPUT') return;
          e.preventDefault();
          if (isCur && !editing) {
            startEdit();
            return;
          }
          moveTo({ row: i, col });
        }}
        onDoubleClick={() => !editing && startEdit()}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!isCur) moveTo({ row: i, col });
          cellMenu(i, col, e.clientX, e.clientY);
        }}
      >
        {content}
      </td>
    );
  };

  const recordLabel = pos.row >= visible.length ? '' : String(pos.row + 1);
  const anyFilter = filters.length > 0 || !!tab.advFilter?.length;
  const filterActive = filterOn && anyFilter;
  const tableWidth = 24 + fields.reduce((s, f) => s + colWidth(f), 0);

  return (
    <div className="datasheet">
      <div className="ds-scroll" ref={gridRef} tabIndex={0} onKeyDown={onGridKey}>
        <table className="ds-table" style={{ width: tableWidth }}>
          <colgroup>
            <col style={{ width: 24 }} />
            {fields.map((f) => (
              <col key={f.id} style={{ width: colWidth(f) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="corner" onClick={() => setSelRows(visible.map((_, i) => i))} title="Виділити всі записи" />
              {fields.map((f, col) => (
                <th
                  key={f.id}
                  data-col={col}
                  className={`${pos.col === col ? 'cur-col' : ''}${selCols.includes(col) ? ' col-selected' : ''}`}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('.th-drop, .col-resizer')) return;
                    // клік по заголовку виділяє стовпець; Shift — діапазон стовпців
                    if (e.shiftKey && selCols.length) {
                      const a = Math.min(selCols[0], col);
                      const b = Math.max(selCols[0], col);
                      setSelCols(Array.from({ length: b - a + 1 }, (_, k) => a + k));
                    } else {
                      moveTo({ row: pos.row, col }).then(() => setSelCols([col]));
                    }
                    focusGrid();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    headerMenu(col, e.clientX, e.clientY);
                  }}
                  title={f.description || undefined}
                >
                  <div className="th-inner">
                    <span className="th-label">{f.caption || f.name}</span>
                    {sortDir(f) && <span className="th-sort">{sortDir(f) === 'asc' ? '↑' : '↓'}</span>}
                    <button
                      className={`th-drop${filtered(f) ? ' filtered' : ''}`}
                      title="Сортування й фільтр"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        const r = (e.currentTarget.closest('th') as HTMLElement).getBoundingClientRect();
                        setFilterMenu({ fieldId: f.id, x: r.left, y: r.bottom });
                      }}
                    >
                      {filtered(f) ? <Icon name="toggleFilter" size={11} /> : '▾'}
                    </button>
                  </div>
                  <span className="col-resizer" onMouseDown={(e) => startResize(e, f)} onDoubleClick={() => setWidths((w) => ({ ...w, [f.id]: autoWidth(f) }))} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: totalRows }, (_, i) => {
              const id = rowIdAt(i);
              const isNewRow = i >= newRowIndex;
              const marker = editingRowId === id ? '✎' : pos.row === i ? '▶' : isNewRow ? '*' : '';
              return (
                <tr key={id === NEW ? NEW : id} className={`${selRows.includes(i) ? 'row-selected ' : ''}${pos.row === i ? 'cur-row' : ''}`} style={{ height: ROW_H }}>
                  <td
                    className="row-selector"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (e.shiftKey && selRows.length) {
                        const a = Math.min(selRows[0], i);
                        const b = Math.max(selRows[0], i);
                        setSelRows(Array.from({ length: b - a + 1 }, (_, k) => a + k).filter((x) => x < visible.length));
                      } else if (e.ctrlKey || e.metaKey) {
                        setSelRows(selRows.includes(i) ? selRows.filter((x) => x !== i) : [...selRows, i]);
                      } else {
                        moveTo({ row: i, col: pos.col }, { keepSelection: true }).then(() => setSelRows(isNewRow ? [] : [i]));
                      }
                      focusGrid();
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!isNewRow && !selRows.includes(i)) setSelRows([i]);
                      setMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: [
                          { label: 'Новий запис', icon: 'newRecord', onClick: () => moveTo({ row: newRowIndex, col: 0 }) },
                          { label: 'Видалити запис', icon: 'deleteRecord', disabled: isNewRow, onClick: deleteSelected },
                        ],
                      });
                    }}
                  >
                    {marker}
                  </td>
                  {fields.map((f, col) => renderCell(i, f, col))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="ds-nav">
        <span>Запис:</span>
        <button title="Перший запис" onClick={() => moveTo({ row: 0, col: pos.col })}>
          |◀
        </button>
        <button title="Попередній запис" onClick={() => moveTo({ row: pos.row - 1, col: pos.col })}>
          ◀
        </button>
        <input
          className="ds-nav-pos"
          key={recordLabel}
          defaultValue={recordLabel}
          aria-label="Поточний запис"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const n = Number((e.target as HTMLInputElement).value);
              if (n >= 1) moveTo({ row: n - 1, col: pos.col });
            }
          }}
        />
        <span>з {visible.length}</span>
        <button title="Наступний запис" onClick={() => moveTo({ row: pos.row + 1, col: pos.col })}>
          ▶
        </button>
        <button title="Останній запис" onClick={() => moveTo({ row: Math.max(0, visible.length - 1), col: pos.col })}>
          ▶|
        </button>
        <button title="Новий (пустий) запис" onClick={() => moveTo({ row: newRowIndex, col: 0 })}>
          ▶*
        </button>
        <span className="ds-sep" />
        <button
          className={`ds-filter-flag${filterActive ? ' on' : ''}`}
          disabled={!anyFilter}
          onClick={() => updateTab(tab.key, { filterOn: !filterOn })}
          title="Застосувати або скасувати фільтр"
        >
          {!anyFilter ? 'Без фільтра' : filterActive ? 'Відфільтровано' : 'Невідфільтровано'}
        </button>
        <input
          ref={searchRef}
          className="ds-search"
          placeholder="Пошук"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            findNext(e.target.value, { row: 0, col: -1 });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') findNext(search);
            if (e.key === 'Escape') focusGrid();
          }}
        />
      </div>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      {filterMenu && (
        <FilterPopup
          table={table}
          field={fields.find((f) => f.id === filterMenu.fieldId)!}
          x={filterMenu.x}
          y={filterMenu.y}
          current={filters.find((x) => x.fieldId === filterMenu.fieldId)}
          sortDir={sort.find((s) => s.fieldId === filterMenu.fieldId)?.dir}
          onSort={(dir) => {
            setSort(dir, fields.findIndex((f) => f.id === filterMenu.fieldId));
            setFilterMenu(null);
          }}
          onApply={(flt) => {
            const rest = filters.filter((x) => x.fieldId !== filterMenu.fieldId);
            setFilters(flt ? [...rest, flt] : rest);
            setFilterMenu(null);
          }}
          onClose={() => setFilterMenu(null)}
        />
      )}
    </div>
  );
}

/* ---------------------- Спливне меню фільтра стовпця ---------------------- */

function FilterPopup({
  table,
  field,
  x,
  y,
  current,
  sortDir,
  onSort,
  onApply,
  onClose,
}: {
  table: TableDef;
  field: FieldDef;
  x: number;
  y: number;
  current?: ColumnFilter;
  sortDir?: 'asc' | 'desc';
  onSort: (dir: 'asc' | 'desc') => void;
  onApply: (f: ColumnFilter | null) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const values = useMemo(() => {
    const sorted = [...new Set(table.rows.map((r) => formatValue(field, r[field.id] ?? null)))];
    return sorted.sort((a, b) => {
      if (a === '') return -1;
      if (b === '') return 1;
      const na = Number(a.replace(/[^\d,.-]/g, '').replace(',', '.'));
      const nb = Number(b.replace(/[^\d,.-]/g, '').replace(',', '.'));
      if (isNumericType(field.type) && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.localeCompare(b, 'uk', { numeric: true });
    });
  }, [table, field]);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(current?.values ?? values));
  const [criteria, setCriteria] = useState(current?.criteria ?? '');
  const [error, setError] = useState('');

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onClose]);

  const numeric = isNumericType(field.type) || field.type === 'dateTime';
  const allChecked = checked.size === values.length;

  const apply = () => {
    if (criteria.trim()) {
      try {
        parseCriteria(criteria);
      } catch (e) {
        setError((e as Error).message);
        return;
      }
    }
    const flt: ColumnFilter = { fieldId: field.id };
    if (!allChecked) flt.values = [...checked];
    if (criteria.trim()) flt.criteria = criteria.trim();
    onApply(flt.values || flt.criteria ? flt : null);
  };

  return (
    <div
      className="filter-popup"
      ref={ref}
      style={{ left: Math.max(4, Math.min(x, window.innerWidth - Math.min(300, window.innerWidth - 16) - 8)), top: Math.max(4, Math.min(y, window.innerHeight - 440)) }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <button className={sortDir === 'asc' ? 'on' : ''} onClick={() => onSort('asc')}>
        <Icon name="sortAsc" /> {numeric ? 'Сортувати від найменшого до найбільшого' : 'Сортувати від А до Я'}
      </button>
      <button className={sortDir === 'desc' ? 'on' : ''} onClick={() => onSort('desc')}>
        <Icon name="sortDesc" /> {numeric ? 'Сортувати від найбільшого до найменшого' : 'Сортувати від Я до А'}
      </button>
      <button disabled={!current} onClick={() => onApply(null)}>
        <Icon name="clearFilter" /> Очистити фільтр з «{field.caption || field.name}»
      </button>
      <div className="fp-sep" />
      <label className="fp-criteria">
        Умова (як в Access):
        <input
          value={criteria}
          placeholder={numeric ? '>100 або Between 1 And 10' : 'Like "*текст*"'}
          onChange={(e) => {
            setCriteria(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => e.key === 'Enter' && apply()}
        />
      </label>
      {error && <div className="fp-error">{error}</div>}
      <div className="fp-list">
        <label>
          <input type="checkbox" checked={allChecked} onChange={() => setChecked(allChecked ? new Set() : new Set(values))} />
          (Виділити все)
        </label>
        {values.map((v) => (
          <label key={v}>
            <input
              type="checkbox"
              checked={checked.has(v)}
              onChange={() => {
                const n = new Set(checked);
                if (n.has(v)) n.delete(v);
                else n.add(v);
                setChecked(n);
              }}
            />
            {v === '' ? '(Пусті)' : v}
          </label>
        ))}
      </div>
      <div className="fp-buttons">
        <button className="btn primary" onClick={apply}>
          OK
        </button>
        <button className="btn" onClick={onClose}>
          Скасувати
        </button>
      </div>
    </div>
  );
}
