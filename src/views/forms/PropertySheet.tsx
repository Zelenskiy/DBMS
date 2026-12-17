import { useEffect, useState } from 'react';
import { cmText, CONTROL_LABELS, formSectionOrder, PAPER, parseCm, reportSectionOrder, sectionLabel } from '../../data/forms';
import { CONTROL_FORMATS } from '../../data/formExpr';
import type { ControlDef, FieldDef, FormDef, ReportDef, SectionDef } from '../../data/types';
import { useAppState } from '../../store';
import { mapControls, findControl, type Def } from './Designer';

type Tab = 'format' | 'data' | 'event' | 'other' | 'all';

interface Prop {
  key: string;
  label: string;
  tab: Exclude<Tab, 'all'>;
  kind: 'text' | 'cm' | 'bool' | 'select' | 'color' | 'int' | 'combo';
  options?: { value: string; label: string }[];
}

const yes = (label: string, key: string, tab: Prop['tab'] = 'format'): Prop => ({ key, label, tab, kind: 'bool' });

const ALIGN = [
  { value: 'general', label: 'Загальне' },
  { value: 'left', label: 'Ліворуч' },
  { value: 'center', label: 'По центру' },
  { value: 'right', label: 'Праворуч' },
];
const BACK = [
  { value: 'normal', label: 'Звичайний' },
  { value: 'transparent', label: 'Прозорий' },
];
const BORDER = [
  { value: 'transparent', label: 'Прозорий' },
  { value: 'solid', label: 'Суцільний' },
  { value: 'dashes', label: 'Штрихи' },
  { value: 'dots', label: 'Крапки' },
];
const FONTS = ['Calibri', 'Arial', 'Times New Roman', 'Segoe UI', 'Verdana', 'Courier New', 'Georgia', 'Tahoma'].map((f) => ({ value: f, label: f }));
const DECIMALS = [{ value: 'auto', label: 'Авто' }, ...Array.from({ length: 16 }, (_, i) => ({ value: String(i), label: String(i) }))];
export const BUTTON_ACTIONS = [
  { value: '', label: '' },
  { value: 'firstRecord', label: 'Перейти до першого запису' },
  { value: 'prevRecord', label: 'Перейти до попереднього запису' },
  { value: 'nextRecord', label: 'Перейти до наступного запису' },
  { value: 'lastRecord', label: 'Перейти до останнього запису' },
  { value: 'newRecord', label: 'Додати новий запис' },
  { value: 'saveRecord', label: 'Зберегти запис' },
  { value: 'deleteRecord', label: 'Видалити запис' },
  { value: 'undoRecord', label: 'Скасувати зміни запису' },
  { value: 'findRecord', label: 'Знайти запис' },
  { value: 'openForm', label: 'Відкрити форму' },
  { value: 'openReport', label: 'Відкрити звіт' },
  { value: 'previewReport', label: 'Попередній перегляд звіту' },
  { value: 'closeForm', label: 'Закрити форму' },
];

function controlProps(c: ControlDef, kind: 'form' | 'report', fields: FieldDef[], sources: string[], objects: string[]): Prop[] {
  const geom: Prop[] = [
    { key: 'width', label: 'Ширина', tab: 'format', kind: 'cm' },
    { key: 'height', label: 'Висота', tab: 'format', kind: 'cm' },
    { key: 'top', label: 'Зверху', tab: 'format', kind: 'cm' },
    { key: 'left', label: 'Зліва', tab: 'format', kind: 'cm' },
  ];
  const visible = yes('Видимий', 'visible');
  const back: Prop[] = [
    { key: 'backStyle', label: 'Стиль фону', tab: 'format', kind: 'select', options: BACK },
    { key: 'backColor', label: 'Колір фону', tab: 'format', kind: 'color' },
  ];
  const border: Prop[] = [
    { key: 'borderStyle', label: 'Стиль меж', tab: 'format', kind: 'select', options: BORDER },
    { key: 'borderWidth', label: 'Ширина меж', tab: 'format', kind: 'int' },
    { key: 'borderColor', label: 'Колір меж', tab: 'format', kind: 'color' },
  ];
  const font: Prop[] = [
    { key: 'fontName', label: 'Ім’я шрифту', tab: 'format', kind: 'select', options: FONTS },
    { key: 'fontSize', label: 'Розмір шрифту', tab: 'format', kind: 'int' },
    { key: 'textAlign', label: 'Вирівнювання тексту', tab: 'format', kind: 'select', options: ALIGN },
    yes('Напівжирний', 'bold'),
    yes('Курсив', 'italic'),
    yes('Підкреслення', 'underline'),
    { key: 'foreColor', label: 'Колір тексту', tab: 'format', kind: 'color' },
  ];
  const name: Prop = { key: 'name', label: 'Ім’я', tab: 'other', kind: 'text' };
  const status: Prop = { key: 'statusBarText', label: 'Текст рядка стану', tab: 'other', kind: 'text' };
  const source: Prop = {
    key: 'controlSource',
    label: 'Джерело елемента',
    tab: 'data',
    kind: 'combo',
    options: fields.map((f) => ({ value: f.name, label: f.name })),
  };
  const edit: Prop[] =
    kind === 'form'
      ? [
          { key: 'defaultValue', label: 'Значення за замовчуванням', tab: 'data', kind: 'text' },
          yes('Доступ', 'enabled', 'data'),
          yes('Блокування', 'locked', 'data'),
        ]
      : [];
  switch (c.type) {
    case 'label':
      return [{ key: 'caption', label: 'Підпис', tab: 'format', kind: 'text' }, visible, ...geom, ...back, ...border, ...font, name];
    case 'textBox':
      return [
        { key: 'format', label: 'Формат', tab: 'format', kind: 'combo', options: CONTROL_FORMATS },
        { key: 'decimalPlaces', label: 'Кількість десяткових знаків', tab: 'format', kind: 'select', options: DECIMALS },
        visible,
        ...geom,
        ...back,
        ...border,
        ...font,
        ...(kind === 'report' ? [yes('Приховувати повтори', 'hideDuplicates')] : []),
        source,
        ...edit,
        ...(kind === 'report'
          ? [
              {
                key: 'runningSum',
                label: 'Поточна сума',
                tab: 'data' as const,
                kind: 'select' as const,
                options: [
                  { value: 'no', label: 'Ні' },
                  { value: 'overGroup', label: 'Для групи' },
                  { value: 'overAll', label: 'Для всього' },
                ],
              },
            ]
          : []),
        name,
        status,
        yes('Позиція переходу', 'tabStop', 'other'),
      ];
    case 'comboBox':
      return [
        { key: 'format', label: 'Формат', tab: 'format', kind: 'combo', options: CONTROL_FORMATS },
        { key: 'columnCount', label: 'Кількість стовпців', tab: 'format', kind: 'int' },
        { key: 'columnWidths', label: 'Ширина стовпців', tab: 'format', kind: 'text' },
        visible,
        ...geom,
        ...back,
        ...border,
        ...font,
        source,
        {
          key: 'rowSourceType',
          label: 'Тип джерела рядків',
          tab: 'data',
          kind: 'select',
          options: [
            { value: 'tableQuery', label: 'Таблиця або запит' },
            { value: 'valueList', label: 'Список значень' },
          ],
        },
        { key: 'rowSource', label: 'Джерело рядків', tab: 'data', kind: 'combo', options: c.rowSourceType === 'valueList' ? [] : sources.map((s) => ({ value: s, label: s })) },
        { key: 'boundColumn', label: 'Приєднаний стовпець', tab: 'data', kind: 'int' },
        yes('Лише зі списку', 'limitToList', 'data'),
        ...edit,
        name,
        status,
      ];
    case 'checkBox':
      return [visible, ...geom, source, ...edit, name, status];
    case 'button':
      return [
        { key: 'caption', label: 'Підпис', tab: 'format', kind: 'text' },
        visible,
        ...geom,
        { key: 'backColor', label: 'Колір фону', tab: 'format', kind: 'color' },
        ...font,
        { key: 'onClick', label: 'Натиснення кнопки', tab: 'event', kind: 'select', options: BUTTON_ACTIONS },
        { key: 'onClickArg', label: 'Ім’я об’єкта для дії', tab: 'event', kind: 'combo', options: objects.map((o) => ({ value: o, label: o })) },
        yes('Доступ', 'enabled', 'data'),
        name,
        status,
      ];
    case 'line':
      return [visible, ...geom, ...border, name];
    case 'rectangle':
      return [visible, ...geom, ...back, ...border, name];
  }
}

const sectionProps = (kind: 'form' | 'report'): Prop[] => [
  yes('Видимий', 'visible'),
  { key: 'height', label: 'Висота', tab: 'format', kind: 'cm' },
  { key: 'backColor', label: 'Колір фону', tab: 'format', kind: 'color' },
  { key: 'altBackColor', label: 'Колір чергування фону', tab: 'format', kind: 'color' },
  ...(kind === 'report'
    ? [
        {
          key: 'forceNewPage',
          label: 'Примусовий розрив сторінки',
          tab: 'format' as const,
          kind: 'select' as const,
          options: [
            { value: 'none', label: 'Немає' },
            { value: 'before', label: 'Перед розділом' },
            { value: 'after', label: 'Після розділу' },
          ],
        },
        yes('Не розривати', 'keepTogether'),
      ]
    : []),
];

function defProps(kind: 'form' | 'report', sources: string[]): Prop[] {
  const src: Prop = { key: 'recordSource', label: 'Джерело записів', tab: 'data', kind: 'combo', options: sources.map((s) => ({ value: s, label: s })) };
  if (kind === 'form') {
    return [
      { key: 'caption', label: 'Підпис', tab: 'format', kind: 'text' },
      {
        key: 'defaultView',
        label: 'Режим за замовчуванням',
        tab: 'format',
        kind: 'select',
        options: [
          { value: 'single', label: 'Одна форма' },
          { value: 'continuous', label: 'Неперервні форми' },
          { value: 'datasheet', label: 'Режим таблиці' },
        ],
      },
      { key: 'width', label: 'Ширина', tab: 'format', kind: 'cm' },
      yes('Селектори записів', 'recordSelectors'),
      yes('Кнопки переходів', 'navigationButtons'),
      yes('Розділювальні лінії', 'dividingLines'),
      src,
      yes('Введення даних', 'dataEntry', 'data'),
      yes('Дозволити додавання', 'allowAdditions', 'data'),
      yes('Дозволити видалення', 'allowDeletions', 'data'),
      yes('Дозволити редагування', 'allowEdits', 'data'),
      { key: 'description', label: 'Опис', tab: 'other', kind: 'text' },
    ];
  }
  return [
    { key: 'caption', label: 'Підпис', tab: 'format', kind: 'text' },
    { key: 'width', label: 'Ширина', tab: 'format', kind: 'cm' },
    {
      key: 'orientation',
      label: 'Орієнтація',
      tab: 'format',
      kind: 'select',
      options: [
        { value: 'portrait', label: 'Книжкова' },
        { value: 'landscape', label: 'Альбомна' },
      ],
    },
    { key: 'paperSize', label: 'Розмір паперу', tab: 'format', kind: 'select', options: Object.entries(PAPER).map(([k, v]) => ({ value: k, label: v.label })) },
    { key: 'margin', label: 'Поля сторінки', tab: 'format', kind: 'cm' },
    src,
    { key: 'description', label: 'Опис', tab: 'other', kind: 'text' },
  ];
}

function PropInput({ p, value, onChange }: { p: Prop; value: unknown; onChange: (v: unknown) => void }) {
  const toText = (v: unknown) => (p.kind === 'cm' ? (typeof v === 'number' ? cmText(v) : '') : v === undefined || v === null ? '' : String(v));
  const [text, setText] = useState(toText(value));
  useEffect(() => setText(toText(value)), [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (t: string) => {
    if (p.kind === 'cm') {
      const n = parseCm(t);
      if (n === null || n < 0) return setText(toText(value));
      onChange(n);
    } else if (p.kind === 'int') {
      const n = parseInt(t, 10);
      if (Number.isNaN(n)) return setText(toText(value));
      onChange(n);
    } else onChange(t);
  };
  if (p.kind === 'bool') {
    return (
      <select value={value === true ? 'yes' : 'no'} onChange={(e) => onChange(e.target.value === 'yes')}>
        <option value="yes">Так</option>
        <option value="no">Ні</option>
      </select>
    );
  }
  if (p.kind === 'select') {
    const v = value === undefined || value === null ? (p.options?.[0]?.value ?? '') : String(value);
    return (
      <select value={v} onChange={(e) => onChange(p.key === 'decimalPlaces' ? (e.target.value === 'auto' ? 'auto' : Number(e.target.value)) : e.target.value)}>
        {p.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  const listId = p.kind === 'combo' ? `ps-list-${p.key}` : undefined;
  return (
    <span className="ps-input">
      <input
        value={text}
        list={listId}
        onChange={(e) => {
          setText(e.target.value);
          if (p.kind === 'combo' && p.options?.some((o) => o.value === e.target.value || o.label === e.target.value)) {
            const o = p.options.find((x) => x.value === e.target.value || x.label === e.target.value)!;
            onChange(o.value);
          }
        }}
        onBlur={(e) => commit(p.kind === 'combo' ? (p.options?.find((o) => o.label === e.target.value)?.value ?? e.target.value) : e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(p.kind === 'combo' ? (p.options?.find((o) => o.label === e.currentTarget.value)?.value ?? e.currentTarget.value) : e.currentTarget.value);
          if (e.key === 'Escape') setText(toText(value));
        }}
      />
      {listId && (
        <datalist id={listId}>
          {p.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </datalist>
      )}
      {p.kind === 'color' && (
        <input
          type="color"
          className="ps-color"
          value={/^#[0-9a-f]{6}$/i.test(text) ? text : '#ffffff'}
          onChange={(e) => {
            setText(e.target.value);
            onChange(e.target.value);
          }}
        />
      )}
    </span>
  );
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'format', label: 'Формат' },
  { id: 'data', label: 'Дані' },
  { id: 'event', label: 'Подія' },
  { id: 'other', label: 'Інше' },
  { id: 'all', label: 'Усі' },
];

/** Аркуш властивостей (F4): властивості форми/звіту, розділу чи вибраного елемента. */
export function PropertySheet({
  kind,
  def,
  fields,
  target,
  selCount,
  onSelect,
  onChange,
  onClose,
}: {
  kind: 'form' | 'report';
  def: Def;
  fields: FieldDef[];
  target: string;
  selCount: number;
  onSelect: (t: string) => void;
  onChange: (d: Def) => void;
  onClose: () => void;
}) {
  const db = useAppState((s) => s.db);
  const [tab, setTab] = useState<Tab>('all');
  const sources = [...db.tables.map((t) => t.name), ...db.queries.map((q) => q.name)];
  const objects = [...db.forms.map((f) => f.name), ...db.reports.map((r) => r.name)];
  const order = kind === 'form' ? formSectionOrder(def as FormDef) : reportSectionOrder(def as ReportDef);
  const groups = kind === 'report' ? (def as ReportDef).groups : [];

  let typeLabel = kind === 'form' ? 'Форма' : 'Звіт';
  let props: Prop[] = [];
  let obj: Record<string, unknown> = def as unknown as Record<string, unknown>;
  let apply: (key: string, v: unknown) => void = (key, v) => onChange({ ...def, [key]: v } as Def);
  const found = target !== 'def' && target !== 'multi' && !target.startsWith('section:') ? findControl(def, target) : null;
  if (target === 'multi') {
    typeLabel = 'Виділено кілька елементів';
    props = [];
  } else if (found) {
    const c = found.c;
    typeLabel = CONTROL_LABELS[c.type];
    props = controlProps(c, kind, fields, sources, objects);
    obj = c as unknown as Record<string, unknown>;
    apply = (key, v) => onChange(mapControls(def, (x) => (x.id === c.id ? { ...x, [key]: v } : x)));
  } else if (target.startsWith('section:') && def.sections[target.slice(8)]) {
    const key = target.slice(8);
    typeLabel = 'Розділ';
    props = sectionProps(kind);
    const s = def.sections[key];
    obj = s as unknown as Record<string, unknown>;
    apply = (k, v) => onChange({ ...def, sections: { ...def.sections, [key]: { ...s, [k]: v } as SectionDef } } as Def);
  } else {
    props = defProps(kind, sources);
  }
  const shown = props.filter((p) => tab === 'all' || p.tab === tab);
  const controlsList = order.flatMap((k) => def.sections[k].controls);

  return (
    <div className="side-pane prop-sheet">
      <div className="side-pane-title">
        <span>Аркуш властивостей</span>
        <button onClick={onClose} title="Закрити">
          ×
        </button>
      </div>
      <div className="ps-type">Тип виділення: {typeLabel}</div>
      <select className="ps-object" value={selCount > 1 ? '' : target} onChange={(e) => onSelect(e.target.value)}>
        {selCount > 1 && <option value="">Кілька елементів</option>}
        <option value="def">{kind === 'form' ? 'Форма' : 'Звіт'}</option>
        {order.map((k) => (
          <option key={k} value={`section:${k}`}>
            {sectionLabel(k, groups)}
          </option>
        ))}
        {controlsList.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <div className="ps-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="ps-grid">
        {shown.map((p) => (
          <label key={p.key} className="ps-row">
            <span className="ps-label">{p.label}</span>
            <PropInput
              p={p}
              value={p.key === 'visible' || p.key === 'enabled' || p.key === 'tabStop' ? obj[p.key] !== false : obj[p.key]}
              onChange={(v) => {
                if (p.key === 'name' && typeof v === 'string' && !v.trim()) return;
                apply(p.key, v);
              }}
            />
          </label>
        ))}
        {!shown.length && <div className="ps-empty">{target === 'multi' ? 'Спільні властивості змінюйте на вкладці «Формат» стрічки.' : 'Немає властивостей на цій вкладці.'}</div>}
      </div>
    </div>
  );
}
