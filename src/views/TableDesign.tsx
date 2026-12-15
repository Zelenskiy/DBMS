import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { saveDesign } from '../actions';
import type { TableDesign as Design } from '../data/db';
import { applyTypeDefaults, DATA_TYPES, formatOptions, newField, NUMBER_SIZES } from '../data/fieldTypes';
import type { DataType, FieldDef, IndexedMode, NumberSize } from '../data/types';
import { confirm, getState, setCommands, updateTab, type DocTab } from '../store';
import { Icon } from '../ui/icons';
import { ExpressionBuilder } from '../ui/ExpressionBuilder';

const MIN_ROWS = 20;

const HELP: Record<string, string> = {
  name: 'Ім’я поля може містити до 64 символів, включно з пробілами. Натисніть F1, щоб отримати довідку щодо імен полів.',
  type: 'Тип даних визначає, які значення можна зберігати в цьому полі.',
  description: 'Опис поля необов’язковий. Він допомагає описати поле й відображається в рядку стану під час вибору цього поля у формі.',
  textSize: 'Максимальна кількість символів, які можна ввести в поле. Найбільше значення — 255.',
  numberSize: 'Тип і діапазон числових значень, які можна вводити в поле.',
  format: 'Відображення поля. Виберіть попередньо визначений формат.',
  decimalPlaces: 'Кількість цифр після десяткової коми.',
  caption: 'Підпис поля, що використовується в режимі таблиці та у формах замість імені поля.',
  defaultValue: 'Значення, яке автоматично вводиться в поле для нових записів. Наприклад: 0, "Київ", Date().',
  validationRule: 'Вираз, що обмежує значення, які можна вводити в поле. Наприклад: >0, Between 1 And 100, Like "A*", Is Not Null.',
  validationText: 'Повідомлення про помилку, яке з’являється в разі введення значення, забороненого правилом перевірки.',
  required: 'Чи обов’язково вводити дані в це поле?',
  allowZeroLength: 'Чи дозволено рядки нульової довжини в цьому полі?',
  indexed: 'Індекс пришвидшує пошук і сортування за полем, але може сповільнювати оновлення. «Так (без повторень)» забороняє повторювані значення в полі.',
};

const INDEXED: { value: IndexedMode; label: string }[] = [
  { value: 'no', label: 'Ні' },
  { value: 'duplicates', label: 'Так (повторення дозволено)' },
  { value: 'unique', label: 'Так (без повторень)' },
];

export function TableDesignView({ tab, active }: { tab: DocTab; active: boolean }) {
  const draft = tab.draft!;
  const [sel, setSel] = useState<number[]>([0]);
  const [focusProp, setFocusProp] = useState<string>('name');
  const gridRef = useRef<HTMLDivElement>(null);
  const tableHasData = useMemo(() => {
    const t = tab.objectId ? getState().db.tables.find((x) => x.id === tab.objectId) : undefined;
    return (t?.rows.length ?? 0) > 0;
  }, [tab.objectId]);

  const setDraft = (d: Design) => updateTab(tab.key, { draft: d, dirty: true });
  const fields = draft.fields;
  const current = sel.length === 1 ? sel[0] : -1;
  const field: FieldDef | undefined = fields[current];

  const updateField = (idx: number, patch: Partial<FieldDef>) => {
    const list = fields.slice();
    if (idx >= list.length) {
      // введення в порожній рядок створює нове поле
      while (list.length < idx) list.push(newField(''));
      list.push({ ...newField(''), ...patch });
    } else {
      list[idx] = { ...list[idx], ...patch };
    }
    setDraft({ ...draft, fields: list });
  };

  const changeType = (idx: number, type: DataType) => {
    const f = fields[idx] ?? newField('');
    const nf = applyTypeDefaults(f, type);
    if (idx >= fields.length) updateField(idx, nf);
    else {
      const list = fields.slice();
      list[idx] = nf;
      setDraft({ ...draft, fields: list });
    }
  };

  const togglePrimaryKey = () => {
    const ids = sel.map((i) => fields[i]?.id).filter(Boolean) as string[];
    if (!ids.length) return;
    const same = ids.length === draft.primaryKey.length && ids.every((id) => draft.primaryKey.includes(id));
    if (same) {
      setDraft({ ...draft, primaryKey: [] });
      return;
    }
    const list = fields.map((f) => (ids.includes(f.id) && ids.length === 1 ? { ...f, indexed: 'unique' as IndexedMode, required: f.type !== 'autoNumber' ? true : f.required } : f));
    setDraft({ ...draft, fields: list, primaryKey: ids });
  };

  const insertRows = () => {
    const at = Math.min(...sel, fields.length);
    const list = fields.slice();
    list.splice(at, 0, newField(''));
    setDraft({ ...draft, fields: list });
    setSel([at]);
  };

  const deleteRows = async () => {
    const idx = sel.filter((i) => i < fields.length);
    if (!idx.length) return;
    const named = idx.filter((i) => fields[i].name.trim());
    if (named.length && tableHasData) {
      const ok = await confirm(
        `Ви збираєтеся остаточно видалити ${named.length === 1 ? `поле «${fields[named[0]].name}»` : `${named.length} поля`} та всі дані в ${named.length === 1 ? 'ньому' : 'них'}.\n\nВидалити?`,
      );
      if (!ok) return;
    }
    const ids = new Set(idx.map((i) => fields[i].id));
    setDraft({
      ...draft,
      fields: fields.filter((f) => !ids.has(f.id)),
      primaryKey: draft.primaryKey.filter((id) => !ids.has(id)),
    });
    setSel([Math.min(idx[0], Math.max(0, fields.length - ids.size - 1))]);
  };

  useEffect(() => {
    if (!active) return;
    setCommands({
      save: { run: () => saveDesign(tab.key) },
      primaryKey: { run: togglePrimaryKey, enabled: sel.some((i) => i < fields.length && fields[i].name.trim() !== ''), active: sel.length > 0 && sel.every((i) => fields[i] && draft.primaryKey.includes(fields[i].id)) },
      insertRows: { run: insertRows },
      deleteRows: { run: deleteRows, enabled: sel.some((i) => i < fields.length) },
    });
  });
  useEffect(() => () => setCommands({}), []);

  const rowCount = Math.max(MIN_ROWS, fields.length + 5);

  const focusCell = (row: number, col: number) => {
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`);
    el?.focus();
  };

  const onCellKey = (e: React.KeyboardEvent, row: number, col: number) => {
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && !(e.target instanceof HTMLSelectElement))) {
      if (e.key === 'ArrowDown' && e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      if (row + 1 < rowCount) {
        setSel([row + 1]);
        focusCell(row + 1, col);
      }
    } else if (e.key === 'ArrowUp' && !(e.target instanceof HTMLSelectElement)) {
      e.preventDefault();
      if (row > 0) {
        setSel([row - 1]);
        focusCell(row - 1, col);
      }
    }
  };

  const selectRow = (i: number, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) setSel(sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i].sort((a, b) => a - b));
    else if (e.shiftKey && sel.length) {
      const from = Math.min(sel[0], i);
      const to = Math.max(sel[0], i);
      setSel(Array.from({ length: to - from + 1 }, (_, k) => from + k));
    } else setSel([i]);
  };

  return (
    <div className="design-view">
      <div className="design-grid" ref={gridRef}>
        <table>
          <colgroup>
            <col style={{ width: 22 }} />
            <col style={{ width: '28%' }} />
            <col style={{ width: '20%' }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th />
              <th>Ім’я поля</th>
              <th>Тип даних</th>
              <th>Опис (необов’язково)</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rowCount }, (_, i) => {
              const f = fields[i];
              const isKey = f && draft.primaryKey.includes(f.id);
              const selected = sel.includes(i);
              return (
                <tr key={f?.id ?? `blank${i}`} className={selected ? 'selected' : ''}>
                  <td className="row-selector" onMouseDown={(e) => selectRow(i, e)}>
                    {isKey ? <Icon name="key" size={14} /> : current === i ? '▶' : ''}
                  </td>
                  <td>
                    <input
                      data-cell={`${i}:0`}
                      value={f?.name ?? ''}
                      onFocus={() => {
                        if (!sel.includes(i) || sel.length > 1) setSel([i]);
                        setFocusProp('name');
                      }}
                      onChange={(e) => updateField(i, { name: e.target.value })}
                      onKeyDown={(e) => onCellKey(e, i, 0)}
                      aria-label={`Ім’я поля ${i + 1}`}
                    />
                  </td>
                  <td>
                    {f ? (
                      <select
                        data-cell={`${i}:1`}
                        value={f.type}
                        onFocus={() => {
                          setSel([i]);
                          setFocusProp('type');
                        }}
                        onChange={(e) => changeType(i, e.target.value as DataType)}
                        onKeyDown={(e) => onCellKey(e, i, 1)}
                        aria-label={`Тип даних ${i + 1}`}
                      >
                        {DATA_TYPES.map((d) => (
                          <option key={d.type} value={d.type}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input data-cell={`${i}:1`} readOnly tabIndex={-1} onFocus={() => setSel([i])} onKeyDown={(e) => onCellKey(e, i, 1)} />
                    )}
                  </td>
                  <td>
                    <input
                      data-cell={`${i}:2`}
                      value={f?.description ?? ''}
                      disabled={!f}
                      onFocus={() => {
                        setSel([i]);
                        setFocusProp('description');
                      }}
                      onChange={(e) => updateField(i, { description: e.target.value })}
                      onKeyDown={(e) => onCellKey(e, i, 2)}
                      aria-label={`Опис ${i + 1}`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="design-props">
        <div className="props-title">Властивості поля</div>
        <div className="props-body">
          <div className="props-panel">
            <div className="props-tabs">
              <span className="on">Загальні</span>
              <span className="off" title="Буде доступно разом зі зв’язками між таблицями">
                Підстановка
              </span>
            </div>
            {field ? (
              <FieldProperties
                key={field.id}
                field={field}
                isKey={draft.primaryKey.includes(field.id)}
                onChange={(p) => updateField(current, p)}
                onFocusProp={setFocusProp}
              />
            ) : (
              <div className="props-empty">{sel.length > 1 ? 'Вибрано кілька полів.' : 'Виберіть або введіть поле.'}</div>
            )}
            <div className="props-table">
              <div className="props-row">
                <label>Опис таблиці</label>
                <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </div>
            </div>
          </div>
          <div className="props-help">{HELP[focusProp] ?? ''}</div>
        </div>
      </div>
    </div>
  );
}

function FieldProperties({
  field,
  isKey,
  onChange,
  onFocusProp,
}: {
  field: FieldDef;
  isKey: boolean;
  onChange: (p: Partial<FieldDef>) => void;
  onFocusProp: (p: string) => void;
}) {
  const t = field.type;
  const rows: ReactNode[] = [];
  const [builder, setBuilder] = useState<{ key: keyof FieldDef; mode: 'criteria' | 'expression' } | null>(null);
  const row = (key: string, label: string, control: ReactNode) =>
    rows.push(
      <div className="props-row" key={key} onFocus={() => onFocusProp(key)}>
        <label htmlFor={`p-${key}`}>{label}</label>
        {control}
      </div>,
    );
  const text = (key: keyof FieldDef, label: string, builder?: 'criteria' | 'expression') =>
    row(
      key,
      label,
      <>
        <input id={`p-${key}`} value={String(field[key] ?? '')} onChange={(e) => onChange({ [key]: e.target.value })} />
        {builder && (
          <button className="prop-build" title="Побудовник виразів" aria-label={`Побудовник виразів: ${label}`} onClick={() => setBuilder({ key, mode: builder })}>
            …
          </button>
        )}
      </>,
    );
  const yesNo = (key: 'required' | 'allowZeroLength', label: string, disabled = false) =>
    row(
      key,
      label,
      <select id={`p-${key}`} value={field[key] ? 'yes' : 'no'} disabled={disabled} onChange={(e) => onChange({ [key]: e.target.value === 'yes' })}>
        <option value="yes">Так</option>
        <option value="no">Ні</option>
      </select>,
    );

  if (t === 'shortText') {
    row(
      'textSize',
      'Розмір поля',
      <input
        id="p-textSize"
        type="number"
        min={1}
        max={255}
        value={field.textSize ?? 255}
        onChange={(e) => onChange({ textSize: Math.max(1, Math.min(255, Number(e.target.value) || 1)) })}
      />,
    );
  }
  if (t === 'number') {
    row(
      'numberSize',
      'Розмір поля',
      <select id="p-numberSize" value={field.numberSize ?? 'longInteger'} onChange={(e) => onChange({ numberSize: e.target.value as NumberSize })}>
        {NUMBER_SIZES.map((s) => (
          <option key={s.size} value={s.size}>
            {s.label}
          </option>
        ))}
      </select>,
    );
  }
  if (t === 'autoNumber') {
    row('numberSize', 'Розмір поля', <input id="p-numberSize" value="Довге ціле число" readOnly />);
    row('newValues', 'Нові значення', <input id="p-newValues" value="Збільшення" readOnly />);
  }
  const fmts = formatOptions(t);
  if (fmts) {
    row(
      'format',
      'Формат',
      <select id="p-format" value={field.format} onChange={(e) => onChange({ format: e.target.value })}>
        {fmts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>,
    );
  } else text('format', 'Формат');
  if (t === 'number' || t === 'currency') {
    row(
      'decimalPlaces',
      'Кількість знаків після коми',
      <select
        id="p-decimalPlaces"
        value={String(field.decimalPlaces ?? 'auto')}
        onChange={(e) => onChange({ decimalPlaces: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })}
      >
        <option value="auto">Автоматично</option>
        {Array.from({ length: 16 }, (_, i) => (
          <option key={i} value={i}>
            {i}
          </option>
        ))}
      </select>,
    );
  }
  text('caption', 'Підпис');
  if (t !== 'autoNumber') {
    text('defaultValue', 'Значення за промовчанням', 'expression');
    text('validationRule', 'Правило перевірки', 'criteria');
    text('validationText', 'Текст перевірки');
  }
  if (t !== 'autoNumber' && t !== 'yesNo') yesNo('required', 'Обов’язкове поле', isKey);
  if (t === 'shortText' || t === 'longText') yesNo('allowZeroLength', 'Дозволити нульову довжину');
  {
    row(
      'indexed',
      'Індексовано',
      <select id="p-indexed" value={field.indexed} disabled={isKey} onChange={(e) => onChange({ indexed: e.target.value as IndexedMode })}>
        {INDEXED.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>,
    );
  }
  return (
    <div className="props-table">
      {rows}
      {builder && (
        <ExpressionBuilder
          initial={String(field[builder.key] ?? '')}
          mode={builder.mode}
          onOk={(v) => {
            onChange({ [builder.key]: v });
            setBuilder(null);
          }}
          onCancel={() => setBuilder(null)}
        />
      )}
    </div>
  );
}
