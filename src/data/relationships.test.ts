import { describe, expect, it } from 'vitest';
import { applyTableDesign, createEmptyDatabase, createTable, deleteRows, insertRow, updateRow } from './db';
import { newField } from './fieldTypes';
import { cascadeDeleteCount, createRelationship, deleteRelationship, relationshipKind, updateRelationship } from './relationships';
import type { Database } from './types';

function setup() {
  let db: Database = createEmptyDatabase();
  const c = createTable(db, { name: 'Клієнти' });
  db = c.db;
  const name = newField('Імʼя');
  db = applyTableDesign(db, c.table.id, { name: 'Клієнти', description: '', fields: [...c.table.fields, name], primaryKey: c.table.primaryKey }).db;
  const o = createTable(db, { name: 'Замовлення' });
  db = o.db;
  const clientId = newField('КодКлієнта', 'number');
  clientId.defaultValue = '';
  db = applyTableDesign(db, o.table.id, { name: 'Замовлення', description: '', fields: [...o.table.fields, clientId], primaryKey: o.table.primaryKey }).db;
  const cid = c.table.fields[0].id;
  const r1 = insertRow(db, c.table.id, { [name.id]: 'Олена' });
  const r2 = insertRow(r1.db, c.table.id, { [name.id]: 'Петро' });
  db = r2.db;
  return { db, clients: c.table.id, orders: o.table.id, cid, fk: clientId.id, olena: r1.row, petro: r2.row };
}

const spec = (s: ReturnType<typeof setup>, extra: Partial<{ enforceIntegrity: boolean; cascadeUpdate: boolean; cascadeDelete: boolean }> = {}) => ({
  primaryTableId: s.clients,
  primaryFieldIds: [s.cid],
  foreignTableId: s.orders,
  foreignFieldIds: [s.fk],
  enforceIntegrity: true,
  cascadeUpdate: false,
  cascadeDelete: false,
  ...extra,
});

describe('relationships', () => {
  it('creates a one-to-many relationship', () => {
    const s = setup();
    const { db, rel } = createRelationship(s.db, spec(s));
    expect(relationshipKind(db, rel)).toBe('oneToMany');
    expect(() => createRelationship(db, spec(s))).toThrow(/уже існує/);
  });

  it('rejects incompatible types and non-unique primary side', () => {
    const s = setup();
    const t = s.db.tables.find((x) => x.id === s.clients)!;
    const nameId = t.fields[1].id;
    expect(() => createRelationship(s.db, { ...spec(s), primaryFieldIds: [nameId] })).toThrow(/типи/);
    expect(() =>
      createRelationship(s.db, { ...spec(s), primaryTableId: s.orders, primaryFieldIds: [s.fk], foreignTableId: s.clients, foreignFieldIds: [s.cid] }),
    ).toThrow(/унікальн/);
  });

  it('refuses integrity over orphaned rows', () => {
    const s = setup();
    const db = insertRow(s.db, s.orders, { [s.fk]: 99 }).db;
    expect(() => createRelationship(db, spec(s))).toThrow(/цілісність/);
    expect(() => createRelationship(db, spec(s, { enforceIntegrity: false }))).not.toThrow();
  });

  it('enforces foreign keys on insert and update', () => {
    const s = setup();
    const { db } = createRelationship(s.db, spec(s));
    expect(() => insertRow(db, s.orders, { [s.fk]: 99 })).toThrow(/пов’язаний запис/);
    const ok = insertRow(db, s.orders, { [s.fk]: 1 });
    expect(() => updateRow(ok.db, s.orders, ok.row._id, { [s.fk]: 42 })).toThrow();
    expect(() => insertRow(db, s.orders, { [s.fk]: null })).not.toThrow();
  });

  it('blocks or cascades deletes', () => {
    const s = setup();
    let { db, rel } = createRelationship(s.db, spec(s));
    db = insertRow(db, s.orders, { [s.fk]: 1 }).db;
    db = insertRow(db, s.orders, { [s.fk]: 1 }).db;
    db = insertRow(db, s.orders, { [s.fk]: 2 }).db;
    expect(() => deleteRows(db, s.clients, [s.olena._id])).toThrow(/пов’язані записи/);
    db = updateRelationship(db, rel.id, spec(s, { cascadeDelete: true }));
    expect(cascadeDeleteCount(db, s.clients, [s.olena._id])).toBe(2);
    const after = deleteRows(db, s.clients, [s.olena._id]);
    expect(after.tables.find((t) => t.id === s.orders)!.rows.map((r) => r[s.fk])).toEqual([2]);
    expect(deleteRelationship(after, rel.id).relationships).toHaveLength(0);
  });

  it('cascades key updates', () => {
    // ключ — числове поле, щоб його можна було змінювати
    let db: Database = createEmptyDatabase();
    const a = createTable(db, { name: 'A' });
    db = a.db;
    const code = newField('Код', 'number');
    db = applyTableDesign(db, a.table.id, { name: 'A', description: '', fields: [code], primaryKey: [code.id] }).db;
    const b = createTable(db, { name: 'B' });
    db = b.db;
    const ref = newField('Код', 'number');
    db = applyTableDesign(db, b.table.id, { name: 'B', description: '', fields: [...b.table.fields, ref], primaryKey: b.table.primaryKey }).db;
    const ra = insertRow(db, a.table.id, { [code.id]: 10 });
    db = insertRow(ra.db, b.table.id, { [ref.id]: 10 }).db;
    const s = { primaryTableId: a.table.id, primaryFieldIds: [code.id], foreignTableId: b.table.id, foreignFieldIds: [ref.id], enforceIntegrity: true, cascadeUpdate: false, cascadeDelete: false };
    const c = createRelationship(db, s);
    expect(() => updateRow(c.db, a.table.id, ra.row._id, { [code.id]: 20 })).toThrow(/пов’язані записи/);
    const db2 = updateRelationship(c.db, c.rel.id, { ...s, cascadeUpdate: true });
    const db3 = updateRow(db2, a.table.id, ra.row._id, { [code.id]: 20 });
    expect(db3.tables.find((t) => t.id === b.table.id)!.rows[0][ref.id]).toBe(20);
  });

  it('protects related fields in table design', () => {
    const s = setup();
    const { db } = createRelationship(s.db, spec(s));
    const t = db.tables.find((x) => x.id === s.orders)!;
    expect(() => applyTableDesign(db, s.orders, { name: t.name, description: '', fields: t.fields.filter((f) => f.id !== s.fk), primaryKey: t.primaryKey })).toThrow(/зв’язків/);
    const fields = t.fields.map((f) => (f.id === s.fk ? { ...f, type: 'shortText' as const, textSize: 255 } : f));
    expect(() => applyTableDesign(db, s.orders, { name: t.name, description: '', fields, primaryKey: t.primaryKey })).toThrow(/зв’язків/);
  });
});
