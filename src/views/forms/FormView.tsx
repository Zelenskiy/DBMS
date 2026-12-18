import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { openByName, registerBeforeClose, requestCloseTab, saveFormTab } from '../../actions';
import { DataError, defaultValues, deleteRows, insertRow, updateRow } from '../../data/db';
import { cascadeDeleteCount } from '../../data/relationships';
import { editText, parseInput } from '../../data/fieldTypes';
import { boundField, controlValue, displayValue, type ExprScope } from '../../data/formExpr';
import { cellToValue, formSectionOrder, loadRecordSet, type RecordSet, type SourceRow } from '../../data/forms';
import { compare, type Value } from '../../expr/evaluate';
import type { CellValue, ControlDef, FieldDef, FormDef, SectionDef } from '../../data/types';
import { alertError, confirm, getState, prompt, setCommands, setDb, setState, updateTab, useAppState, type DocTab } from '../../store';
import { controlStyle, StaticControl, textAlign } from './render';
import { useRecordSet } from './useRecordSet';

/** Буфер редагування поточного запису. */
interface EditBuffer {
  rowId: string | null;
  /** Введений текст за id елемента (ще не перетворений). */
  texts: Record<string, string>;
  /** Значення, вибрані прапорцями та списками, за назвою поля. */
  values: Record<string, CellValue>;
}

const NEW = '\u0000new';
const lower = (s: string) => s.toLocaleLowerCase('uk');

function comboOptions(c: ControlDef, db: ReturnType<typeof getState>['db']): { value: CellValue; text: string }[] {
  const src = (c.rowSource ?? '').trim();
  if (!src) return [];
  if (c.rowSourceType === 'valueList') {
    return src
      .split(';')
      .map((s) => s.trim().replace(/^"(.*)"$/, '$1'))
      .filter((s) => s !== '')
      .map((s) => ({ value: s, text: s }));
  }
  try {
    const rs = loadRecordSet(db, src);
    const bound = Math.max(1, c.boundColumn ?? 1) - 1;
    const widths = (c.columnWidths ?? '').split(';').map((w) => w.trim());
    const count = Math.max(1, c.columnCount ?? 1);
    let shown = 0;
    for (let i = 0; i < Math.min(count, rs.fields.length); i++) {
      if (!/^0+([.,]0*)?\s*(см|cm)?$/i.test(widths[i] ?? '')) {
        shown = i;
        break;
      }
    }
    return rs.rows.map((r) => {
      const vals = rs.fields.map((f) => r.values[f.name]);
      const text = rs.fields[shown] ? displayValue(cellToValue(rs.fields[shown], vals[shown]), {}, rs.fields[shown]) : '';
      return { value: vals[bound] ?? null, text };
    });
  } catch {
    return [];
  }
}

/** Режим форми: одна форма або неперервні форми, з кнопками переходів і редагуванням записів. */
export function FormRunView({ tab, active }: { tab: DocTab; active: boolean }) {
  const form = tab.formDraft!;
  const db = useAppState((s) => s.db);
  const state = useRecordSet(form.recordSource, tab.runSeq);
  const rs: RecordSet | null = state.status === 'ready' ? state.rs : null;
  const table = rs?.kind === 'table' && rs.tableId ? db.tables.find((t) => t.id === rs.tableId) : undefined;
  const editable = !!table && form.allowEdits;
  const canAdd = !!table && form.allowAdditions;
  const canDelete = !!table && form.allowDeletions;

  const [curId, setCurId] = useState<string | null>(null);
  const [buf, setBuf] = useState<EditBuffer | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [sort, setSort] = useState<{ field: string; dir: 'asc' | 'desc' } | null>(null);
  const [filter, setFilter] = useState<{ field: string; value: CellValue } | null>(null);
  const [filterOn, setFilterOn] = useState(false);
  const [unbound, setUnbound] = useState<Record<string, Value>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const bufRef = useRef(buf);
  bufRef.current = buf;
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const controls = useMemo(() => Object.values(form.sections).flatMap((s) => s.controls), [form]);

  // видимі записи: сортування, фільтр за виділеним, режим «Введення даних»
  const rows: SourceRow[] = useMemo(() => {
    if (!rs) return [];
    let list = rs.rows;
    if (form.dataEntry) list = list.filter((r) => added.includes(r.id));
    if (filter && filterOn) {
      list = list.filter((r) => {
        const v = r.values[filter.field];
        return v === filter.value || (v !== null && filter.value !== null && String(v) === String(filter.value));
      });
    }
    if (sort) {
      const f = rs.fields.find((x) => x.name === sort.field);
      list = [...list].sort((a, b) => {
        const va = cellToValue(f, a.values[sort.field]);
        const vb = cellToValue(f, b.values[sort.field]);
        const c = va === null && vb === null ? 0 : va === null ? -1 : vb === null ? 1 : compare(va, vb);
        return sort.dir === 'asc' ? c : -c;
      });
    }
    return list;
  }, [rs, sort, filter, filterOn, form.dataEntry, added]);

  const view = form.defaultView === 'continuous' ? 'continuous' : 'single';
  const isNew = curId === NEW || (rows.length === 0 && canAdd);
  const pos = isNew ? rows.length : Math.max(0, rows.findIndex((r) => r.id === curId));
  const current: SourceRow | null = isNew ? null : (rows[pos] ?? null);

  useEffect(() => {
    if (!rs) return;
    if (curId === null || (curId !== NEW && !rows.some((r) => r.id === curId))) {
      setCurId(form.dataEntry || rows.length === 0 ? NEW : rows[Math.min(pos, rows.length - 1)].id);
    }
  }, [rs, rows, curId, pos, form.dataEntry]);


  /** Значення полів запису з урахуванням незбережених змін. */
  const recordValues = (row: SourceRow | null, b: EditBuffer | null): Record<string, CellValue> => {
    const base: Record<string, CellValue> = row ? { ...row.values } : {};
    if (!row && table) {
      const d = defaultValues(table);
      for (const f of table.fields) base[f.name] = f.type === 'autoNumber' ? null : (d[f.id] ?? null);
    }
    const mine = b && b.rowId === (row?.id ?? NEW);
    if (mine) {
      Object.assign(base, b.values);
      for (const [cid, text] of Object.entries(b.texts)) {
        const c = controls.find((x) => x.id === cid);
        const f = c && boundField(c, rs?.fields ?? []);
        if (f) {
          const r = parseInput(f, text);
          if (r.ok) base[f.name] = r.value;
        }
      }
    }
    return base;
  };

  const scopeFor = (row: SourceRow | null): ExprScope => ({
    record: recordValues(row, buf),
    fields: rs?.fields ?? [],
    rows: rows.map((r) => r.values),
    controls,
    unbound,
  });

  /* --- Збереження запису --- */

  const commit = async (): Promise<boolean> => {
    const b = bufRef.current;
    if (!b || !rs || !table) {
      setBuf(null);
      return true;
    }
    const values: Record<string, CellValue> = {};
    for (const [name, v] of Object.entries(b.values)) {
      const f = table.fields.find((x) => x.name === name);
      if (f) values[f.id] = v;
    }
    for (const [cid, text] of Object.entries(b.texts)) {
      const c = controls.find((x) => x.id === cid);
      const sf = c && boundField(c, rs.fields);
      const f = sf && table.fields.find((x) => x.name === sf.name);
      if (!f) continue;
      const r = parseInput(f, text);
      if (!r.ok) {
        await alertError(r.error);
        return false;
      }
      values[f.id] = r.value;
    }
    try {
      if (b.rowId === NEW) {
        const res = insertRow(getState().db, table.id, values);
        setDb(res.db);
        setAdded((a) => [...a, res.row._id]);
        setCurId(res.row._id);
      } else if (b.rowId) {
        setDb(updateRow(getState().db, table.id, b.rowId, values));
      }
      setBuf(null);
      return true;
    } catch (e) {
      await alertError(e instanceof DataError ? e.message : String(e));
      return false;
    }
  };

  const undo = () => setBuf(null);

  const goto = async (id: string | null) => {
    if (id === curId) return;
    if (!(await commit())) return;
    setCurId(id);
  };
  const gotoIndex = (i: number) => {
    if (i >= rows.length) return canAdd ? goto(NEW) : undefined;
    return goto(rows[Math.max(0, i)]?.id ?? NEW);
  };

  const deleteCurrent = async () => {
    if (!table || !canDelete) return;
    if (isNew || !current) {
      undo();
      return;
    }
    const extra = cascadeDeleteCount(getState().db, table.id, [current.id]);
    const msg =
      `Ви збираєтеся видалити 1 запис(и).` +
      (extra > 0 ? `\n\nРазом із ним буде видалено пов’язані записи інших таблиць: ${extra}.` : '') +
      `\n\nЯкщо натиснути кнопку «Так», скасувати видалення буде неможливо.\nВидалити ці записи?`;
    if (!(await confirm(msg))) return;
    try {
      const next = rows[pos + 1]?.id ?? rows[pos - 1]?.id ?? NEW;
      setBuf(null);
      setDb(deleteRows(getState().db, table.id, [current.id]));
      setCurId(next);
    } catch (e) {
      alertError(e instanceof DataError ? e.message : String(e));
    }
  };

  const findNext = (text: string) => {
    const q = lower(text.trim());
    if (!q || !rs) return;
    const n = rows.length;
    for (let k = 1; k <= n; k++) {
      const r = rows[(pos + k) % n];
      for (const c of controls) {
        const f = boundField(c, rs.fields);
        if (!f) continue;
        if (lower(displayValue(cellToValue(f, r.values[f.name]), c, f)).includes(q)) {
          goto(r.id);
          return;
        }
      }
    }
    setState({ statusText: `Елемент «${text}» не знайдено.` });
    setTimeout(() => setState({ statusText: 'Готово' }), 2500);
  };

  const focusedField = () => {
    const c = controls.find((x) => x.id === focusId);
    return c && rs ? boundField(c, rs.fields) : undefined;
  };

  registerBeforeClose(tab.key, async () => {
    if (!bufRef.current) return true;
    if (await commit()) return true;
    return confirm('Не вдалося зберегти поточний запис.\n\nЗакрити без збереження змін?');
  });
  useEffect(() => () => registerBeforeClose(tab.key, null), [tab.key]);

  useEffect(() => {
    if (!active) return;
    const ff = focusedField();
    setCommands({
      save: { run: () => (buf ? void commit() : void saveFormTab(tab.key)) },
      newRecord: { run: () => goto(NEW), enabled: canAdd },
      deleteRecord: { run: () => deleteCurrent(), enabled: canDelete && !!current },
      refresh: { run: () => commit().then((ok) => ok && updateTab(tab.key, { runSeq: (tab.runSeq ?? 0) + 1 })) },
      sortAsc: { run: () => ff && setSort({ field: ff.name, dir: 'asc' }), enabled: !!ff },
      sortDesc: { run: () => ff && setSort({ field: ff.name, dir: 'desc' }), enabled: !!ff },
      clearSort: { run: () => setSort(null), enabled: !!sort },
      filterBySelection: {
        run: () => {
          if (!ff) return;
          setFilter({ field: ff.name, value: recordValues(current, buf)[ff.name] ?? null });
          setFilterOn(true);
        },
        enabled: !!ff && !isNew,
      },
      toggleFilter: { run: () => setFilterOn(!filterOn), enabled: !!filter, active: filterOn && !!filter },
      clearFilters: { run: () => (setFilter(null), setFilterOn(false)), enabled: !!filter },
      find: { run: () => searchRef.current?.focus() },
    });
  });
  useEffect(() => () => setCommands({}), []);

  /* --- Дії кнопок --- */

  const runButton = async (c: ControlDef) => {
    switch (c.onClick) {
      case 'firstRecord':
        return gotoIndex(0);
      case 'prevRecord':
        return pos > 0 ? gotoIndex(pos - 1) : undefined;
      case 'nextRecord':
        return pos < rows.length - 1 ? gotoIndex(pos + 1) : undefined;
      case 'lastRecord':
        return gotoIndex(rows.length - 1);
      case 'newRecord':
        return canAdd ? goto(NEW) : undefined;
      case 'saveRecord':
        return commit();
      case 'deleteRecord':
        return deleteCurrent();
      case 'undoRecord':
        return undo();
      case 'findRecord': {
        const t = await prompt('Пошук і заміна', 'Знайти:', search);
        if (t) {
          setSearch(t);
          findNext(t);
        }
        return;
      }
      case 'openForm':
        return c.onClickArg && openByName('form', c.onClickArg);
      case 'openReport':
        return c.onClickArg && openByName('report', c.onClickArg);
      case 'previewReport':
        return c.onClickArg && openByName('report', c.onClickArg, 'preview');
      case 'closeForm':
        return requestCloseTab(tab.key);
    }
  };

  /* --- Відображення --- */

  if (state.status === 'cancelled') {
    return (
      <div className="qr-empty">
        Відкриття форми скасовано.{' '}
        <button className="btn" onClick={() => updateTab(tab.key, { runSeq: (tab.runSeq ?? 0) + 1 })}>
          Повторити
        </button>
      </div>
    );
  }
  if (state.status === 'error') return <div className="qr-empty fv-error">{state.message}</div>;
  if (!rs && form.recordSource) return <div className="qr-empty">Завантаження…</div>;

  const renderControl = (c: ControlDef, row: SourceRow | null, isCur: boolean) => {
    if (c.visible === false) return null;
    const rowKey = row?.id ?? NEW;
    if (c.type === 'label' || c.type === 'line' || c.type === 'rectangle') return <StaticControl key={c.id} c={c} />;
    if (c.type === 'button') {
      return (
        <button
          key={c.id}
          className="fc fc-button live"
          style={controlStyle(c, { textAlign: 'center' })}
          disabled={c.enabled === false}
          title={c.statusBarText || undefined}
          onClick={() => runButton(c)}
        >
          {c.caption}
        </button>
      );
    }
    const f = rs ? boundField(c, rs.fields) : undefined;
    const calc = (c.controlSource ?? '').trim().startsWith('=');
    const readOnly = c.locked || c.enabled === false || calc || (f ? !editable || (isNew && !canAdd) || f.type === 'autoNumber' : !!c.controlSource);
    const scope = isCur ? scopeFor(row) : { ...scopeFor(row), record: row ? row.values : recordValues(null, null) };
    const value = controlValue(c, scope);
    const onFocus = async () => {
      setFocusId(c.id);
      if (!isCur) await goto(rowKey);
      if (c.statusBarText) setState({ statusText: c.statusBarText });
    };
    const mineBuf = buf && buf.rowId === rowKey ? buf : null;
    const startBuf = (patch: Partial<EditBuffer>) =>
      setBuf((b) => {
        const cur = b && b.rowId === rowKey ? b : { rowId: rowKey, texts: {}, values: {} };
        return { ...cur, texts: { ...cur.texts, ...(patch.texts ?? {}) }, values: { ...cur.values, ...(patch.values ?? {}) } };
      });

    if (c.type === 'checkBox') {
      const checked = value === true || value === -1;
      return (
        <label key={c.id} className="fc fc-check live" style={{ left: c.left, top: c.top, width: c.width, height: c.height }}>
          <input
            type="checkbox"
            checked={checked}
            disabled={readOnly && !(!c.controlSource && !c.locked)}
            onFocus={onFocus}
            onChange={(e) => {
              if (f) startBuf({ values: { [f.name]: e.target.checked } });
              else if (!c.controlSource) setUnbound((u) => ({ ...u, [c.id]: e.target.checked }));
            }}
          />
        </label>
      );
    }
    if (c.type === 'comboBox') {
      const opts = comboOptions(c, db);
      const cur = value === null ? '' : String(value instanceof Date ? value.toISOString() : value);
      return (
        <select
          key={c.id}
          className="fc fc-combo live"
          style={controlStyle(c)}
          value={opts.findIndex((o) => String(o.value) === cur) >= 0 ? String(opts.findIndex((o) => String(o.value) === cur)) : cur === '' ? '' : 'x'}
          disabled={readOnly && !!c.controlSource}
          onFocus={onFocus}
          onChange={(e) => {
            const o = e.target.value === '' ? null : opts[Number(e.target.value)];
            const v = o ? o.value : null;
            if (f) {
              const r = v === null ? ({ ok: true, value: null } as const) : parseInput(f, String(v));
              startBuf({ values: { [f.name]: r.ok ? r.value : (v as CellValue) } });
            } else if (!c.controlSource) setUnbound((u) => ({ ...u, [c.id]: v as Value }));
          }}
        >
          <option value="" />
          {cur !== '' && opts.findIndex((o) => String(o.value) === cur) < 0 && <option value="x">{cur}</option>}
          {opts.map((o, i) => (
            <option key={i} value={String(i)}>
              {o.text}
            </option>
          ))}
        </select>
      );
    }
    // текстове поле
    const focused = isCur && focusId === c.id;
    const typed = mineBuf?.texts[c.id];
    let text: string;
    if (typed !== undefined) text = typed;
    else if (isNew && f?.type === 'autoNumber') text = '(Створити)';
    else if (focused && f && !calc) text = editText(f, (recordValues(row, mineBuf)[f.name] ?? null) as CellValue);
    else text = displayValue(value, c, f);
    const multi = f?.type === 'longText' || c.height > 1.2 * 37.8;
    const style: CSSProperties = controlStyle(c, { textAlign: textAlign(c, f, value) });
    const common = {
      className: `fc fc-textBox live${readOnly ? ' ro' : ''}`,
      style,
      value: text,
      readOnly,
      title: c.statusBarText || undefined,
      onFocus,
      onBlur: () => setState({ statusText: 'Готово' }),
      onChange: (e: { target: { value: string } }) => {
        if (f) startBuf({ texts: { [c.id]: e.target.value } });
        else if (!c.controlSource) setUnbound((u) => ({ ...u, [c.id]: e.target.value === '' ? null : e.target.value }));
      },
    };
    return multi ? <textarea key={c.id} {...common} /> : <input key={c.id} {...common} />;
  };

  const sectionBg = (s: SectionDef, i: number) => (s.altBackColor && i % 2 === 1 ? s.altBackColor : s.backColor);

  const renderSection = (key: string, row: SourceRow | null, isCur: boolean, index = 0) => {
    const s = form.sections[key];
    if (!s || s.visible === false || s.height <= 0) return null;
    return (
      <div className="fv-section" style={{ height: s.height, width: form.width, background: sectionBg(s, index) }}>
        {s.controls.map((c) => renderControl(c, row, isCur))}
      </div>
    );
  };

  const selectorMark = (isCur: boolean, row: SourceRow | null) => {
    if (!isCur) return row ? '' : '✱';
    if (buf && buf.rowId === (row?.id ?? NEW)) return '✎';
    return row ? '▶' : '✱';
  };

  const sections = formSectionOrder(form);
  const header = sections.includes('formHeader') ? renderSection('formHeader', current, true) : null;
  const footer = sections.includes('formFooter') ? renderSection('formFooter', current, true) : null;
  const bgOf = (k: string) => form.sections[k]?.backColor ?? '#fff';
  const detailBg = bgOf('detail');

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'PageDown' && view === 'single') {
      e.preventDefault();
      gotoIndex(pos + 1);
    } else if (e.key === 'PageUp' && view === 'single') {
      e.preventDefault();
      if (pos > 0) gotoIndex(pos - 1);
    } else if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape' && buf) {
      e.preventDefault();
      undo();
    }
  };

  const listRows: (SourceRow | null)[] = view === 'continuous' ? [...rows, ...(canAdd ? [null] : [])] : [current];
  const total = rows.length;
  const filtered = !!filter && filterOn;

  return (
    <div className="form-view" ref={rootRef} onKeyDown={onKeyDown}>
      {header && (
        <div className="fv-fixed" style={{ background: bgOf('formHeader') }}>
          {form.recordSelectors && <div className="fv-selector blank" />}
          {header}
        </div>
      )}
      <div className="fv-body" style={{ background: detailBg }}>
        {listRows.map((row, i) => {
          const isCur = view === 'single' || (row ? row.id === curId : isNew);
          return (
            <div key={row?.id ?? NEW} className={`fv-record${isCur && view === 'continuous' ? ' cur' : ''}${form.dividingLines ? ' lines' : ''}`}>
              {form.recordSelectors && (
                <div className={`fv-selector${isCur ? ' cur' : ''}`} onClick={() => goto(row?.id ?? NEW)}>
                  {selectorMark(isCur, row)}
                </div>
              )}
              {renderSection('detail', row, isCur, i) ?? <div className="fv-section" style={{ height: 0, width: form.width }} />}
            </div>
          );
        })}
      </div>
      {footer && (
        <div className="fv-fixed" style={{ background: bgOf('formFooter') }}>
          {form.recordSelectors && <div className="fv-selector blank" />}
          {footer}
        </div>
      )}
      {form.navigationButtons && (
        <div className="ds-nav">
          <span>Запис:</span>
          <button title="Перший запис" onClick={() => gotoIndex(0)} disabled={total === 0 || pos === 0}>
            |◀
          </button>
          <button title="Попередній запис" onClick={() => gotoIndex(pos - 1)} disabled={pos === 0 || total === 0}>
            ◀
          </button>
          <input
            className="ds-nav-pos"
            key={`${pos}/${total}/${isNew}`}
            defaultValue={isNew ? '' : String(pos + 1)}
            aria-label="Поточний запис"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const n = parseInt(e.currentTarget.value, 10);
                if (n >= 1 && n <= total) gotoIndex(n - 1);
              }
            }}
          />
          <span>з {total}</span>
          <button title="Наступний запис" onClick={() => gotoIndex(pos + 1)} disabled={pos >= total - 1 && !canAdd}>
            ▶
          </button>
          <button title="Останній запис" onClick={() => gotoIndex(total - 1)} disabled={total === 0 || pos === total - 1}>
            ▶|
          </button>
          <button title="Новий (пустий) запис" onClick={() => goto(NEW)} disabled={!canAdd}>
            ▶✱
          </button>
          <span className="ds-sep" />
          <button className={`ds-filter-flag${filtered ? ' on' : ''}`} disabled={!filter} onClick={() => setFilterOn(!filterOn)}>
            {filtered ? 'Відфільтровано' : filter ? 'Нефільтровані' : 'Без фільтра'}
          </button>
          <input
            ref={searchRef}
            className="ds-search"
            placeholder="Пошук"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') findNext(search);
            }}
          />
          {!table && rs?.kind === 'query' && <span className="qr-note">Набір записів не можна оновити</span>}
        </div>
      )}
    </div>
  );
}

/** Форма в режимі таблиці, якщо джерело — запит (тільки перегляд). */
export function FormQueryGrid({ form }: { form: FormDef }) {
  const db = useAppState((s) => s.db);
  let rs: RecordSet;
  try {
    rs = loadRecordSet(db, form.recordSource);
  } catch (e) {
    return <div className="qr-empty fv-error">{(e as Error).message}</div>;
  }
  return (
    <div className="datasheet">
      <div className="ds-scroll">
        <table className="ds-table qr-table">
          <thead>
            <tr>
              <th className="corner" style={{ width: 24 }} />
              {rs.fields.map((f) => (
                <th key={f.name} style={{ minWidth: 90 }}>
                  <div className="th-inner">
                    <span className="th-label">{f.name}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rs.rows.map((r) => (
              <tr key={r.id}>
                <td className="row-selector" />
                {rs.fields.map((f: FieldDef) => (
                  <td key={f.name} className="cell">
                    {displayValue(cellToValue(f, r.values[f.name]), {}, f)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

