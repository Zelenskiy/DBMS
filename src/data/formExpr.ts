/**
 * Обчислення джерел елементів керування форм і звітів: поле («Ціна») або вираз («=[Ціна]*1,2»),
 * агрегатні функції Sum/Avg/Count/Min/Max/First/Last, [Page]/[Pages] та посилання на інші елементи.
 */
import { evaluate, toNumber, compare, type Value } from '../expr/evaluate';
import { ExprError } from '../expr/lexer';
import { parseExpression, type Node } from '../expr/parser';
import { formatValue } from './fieldTypes';
import { cellToValue } from './forms';
import type { CellValue, ControlDef, FieldDef } from './types';

export interface ExprScope {
  /** Поточний запис (значення за назвою поля). */
  record: Record<string, CellValue> | null;
  fields: FieldDef[];
  /** Записи, за якими обчислюються агрегатні функції (група, увесь звіт чи форма). */
  rows: Record<string, CellValue>[];
  page?: number;
  pages?: number;
  /** Усі елементи об'єкта — для посилань на елемент за іменем. */
  controls?: ControlDef[];
  /** Обчислені заздалегідь значення елементів (поточні суми), за id. */
  overrides?: Record<string, Value>;
  /** Незбережені значення, введені у вільні (не приєднані) поля форми, за id. */
  unbound?: Record<string, Value>;
}

export const ERR_NAME = '#Ім’я?';
export const ERR_VALUE = '#Помилка';

const cache = new Map<string, Node>();

function parse(src: string): Node {
  let n = cache.get(src);
  if (!n) {
    n = parseExpression(src.replace(/\bCount\s*\(\s*\*\s*\)/gi, 'Count(1)'));
    if (cache.size > 2000) cache.clear();
    cache.set(src, n);
  }
  return n;
}

const lower = (s: string) => s.trim().toLocaleLowerCase('uk');

class NameError extends Error {}

const AGG = new Set(['sum', 'avg', 'count', 'min', 'max', 'first', 'last']);

function evalNode(node: Node, scope: ExprScope, depth: number): Value {
  const fieldMap = new Map(scope.fields.map((f) => [lower(f.name), f]));
  return evaluate(node, {
    field: (name) => {
      const n = lower(name);
      const f = fieldMap.get(n);
      if (f) return scope.record ? cellToValue(f, scope.record[f.name]) : null;
      if (n === 'page' || n === 'сторінка') return scope.page ?? 1;
      if (n === 'pages' || n === 'сторінок') return scope.pages ?? 1;
      const c = scope.controls?.find((x) => lower(x.name) === n);
      if (c && depth < 20) return controlValue(c, scope, depth + 1);
      throw new NameError(name);
    },
    call: (name, args) => {
      if (!AGG.has(name)) return undefined;
      if (args.length !== 1) throw new ExprError(`Функція ${name} потребує 1 аргумент`);
      const vals: Value[] = [];
      for (const rec of scope.rows) {
        const v = evalNode(args[0], { ...scope, record: rec, rows: [rec] }, depth + 1);
        vals.push(v);
      }
      const nn = vals.filter((v) => v !== null && v !== '') as Exclude<Value, null>[];
      switch (name) {
        case 'count':
          return nn.length;
        case 'sum':
          return nn.length ? nn.reduce<number>((a, v) => a + toNumber(v), 0) : null;
        case 'avg':
          return nn.length ? nn.reduce<number>((a, v) => a + toNumber(v), 0) / nn.length : null;
        case 'min':
          return nn.length ? nn.reduce((a, v) => (compare(v, a) < 0 ? v : a)) : null;
        case 'max':
          return nn.length ? nn.reduce((a, v) => (compare(v, a) > 0 ? v : a)) : null;
        case 'first':
          return vals[0] ?? null;
        case 'last':
          return vals[vals.length - 1] ?? null;
      }
      return null;
    },
  });
}

/** Обчислює вираз (без початкового «=»). Помилки повертаються як текст #Ім’я? / #Помилка. */
export function evalExpression(src: string, scope: ExprScope, depth = 0): Value {
  try {
    return evalNode(parse(src), scope, depth);
  } catch (e) {
    if (e instanceof NameError) return ERR_NAME;
    if (e instanceof ExprError && /Невідома функція/.test(e.message)) return ERR_NAME;
    if (e instanceof ExprError && /Ділення на нуль/.test(e.message)) return ERR_VALUE;
    return ERR_VALUE;
  }
}

/** Значення елемента керування. */
export function controlValue(c: ControlDef, scope: ExprScope, depth = 0): Value {
  if (scope.overrides && c.id in scope.overrides) return scope.overrides[c.id];
  const src = (c.controlSource ?? '').trim();
  if (!src) return scope.unbound?.[c.id] ?? null;
  if (src.startsWith('=')) return evalExpression(src.slice(1), scope, depth);
  const name = src.replace(/^\[(.*)\]$/, '$1');
  const f = scope.fields.find((x) => lower(x.name) === lower(name));
  if (!f) return ERR_NAME;
  return scope.record ? cellToValue(f, scope.record[f.name]) : null;
}

/** Поле джерела, до якого приєднано елемент (або undefined для обчислюваного чи вільного). */
export function boundField(c: ControlDef, fields: FieldDef[]): FieldDef | undefined {
  const src = (c.controlSource ?? '').trim();
  if (!src || src.startsWith('=')) return undefined;
  const name = src.replace(/^\[(.*)\]$/, '$1');
  return fields.find((x) => lower(x.name) === lower(name));
}

export const CONTROL_FORMATS = [
  { value: '', label: '' },
  { value: 'currency', label: 'Грошовий' },
  { value: 'fixed', label: 'Фіксований' },
  { value: 'standard', label: 'Стандартний' },
  { value: 'percent', label: 'Відсотковий' },
  { value: 'scientific', label: 'Експоненційний' },
  { value: 'generalDate', label: 'Повний формат дати' },
  { value: 'longDate', label: 'Довгий формат дати' },
  { value: 'mediumDate', label: 'Середній формат дати' },
  { value: 'shortDate', label: 'Короткий формат дати' },
  { value: 'longTime', label: 'Довгий формат часу' },
  { value: 'shortTime', label: 'Короткий формат часу' },
  { value: 'yesNo', label: 'Так/Ні' },
  { value: 'trueFalse', label: 'Істина/Хибність' },
  { value: 'onOff', label: 'Увімк/Вимк' },
];

const tmpField = (type: FieldDef['type'], format: string, dp?: number | 'auto'): FieldDef => ({
  id: 'tmp',
  name: '',
  type,
  description: '',
  format: format === 'generalDate' || format === 'yesNo' ? '' : format,
  caption: '',
  defaultValue: '',
  validationRule: '',
  validationText: '',
  required: false,
  allowZeroLength: true,
  indexed: 'no',
  decimalPlaces: dp,
});

const DATE_FMT = new Set(['generalDate', 'longDate', 'mediumDate', 'shortDate', 'longTime', 'shortTime']);
const NUM_FMT = new Set(['currency', 'fixed', 'standard', 'percent', 'scientific']);

/** Текст для показу значення з урахуванням формату елемента або поля. */
export function displayValue(v: Value, c: Pick<ControlDef, 'format' | 'decimalPlaces'>, field?: FieldDef): string {
  if (v === null || v === undefined) return '';
  const fmt = c.format ?? '';
  if (field && (!fmt || (field.type === 'dateTime' ? DATE_FMT.has(fmt) : NUM_FMT.has(fmt) || fmt === 'trueFalse' || fmt === 'onOff' || fmt === 'yesNo'))) {
    const cell = v instanceof Date ? null : (v as CellValue);
    const f = { ...field, format: fmt ? (fmt === 'generalDate' || fmt === 'yesNo' ? '' : fmt) : field.format, decimalPlaces: c.decimalPlaces ?? field.decimalPlaces };
    if (v instanceof Date) return formatValue({ ...f, type: 'dateTime' }, toStored(v));
    return formatValue(f, cell);
  }
  if (v instanceof Date) return formatValue(tmpField('dateTime', DATE_FMT.has(fmt) ? fmt : ''), toStored(v));
  if (typeof v === 'number') {
    if (DATE_FMT.has(fmt)) return String(v);
    const nf = tmpField('number', NUM_FMT.has(fmt) ? fmt : '', c.decimalPlaces);
    if (!NUM_FMT.has(fmt) && c.decimalPlaces === undefined) return String(Math.round(v * 1e10) / 1e10).replace('.', ',');
    return formatValue(nf, v);
  }
  if (typeof v === 'boolean') {
    if (fmt === 'trueFalse') return v ? 'Істина' : 'Хибність';
    if (fmt === 'onOff') return v ? 'Увімк' : 'Вимк';
    return v ? 'Так' : 'Ні';
  }
  return String(v);
}

function toStored(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
