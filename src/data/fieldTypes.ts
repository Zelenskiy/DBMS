import type { CellValue, DataType, FieldDef, NumberSize } from './types';

export const DATA_TYPES: { type: DataType; label: string }[] = [
  { type: 'autoNumber', label: 'Автонумерація' },
  { type: 'shortText', label: 'Короткий текст' },
  { type: 'longText', label: 'Довгий текст' },
  { type: 'number', label: 'Число' },
  { type: 'currency', label: 'Грошова одиниця' },
  { type: 'dateTime', label: 'Дата й час' },
  { type: 'yesNo', label: 'Так/Ні' },
];

export const dataTypeLabel = (t: DataType) => DATA_TYPES.find((d) => d.type === t)?.label ?? t;

export const NUMBER_SIZES: { size: NumberSize; label: string; min: number; max: number; integer: boolean }[] = [
  { size: 'byte', label: 'Байт', min: 0, max: 255, integer: true },
  { size: 'integer', label: 'Ціле число', min: -32768, max: 32767, integer: true },
  { size: 'longInteger', label: 'Довге ціле число', min: -2147483648, max: 2147483647, integer: true },
  { size: 'single', label: 'Одинарне значення', min: -3.4e38, max: 3.4e38, integer: false },
  { size: 'double', label: 'Подвійне значення', min: -Number.MAX_VALUE, max: Number.MAX_VALUE, integer: false },
  { size: 'decimal', label: 'Десяткове число', min: -1e28, max: 1e28, integer: false },
];

export const NUMBER_FORMATS = [
  { value: '', label: 'Загальний числовий' },
  { value: 'currency', label: 'Грошовий' },
  { value: 'fixed', label: 'Фіксований' },
  { value: 'standard', label: 'Стандартний' },
  { value: 'percent', label: 'Відсотковий' },
  { value: 'scientific', label: 'Експоненційний' },
];

export const DATE_FORMATS = [
  { value: '', label: 'Повний формат дати' },
  { value: 'longDate', label: 'Довгий формат дати' },
  { value: 'mediumDate', label: 'Середній формат дати' },
  { value: 'shortDate', label: 'Короткий формат дати' },
  { value: 'longTime', label: 'Довгий формат часу' },
  { value: 'shortTime', label: 'Короткий формат часу' },
];

export const YESNO_FORMATS = [
  { value: '', label: 'Так/Ні' },
  { value: 'trueFalse', label: 'Істина/Хибність' },
  { value: 'onOff', label: 'Увімк/Вимк' },
];

export function formatOptions(type: DataType) {
  switch (type) {
    case 'number':
    case 'currency':
    case 'autoNumber':
      return NUMBER_FORMATS;
    case 'dateTime':
      return DATE_FORMATS;
    case 'yesNo':
      return YESNO_FORMATS;
    default:
      return null;
  }
}

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${idCounter.toString(36)}`;
}

export function newField(name: string, type: DataType = 'shortText'): FieldDef {
  const f: FieldDef = {
    id: newId('f'),
    name,
    type: 'shortText',
    description: '',
    format: '',
    caption: '',
    defaultValue: '',
    validationRule: '',
    validationText: '',
    required: false,
    allowZeroLength: true,
    indexed: 'no',
  };
  return applyTypeDefaults(f, type);
}

/** Встановлює властивості, типові для вибраного типу даних (як робить Access при зміні типу). */
export function applyTypeDefaults(f: FieldDef, type: DataType): FieldDef {
  const next: FieldDef = { ...f, type };
  delete next.textSize;
  delete next.numberSize;
  delete next.decimalPlaces;
  if (type === 'shortText') next.textSize = f.textSize ?? 255;
  if (type === 'number') {
    next.numberSize = f.numberSize ?? 'longInteger';
    next.decimalPlaces = f.decimalPlaces ?? 'auto';
    if (f.type !== 'number' && f.type !== 'currency') next.defaultValue = '0';
  }
  if (type === 'currency') {
    next.decimalPlaces = f.decimalPlaces ?? 'auto';
    next.format = 'currency';
    if (f.type !== 'number' && f.type !== 'currency') next.defaultValue = '0';
  }
  if (type === 'yesNo') {
    next.defaultValue = 'No';
    next.format = '';
  }
  if (type === 'autoNumber') {
    next.defaultValue = '';
    next.format = '';
  }
  if (type === 'dateTime' || type === 'shortText' || type === 'longText') {
    if (f.type !== type) next.format = '';
    if (f.type === 'number' || f.type === 'currency' || f.type === 'yesNo') next.defaultValue = '';
  }
  if (f.type !== type && !formatOptions(type)?.some((o) => o.value === next.format)) next.format = '';
  return next;
}

/* ---------------------- Дати ---------------------- */

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Дата зберігається як локальний ISO-рядок без часової зони: 2024-01-31T00:00:00. */
export function dateToStored(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function storedToDate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
}

/** Розбирає дату, введену користувачем: 31.01.2024, 31.01.2024 10:30, 2024-01-31, 10:30. */
export function parseUserDate(text: string): Date | null {
  const s = text.trim();
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) {
    let y = +m[3];
    if (m[3].length === 2) y += y < 30 ? 2000 : 1900;
    return checkedDate(y, +m[2], +m[1], m[4], m[5], m[6]);
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) return checkedDate(+m[1], +m[2], +m[3], m[4], m[5], m[6]);
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) return checkedDate(1899, 12, 30, m[1], m[2], m[3]);
  return null;
}

function checkedDate(y: number, mo: number, d: number, h?: string, mi?: string, se?: string): Date | null {
  const hh = Number(h ?? 0);
  const mm = Number(mi ?? 0);
  const ss = Number(se ?? 0);
  if (hh > 23 || mm > 59 || ss > 59) return null;
  const date = new Date(y, mo - 1, d, hh, mm, ss);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}

const isTimeOnly = (d: Date) => d.getFullYear() === 1899 && d.getMonth() === 11 && d.getDate() === 30;
const hasTime = (d: Date) => d.getHours() !== 0 || d.getMinutes() !== 0 || d.getSeconds() !== 0;

/* ---------------------- Перетворення вводу ---------------------- */

export type ParseResult = { ok: true; value: CellValue } | { ok: false; error: string };

/** Перетворює текст, введений у клітинку, на значення відповідного типу. */
export function parseInput(field: FieldDef, text: string): ParseResult {
  const raw = text;
  const s = text.trim();
  switch (field.type) {
    case 'shortText':
    case 'longText':
      if (raw === '') return { ok: true, value: null };
      return { ok: true, value: raw };
    case 'autoNumber':
    case 'number':
    case 'currency': {
      if (s === '') return { ok: true, value: null };
      const cleaned = s.replace(/[\s ₴$€%]/g, '').replace(',', '.');
      let n = Number(cleaned);
      if (cleaned === '' || Number.isNaN(n) || !Number.isFinite(n)) {
        return { ok: false, error: `Значення «${text}» не відповідає типу даних «${dataTypeLabel(field.type)}».` };
      }
      if (s.endsWith('%')) n /= 100;
      if (field.type === 'currency') n = Math.round(n * 10000) / 10000;
      if (field.type === 'number') {
        const size = NUMBER_SIZES.find((x) => x.size === (field.numberSize ?? 'longInteger'))!;
        if (size.integer) n = Math.round(n);
        if (n < size.min || n > size.max) {
          return { ok: false, error: `Значення ${n} виходить за межі розміру поля «${size.label}».` };
        }
      }
      return { ok: true, value: n };
    }
    case 'dateTime': {
      if (s === '') return { ok: true, value: null };
      const d = parseUserDate(s);
      if (!d) return { ok: false, error: `Значення «${text}» не є датою. Введіть дату у форматі ДД.ММ.РРРР.` };
      return { ok: true, value: dateToStored(d) };
    }
    case 'yesNo': {
      const v = s.toLowerCase();
      if (['так', 'yes', 'true', 'істина', 'on', 'увімк', '1', '-1'].includes(v)) return { ok: true, value: true };
      if (['ні', 'no', 'false', 'хибність', 'off', 'вимк', '0', ''].includes(v)) return { ok: true, value: false };
      return { ok: false, error: `Значення «${text}» не відповідає типу даних «Так/Ні».` };
    }
  }
}

/** Перетворює довільне значення (наприклад, при зміні типу поля) на значення нового типу. */
export function coerceValue(field: FieldDef, value: CellValue): { value: CellValue; lost: boolean } {
  if (value === null) return { value: field.type === 'yesNo' ? false : null, lost: false };
  if (field.type === 'yesNo' && typeof value === 'boolean') return { value, lost: false };
  let text: string;
  if (typeof value === 'boolean') text = value ? 'Так' : 'Ні';
  else if (typeof value === 'number') text = String(value);
  else if (/^\d{4}-\d{2}-\d{2}T/.test(value) && field.type !== 'dateTime') {
    const d = storedToDate(value)!;
    text = field.type === 'shortText' || field.type === 'longText' ? formatDate(d, '') : String(value);
  } else text = value;
  if (field.type === 'dateTime' && /^\d{4}-\d{2}-\d{2}T/.test(text)) return { value: text, lost: false };
  const r = parseInput(field, text);
  if (!r.ok) return { value: null, lost: true };
  let v = r.value;
  if (field.type === 'shortText' && typeof v === 'string' && v.length > (field.textSize ?? 255)) {
    v = v.slice(0, field.textSize ?? 255);
    return { value: v, lost: true };
  }
  return { value: v, lost: false };
}

/* ---------------------- Відображення ---------------------- */

const LOCALE = 'uk-UA';

function formatDate(d: Date, format: string): string {
  switch (format) {
    case 'longDate':
      return d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    case 'mediumDate':
      return d.toLocaleDateString(LOCALE, { day: '2-digit', month: 'short', year: '2-digit' });
    case 'shortDate':
      return d.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' });
    case 'longTime':
      return d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    case 'shortTime':
      return d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
    default: {
      if (isTimeOnly(d)) return d.toLocaleTimeString(LOCALE);
      const date = d.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' });
      return hasTime(d) ? `${date} ${d.toLocaleTimeString(LOCALE)}` : date;
    }
  }
}

function formatNumber(field: FieldDef, n: number): string {
  const dp = field.decimalPlaces === undefined || field.decimalPlaces === 'auto' ? undefined : field.decimalPlaces;
  const fmt = field.type === 'currency' && field.format === '' ? 'currency' : field.format;
  switch (fmt) {
    case 'currency':
      return n.toLocaleString(LOCALE, {
        style: 'currency',
        currency: 'UAH',
        minimumFractionDigits: dp ?? 2,
        maximumFractionDigits: dp ?? 2,
      });
    case 'fixed':
      return n.toLocaleString(LOCALE, { useGrouping: false, minimumFractionDigits: dp ?? 2, maximumFractionDigits: dp ?? 2 });
    case 'standard':
      return n.toLocaleString(LOCALE, { minimumFractionDigits: dp ?? 2, maximumFractionDigits: dp ?? 2 });
    case 'percent':
      return (n * 100).toLocaleString(LOCALE, { minimumFractionDigits: dp ?? 2, maximumFractionDigits: dp ?? 2 }) + '%';
    case 'scientific':
      return n.toExponential(dp ?? 2).replace('.', ',');
    default:
      if (dp !== undefined) return n.toLocaleString(LOCALE, { useGrouping: false, minimumFractionDigits: dp, maximumFractionDigits: dp });
      return String(n).replace('.', ',');
  }
}

/** Текст для показу значення в режимі таблиці. */
export function formatValue(field: FieldDef, value: CellValue): string {
  if (value === null || value === undefined) return '';
  switch (field.type) {
    case 'number':
    case 'currency':
    case 'autoNumber':
      return typeof value === 'number' ? formatNumber(field, value) : String(value);
    case 'dateTime': {
      const d = typeof value === 'string' ? storedToDate(value) : null;
      return d ? formatDate(d, field.format) : String(value);
    }
    case 'yesNo': {
      const b = value === true;
      if (field.format === 'trueFalse') return b ? 'Істина' : 'Хибність';
      if (field.format === 'onOff') return b ? 'Увімк' : 'Вимк';
      return b ? 'Так' : 'Ні';
    }
    default:
      return String(value);
  }
}

/** Текст для редагування значення у клітинці (без грошового знака, з повною датою). */
export function editText(field: FieldDef, value: CellValue): string {
  if (value === null || value === undefined) return '';
  if (field.type === 'dateTime' && typeof value === 'string') {
    const d = storedToDate(value);
    return d ? formatDate(d, '') : value;
  }
  if (typeof value === 'number') return String(value).replace('.', ',');
  if (typeof value === 'boolean') return value ? 'Так' : 'Ні';
  return value;
}

export const isNumericType = (t: DataType) => t === 'number' || t === 'currency' || t === 'autoNumber';
