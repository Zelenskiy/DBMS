import { describe, expect, it } from 'vitest';
import {
  applyTableDesign,
  createEmptyDatabase,
  createTable,
  DataError,
  deleteRows,
  deleteTable,
  insertRow,
  insertRowFromText,
  renameTable,
  updateRow,
} from './db';
import { formatValue, newField, parseInput } from './fieldTypes';
import { parseDatabase, serializeDatabase } from './storage';

function setup() {
  let db = createEmptyDatabase();
  const res = createTable(db, { name: 'Клієнти' });
  db = res.db;
  const t = res.table;
  const name = { ...newField('Імʼя'), required: true };
  const age = { ...newField('Вік', 'number'), validationRule: 'Between 0 And 150', validationText: 'Вік від 0 до 150' };
  const email = { ...newField('Email'), indexed: 'unique' as const };
  db = applyTableDesign(db, t.id, { name: 'Клієнти', description: '', fields: [...t.fields, name, age, email], primaryKey: t.primaryKey }).db;
  return { db, tableId: t.id, idField: t.fields[0], name, age, email };
}

describe('tables', () => {
  it('creates a table with an autonumber key', () => {
    const { db, tableId, idField } = setup();
    const t = db.tables.find((x) => x.id === tableId)!;
    expect(t.fields.map((f) => f.name)).toEqual(['ID', 'Імʼя', 'Вік', 'Email']);
    expect(t.primaryKey).toEqual([idField.id]);
  });

  it('rejects duplicate names and invalid names', () => {
    const { db } = setup();
    expect(() => createTable(db, { name: 'клієнти' })).toThrow(DataError);
    expect(() => createTable(db, { name: 'a.b' })).toThrow(DataError);
  });

  it('renames and deletes', () => {
    const { db, tableId } = setup();
    const db2 = renameTable(db, tableId, 'Покупці');
    expect(db2.tables[0].name).toBe('Покупці');
    expect(deleteTable(db2, tableId).tables).toHaveLength(0);
  });
});

describe('records', () => {
  it('inserts with autonumber and defaults', () => {
    const { db, tableId, idField, name, age } = setup();
    const r1 = insertRow(db, tableId, { [name.id]: 'Олена' });
    const r2 = insertRow(r1.db, tableId, { [name.id]: 'Петро', [age.id]: 30 });
    expect(r1.row[idField.id]).toBe(1);
    expect(r2.row[idField.id]).toBe(2);
    expect(r1.row[age.id]).toBe(0); // число за замовчуванням 0
  });

  it('enforces required, validation rule and unique index', () => {
    const { db, tableId, name, age, email } = setup();
    expect(() => insertRow(db, tableId, {})).toThrow(/Обов’язкове/);
    expect(() => insertRow(db, tableId, { [name.id]: 'А', [age.id]: 200 })).toThrow('Вік від 0 до 150');
    const r = insertRow(db, tableId, { [name.id]: 'А', [email.id]: 'a@x.ua' });
    expect(() => insertRow(r.db, tableId, { [name.id]: 'Б', [email.id]: 'A@X.UA' })).toThrow(/унікальний/);
  });

  it('updates and deletes', () => {
    const { db, tableId, name } = setup();
    const r = insertRow(db, tableId, { [name.id]: 'А' });
    const db2 = updateRow(r.db, tableId, r.row._id, { [name.id]: 'Б' });
    expect(db2.tables[0].rows[0][name.id]).toBe('Б');
    expect(() => updateRow(db2, tableId, r.row._id, { [name.id]: null })).toThrow(DataError);
    expect(deleteRows(db2, tableId, [r.row._id]).tables[0].rows).toHaveLength(0);
  });

  it('inserts from text values', () => {
    const { db, tableId, age } = setup();
    const r = insertRowFromText(db, tableId, { 'Імʼя': 'Іван', 'Вік': '42' });
    expect(r.row[age.id]).toBe(42);
    expect(() => insertRowFromText(db, tableId, { 'Імʼя': 'Іван', 'Вік': 'сорок' })).toThrow(DataError);
  });
});

describe('design changes', () => {
  it('converts data when type changes and reports losses', () => {
    const { db, tableId, name, age } = setup();
    let d = insertRow(db, tableId, { [name.id]: '12' }).db;
    d = insertRow(d, tableId, { [name.id]: 'abc' }).db;
    const t = d.tables[0];
    const fields = t.fields.map((f) => (f.id === name.id ? { ...f, type: 'number' as const, numberSize: 'longInteger' as const, required: false } : f));
    const res = applyTableDesign(d, tableId, { name: t.name, description: '', fields, primaryKey: t.primaryKey });
    expect(res.db.tables[0].rows.map((r) => r[name.id])).toEqual([12, null]);
    expect(res.warnings).toHaveLength(1);
    expect(res.db.tables[0].rows[0][age.id]).toBe(0);
  });

  it('refuses a primary key over duplicate values', () => {
    const { db, tableId, name } = setup();
    let d = insertRow(db, tableId, { [name.id]: 'X' }).db;
    d = insertRow(d, tableId, { [name.id]: 'X' }).db;
    const t = d.tables[0];
    expect(() => applyTableDesign(d, tableId, { name: t.name, description: '', fields: t.fields, primaryKey: [name.id] })).toThrow(/повторюються/);
  });

  it('drops data of removed fields', () => {
    const { db, tableId, name, email } = setup();
    const d = insertRow(db, tableId, { [name.id]: 'X', [email.id]: 'e' }).db;
    const t = d.tables[0];
    const res = applyTableDesign(d, tableId, { name: t.name, description: '', fields: t.fields.filter((f) => f.id !== email.id), primaryKey: t.primaryKey });
    expect(email.id in res.db.tables[0].rows[0]).toBe(false);
  });
});

describe('field types', () => {
  it('parses and formats values', () => {
    const date = newField('Д', 'dateTime');
    const p = parseInput(date, '31.01.2024');
    expect(p).toEqual({ ok: true, value: '2024-01-31T00:00:00' });
    expect(parseInput(date, '31.02.2024').ok).toBe(false);
    expect(formatValue(date, '2024-01-31T00:00:00')).toBe('31.01.2024');
    const num = newField('Ч', 'number');
    expect(parseInput(num, '1,6')).toEqual({ ok: true, value: 2 }); // довге ціле округлюється
    expect(parseInput({ ...num, numberSize: 'double' }, '1,5')).toEqual({ ok: true, value: 1.5 });
    expect(parseInput({ ...num, numberSize: 'byte' }, '300').ok).toBe(false);
    const yn = newField('Т', 'yesNo');
    expect(parseInput(yn, 'так')).toEqual({ ok: true, value: true });
  });
});

describe('storage', () => {
  it('round-trips through JSON', () => {
    const { db } = setup();
    expect(parseDatabase(serializeDatabase(db))).toEqual(db);
    expect(() => parseDatabase('{"a":1}')).toThrow();
  });
});
