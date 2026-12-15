/**
 * Операції над базою даних. Усі функції чисті: приймають `Database` і повертають
 * новий об'єкт, не змінюючи вхідний. Помилки перевірки повідомляються через DataError.
 */
import { evaluate, toBool, type Value } from '../expr/evaluate';
import { ExprError } from '../expr/lexer';
import { parseCriteria, parseExpression } from '../expr/parser';
import { coerceValue, dateToStored, newField, newId, parseInput, storedToDate } from './fieldTypes';
import { DataError, normKey, rowKey } from './errors';
import { applyDelete, applyPrimaryUpdate, checkForeignKeys, fieldsInRelationships, isUniqueKey } from './relationships';
import type { CellValue, Database, FieldDef, Row, TableDef } from './types';

export { DataError };

const now = () => new Date().toISOString();

export function createEmptyDatabase(name = 'База даних1'): Database {
  const t = now();
  return {
    format: 'web-access',
    version: 1,
    id: newId('db'),
    name,
    tables: [],
    relationships: [],
    queries: [],
    forms: [],
    reports: [],
    relationshipLayout: {},
    createdAt: t,
    modifiedAt: t,
  };
}

const touch = (db: Database): Database => ({ ...db, modifiedAt: now() });

export function getTable(db: Database, tableId: string): TableDef {
  const t = db.tables.find((x) => x.id === tableId);
  if (!t) throw new DataError('Таблицю не знайдено');
  return t;
}

function replaceTable(db: Database, table: TableDef): Database {
  return touch({ ...db, tables: db.tables.map((t) => (t.id === table.id ? table : t)) });
}

/* ----------------------------- Імена об'єктів ----------------------------- */

const INVALID_NAME_CHARS = /[.!`[\]]/;

export function validateObjectName(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Ім’я не може бути порожнім.';
  if (n.length > 64) return 'Ім’я не може бути довшим за 64 символи.';
  if (INVALID_NAME_CHARS.test(n)) return 'Ім’я не може містити крапку (.), знак оклику (!), гравіс (`) чи квадратні дужки ([ ]).';
  if (name !== name.trimStart()) return 'Ім’я не може починатися з пробілу.';
  return null;
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase('uk') === b.trim().toLocaleLowerCase('uk');

/** Таблиці й запити мають спільний простір імен, як в Access. */
export function isNameTaken(db: Database, name: string, exceptId?: string): boolean {
  return [...db.tables, ...db.queries].some((o) => o.id !== exceptId && sameName(o.name, name));
}

export function suggestName(db: Database, base: string): string {
  for (let i = 1; ; i++) {
    const n = `${base}${i}`;
    if (!isNameTaken(db, n)) return n;
  }
}

/* ----------------------------- Структура таблиці ----------------------------- */

export interface TableDesign {
  name: string;
  description: string;
  fields: FieldDef[];
  primaryKey: string[];
}

export function validateDesign(db: Database, design: TableDesign, tableId?: string): void {
  const nameErr = validateObjectName(design.name);
  if (nameErr) throw new DataError(nameErr);
  if (isNameTaken(db, design.name, tableId)) throw new DataError(`Об’єкт з ім’ям «${design.name}» уже існує.`);
  if (design.fields.length === 0) throw new DataError('Таблиця повинна містити принаймні одне поле.');
  const seen = new Set<string>();
  for (const f of design.fields) {
    const err = validateObjectName(f.name);
    if (err) throw new DataError(`Поле «${f.name}»: ${err}`, f.id);
    const key = f.name.trim().toLocaleLowerCase('uk');
    if (seen.has(key)) throw new DataError(`Ім’я поля «${f.name}» повторюється.`, f.id);
    seen.add(key);
    if (f.validationRule.trim()) {
      try {
        parseCriteria(f.validationRule);
      } catch (e) {
        throw new DataError(`Помилка синтаксису в правилі перевірки поля «${f.name}»: ${(e as Error).message}`, f.id);
      }
    }
    if (f.defaultValue.trim()) {
      try {
        parseExpression(stripEq(f.defaultValue));
      } catch (e) {
        throw new DataError(`Помилка в значенні за замовчуванням поля «${f.name}»: ${(e as Error).message}`, f.id);
      }
    }
    if (f.type === 'shortText' && (!f.textSize || f.textSize < 1 || f.textSize > 255)) {
      throw new DataError(`Розмір поля «${f.name}» має бути від 1 до 255.`, f.id);
    }
  }
  if (design.fields.filter((f) => f.type === 'autoNumber').length > 1) {
    throw new DataError('Таблиця може містити лише одне поле з типом «Автонумерація».');
  }
  for (const id of design.primaryKey) {
    const f = design.fields.find((x) => x.id === id);
    if (!f) throw new DataError('Поле первинного ключа не знайдено.');
    if (f.type === 'longText') throw new DataError(`Поле «${f.name}» типу «Довгий текст» не може бути ключем.`, f.id);
  }
}

/** Створює таблицю з полем «ID» (автонумерація, ключ), як Створення → Таблиця в Access. */
export function createTable(db: Database, design?: Partial<TableDesign>): { db: Database; table: TableDef } {
  let fields = design?.fields;
  let primaryKey = design?.primaryKey;
  if (!fields) {
    const id = newField('ID', 'autoNumber');
    fields = [id];
    primaryKey = [id.id];
  }
  const full: TableDesign = {
    name: design?.name ?? suggestName(db, 'Таблиця'),
    description: design?.description ?? '',
    fields,
    primaryKey: primaryKey ?? [],
  };
  validateDesign(db, full);
  const t = now();
  const table: TableDef = {
    id: newId('t'),
    name: full.name.trim(),
    description: full.description,
    fields: full.fields.map((f) => ({ ...f, name: f.name.trim() })),
    primaryKey: full.primaryKey,
    counters: {},
    rows: [],
    createdAt: t,
    modifiedAt: t,
  };
  for (const f of table.fields) if (f.type === 'autoNumber') table.counters[f.id] = 1;
  return { db: touch({ ...db, tables: [...db.tables, table] }), table };
}

export interface DesignResult {
  db: Database;
  /** Попередження про втрату даних при перетворенні типів. */
  warnings: string[];
}

/** Застосовує зміни, внесені в конструкторі, перетворюючи наявні дані. */
export function applyTableDesign(db: Database, tableId: string, design: TableDesign): DesignResult {
  validateDesign(db, design, tableId);
  const old = getTable(db, tableId);
  const warnings: string[] = [];
  const related = fieldsInRelationships(db, tableId);
  for (const id of related) {
    const prev = old.fields.find((f) => f.id === id);
    const next = design.fields.find((f) => f.id === id);
    if (!prev) continue;
    if (!next) throw new DataError(`Неможливо видалити поле «${prev.name}». Воно є частиною одного або кількох зв’язків. Спочатку видаліть зв’язки у вікні «Зв’язки».`, id);
    const sizeChanged = next.type === 'number' && prev.type === 'number' && (next.numberSize ?? 'longInteger') !== (prev.numberSize ?? 'longInteger');
    if (next.type !== prev.type || sizeChanged) {
      throw new DataError(`Неможливо змінити тип даних або розмір поля «${prev.name}». Воно є частиною одного або кількох зв’язків.`, id);
    }
  }
  const oldById = new Map(old.fields.map((f) => [f.id, f]));
  const counters: Record<string, number> = {};
  const fields = design.fields.map((f) => ({ ...f, name: f.name.trim() }));

  let rows = old.rows.map((r) => ({ ...r }));
  for (const f of fields) {
    const prev = oldById.get(f.id);
    if (f.type === 'autoNumber') {
      if (prev?.type === 'autoNumber') {
        counters[f.id] = old.counters[f.id] ?? 1;
        continue;
      }
      if (prev && rows.some((r) => r[f.id] !== null && r[f.id] !== undefined)) {
        throw new DataError(`Неможливо змінити тип поля «${f.name}» на «Автонумерація», якщо таблиця вже містить дані.`, f.id);
      }
      // нове поле автонумерації нумерує наявні записи
      rows.forEach((r, i) => (r[f.id] = i + 1));
      counters[f.id] = rows.length + 1;
      continue;
    }
    if (!prev) {
      if (f.type === 'yesNo') rows.forEach((r) => (r[f.id] = false));
      continue;
    }
    if (prev.type !== f.type || (f.type === 'shortText' && (f.textSize ?? 255) < (prev.textSize ?? 255)) || f.type === 'number') {
      let lost = 0;
      rows = rows.map((r) => {
        const c = coerceValue(f, r[f.id] ?? null);
        if (c.lost) lost++;
        return { ...r, [f.id]: c.value };
      });
      if (lost) warnings.push(`Поле «${f.name}»: ${lost} значень не вдалося перетворити або їх було скорочено.`);
    }
  }
  // видаляємо дані вилучених полів
  const keep = new Set(fields.map((f) => f.id));
  rows = rows.map((r) => {
    const out: Row = { _id: r._id };
    for (const k of Object.keys(r)) if (k !== '_id' && keep.has(k)) out[k] = r[k];
    return out;
  });

  const table: TableDef = {
    ...old,
    name: design.name.trim(),
    description: design.description,
    fields,
    primaryKey: design.primaryKey,
    counters,
    rows,
    modifiedAt: now(),
  };
  checkKeysAndIndexes(table);
  for (const rel of db.relationships) {
    if (rel.enforceIntegrity && rel.primaryTableId === tableId && !isUniqueKey(table, rel.primaryFieldIds)) {
      throw new DataError('Неможливо змінити первинний ключ або індекс: на нього посилається зв’язок із забезпеченням цілісності даних. Спочатку видаліть зв’язок.');
    }
  }
  return { db: replaceTable(db, table), warnings };
}

function checkKeysAndIndexes(table: TableDef) {
  if (table.primaryKey.length) {
    const seen = new Set<string>();
    for (const r of table.rows) {
      if (table.primaryKey.some((id) => r[id] === null || r[id] === undefined)) {
        throw new DataError('Поле первинного ключа містить порожні значення. Ключ неможливо створити.');
      }
      const k = keyOf(table, r, table.primaryKey);
      if (seen.has(k)) throw new DataError('Поле первинного ключа містить значення, що повторюються. Ключ неможливо створити.');
      seen.add(k);
    }
  }
  for (const f of table.fields) {
    if (f.indexed !== 'unique') continue;
    const seen = new Set<string>();
    for (const r of table.rows) {
      const v = r[f.id];
      if (v === null || v === undefined) continue;
      const k = normKey(v);
      if (seen.has(k)) throw new DataError(`Поле «${f.name}» містить значення, що повторюються. Унікальний індекс неможливо створити.`, f.id);
      seen.add(k);
    }
  }
}

const keyOf = (_table: TableDef, r: Row, ids: string[]) => rowKey(r, ids);

export function renameTable(db: Database, tableId: string, name: string): Database {
  const err = validateObjectName(name);
  if (err) throw new DataError(err);
  if (isNameTaken(db, name, tableId)) throw new DataError(`Об’єкт з ім’ям «${name}» уже існує.`);
  const t = getTable(db, tableId);
  return replaceTable(db, { ...t, name: name.trim(), modifiedAt: now() });
}

export function deleteTable(db: Database, tableId: string): Database {
  getTable(db, tableId);
  return touch({
    ...db,
    tables: db.tables.filter((t) => t.id !== tableId),
    relationshipLayout: Object.fromEntries(Object.entries(db.relationshipLayout ?? {}).filter(([k]) => k !== tableId)),
    relationships: db.relationships.filter((r) => r.primaryTableId !== tableId && r.foreignTableId !== tableId),
  });
}

export function duplicateTable(db: Database, tableId: string, name: string, withData = true): { db: Database; table: TableDef } {
  const src = getTable(db, tableId);
  const res = createTable(db, { name, description: src.description, fields: src.fields, primaryKey: src.primaryKey });
  const copy: TableDef = {
    ...res.table,
    fields: src.fields.map((f) => ({ ...f })),
    counters: withData ? { ...src.counters } : Object.fromEntries(Object.keys(src.counters).map((k) => [k, 1])),
    rows: withData ? src.rows.map((r) => ({ ...r, _id: newId('r') })) : [],
  };
  return { db: replaceTable(res.db, copy), table: copy };
}

/* ----------------------------- Записи ----------------------------- */

const stripEq = (s: string) => s.trim().replace(/^=/, '');

function toExprValue(f: FieldDef, v: CellValue): Value {
  if (v === undefined) return null;
  if (f.type === 'dateTime' && typeof v === 'string') return storedToDate(v);
  return v;
}

function fromExprValue(f: FieldDef, v: Value): CellValue {
  if (v === null) return null;
  if (v instanceof Date) return f.type === 'dateTime' ? dateToStored(v) : coerceValue(f, dateToStored(v)).value;
  return coerceValue(f, v).value;
}

/** Обчислює значення за замовчуванням для нового запису. */
export function defaultValues(table: TableDef): Record<string, CellValue> {
  const out: Record<string, CellValue> = {};
  for (const f of table.fields) {
    if (f.type === 'autoNumber') continue;
    if (f.defaultValue.trim()) {
      try {
        out[f.id] = fromExprValue(f, evaluate(parseExpression(stripEq(f.defaultValue))));
        continue;
      } catch {
        /* некоректне значення за замовчуванням ігнорується */
      }
    }
    out[f.id] = f.type === 'yesNo' ? false : null;
  }
  return out;
}

/** Перевіряє одне значення поля: обов'язковість, порожні рядки, правило перевірки. */
export function validateFieldValue(field: FieldDef, value: CellValue): string | null {
  const empty = value === null || value === undefined;
  if (field.required && field.type !== 'autoNumber' && (empty || (value === '' && !field.allowZeroLength))) {
    return `Поле «${field.name}» не може містити значення Null, оскільки для властивості «Обов’язкове поле» встановлено значення «Так». Введіть значення в це поле.`;
  }
  if (value === '' && !field.allowZeroLength) {
    return `Поле «${field.name}» не може бути рядком нульової довжини.`;
  }
  if (field.type === 'shortText' && typeof value === 'string' && value.length > (field.textSize ?? 255)) {
    return `Довжина значення в полі «${field.name}» перевищує ${field.textSize ?? 255} символів.`;
  }
  if (field.validationRule.trim()) {
    let ok: boolean;
    try {
      const r = evaluate(parseCriteria(field.validationRule), { implicit: toExprValue(field, value) });
      ok = r === null || toBool(r); // Null не порушує правила, як в Access
    } catch (e) {
      if (e instanceof ExprError) ok = false;
      else throw e;
    }
    if (!ok) {
      return field.validationText.trim() || `Одне або кілька значень заборонено правилом перевірки «${field.validationRule}», встановленим для «${field.name}». Введіть значення, допустиме для цього поля.`;
    }
  }
  return null;
}

/** Повна перевірка запису перед збереженням. */
export function validateRow(table: TableDef, row: Row): void {
  for (const f of table.fields) {
    const err = validateFieldValue(f, row[f.id] ?? null);
    if (err) throw new DataError(err, f.id);
  }
  if (table.primaryKey.length) {
    if (table.primaryKey.some((id) => row[id] === null || row[id] === undefined)) {
      const f = table.fields.find((x) => x.id === table.primaryKey.find((id) => row[id] === null || row[id] === undefined));
      throw new DataError('Індекс або первинний ключ не може містити значення Null.', f?.id);
    }
    const k = keyOf(table, row, table.primaryKey);
    if (table.rows.some((r) => r._id !== row._id && keyOf(table, r, table.primaryKey) === k)) {
      throw new DataError(
        'Зміни, які ви внесли до таблиці, не вдалося виконати, оскільки вони створюють повторювані значення в індексі, первинному ключі або зв’язку. Змініть дані в полі або полях, що містять повторювані дані.',
        table.primaryKey[0],
      );
    }
  }
  for (const f of table.fields) {
    if (f.indexed !== 'unique') continue;
    const v = row[f.id];
    if (v === null || v === undefined) continue;
    const k = normKey(v);
    if (table.rows.some((r) => r._id !== row._id && r[f.id] !== null && r[f.id] !== undefined && normKey(r[f.id]) === k)) {
      throw new DataError(`Значення «${String(v)}» у полі «${f.name}» повторюється, але поле має унікальний індекс.`, f.id);
    }
  }
}

/** Додає запис. Значення — за ідентифікаторами полів; пропущені поля отримують значення за замовчуванням. */
export function insertRow(db: Database, tableId: string, values: Record<string, CellValue>): { db: Database; row: Row } {
  const table = getTable(db, tableId);
  const row: Row = { _id: newId('r'), ...defaultValues(table) };
  for (const f of table.fields) if (f.id in values && f.type !== 'autoNumber') row[f.id] = values[f.id];
  const counters = { ...table.counters };
  for (const f of table.fields) {
    if (f.type === 'autoNumber') {
      row[f.id] = counters[f.id] ?? 1;
      counters[f.id] = (row[f.id] as number) + 1;
    }
  }
  validateRow(table, row);
  checkForeignKeys(db, table, row);
  const next: TableDef = { ...table, counters, rows: [...table.rows, row], modifiedAt: now() };
  return { db: replaceTable(db, next), row };
}

export function updateRow(db: Database, tableId: string, rowId: string, values: Record<string, CellValue>): Database {
  const table = getTable(db, tableId);
  const idx = table.rows.findIndex((r) => r._id === rowId);
  if (idx < 0) throw new DataError('Запис не знайдено. Можливо, його видалено.');
  const row: Row = { ...table.rows[idx] };
  for (const f of table.fields) if (f.id in values && f.type !== 'autoNumber') row[f.id] = values[f.id];
  validateRow(table, row);
  checkForeignKeys(db, table, row);
  const before = table.rows[idx];
  const rows = table.rows.slice();
  rows[idx] = row;
  const next = replaceTable(db, { ...table, rows, modifiedAt: now() });
  return applyPrimaryUpdate(next, getTable(next, tableId), before, row);
}

export function deleteRows(db: Database, tableId: string, rowIds: string[]): Database {
  getTable(db, tableId);
  return touch(applyDelete(db, tableId, rowIds));
}

/** Розбирає текстові значення (за назвами полів) і додає запис — зручно для імпорту та демо-даних. */
export function insertRowFromText(db: Database, tableId: string, values: Record<string, string>) {
  const table = getTable(db, tableId);
  const out: Record<string, CellValue> = {};
  for (const [name, text] of Object.entries(values)) {
    const f = table.fields.find((x) => sameName(x.name, name));
    if (!f) throw new DataError(`Поле «${name}» не знайдено.`);
    const r = parseInput(f, text);
    if (!r.ok) throw new DataError(r.error, f.id);
    out[f.id] = r.value;
  }
  return insertRow(db, tableId, out);
}
