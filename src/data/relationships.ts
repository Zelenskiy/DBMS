/**
 * Зв'язки між таблицями та забезпечення цілісності даних (як «Схема даних» в Access).
 * Модуль не залежить від db.ts, щоб db.ts міг викликати перевірки під час змін записів.
 */
import { newId } from './fieldTypes';
import { DataError, hasNull, rowKey } from './errors';
import type { Database, FieldDef, Relationship, Row, TableDef } from './types';

const tableOf = (db: Database, id: string): TableDef => {
  const t = db.tables.find((x) => x.id === id);
  if (!t) throw new DataError('Таблицю не знайдено');
  return t;
};

const fieldOf = (t: TableDef, id: string): FieldDef => {
  const f = t.fields.find((x) => x.id === id);
  if (!f) throw new DataError(`Поле не знайдено в таблиці «${t.name}».`);
  return f;
};

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Чи гарантує набір полів унікальність записів: первинний ключ або унікальний індекс одного поля. */
export function isUniqueKey(t: TableDef, fieldIds: string[]): boolean {
  if (t.primaryKey.length && sameSet(t.primaryKey, fieldIds)) return true;
  if (fieldIds.length === 1) {
    const f = t.fields.find((x) => x.id === fieldIds[0]);
    return f?.indexed === 'unique';
  }
  return false;
}

export type RelationshipKind = 'oneToOne' | 'oneToMany' | 'indeterminate';

export function relationshipKind(db: Database, rel: Pick<Relationship, 'primaryTableId' | 'primaryFieldIds' | 'foreignTableId' | 'foreignFieldIds'>): RelationshipKind {
  const p = tableOf(db, rel.primaryTableId);
  const f = tableOf(db, rel.foreignTableId);
  const pu = isUniqueKey(p, rel.primaryFieldIds);
  const fu = isUniqueKey(f, rel.foreignFieldIds);
  if (pu && fu) return 'oneToOne';
  if (pu) return 'oneToMany';
  return 'indeterminate';
}

export const KIND_LABEL: Record<RelationshipKind, string> = {
  oneToOne: 'Один-до-одного',
  oneToMany: 'Один-до-багатьох',
  indeterminate: 'Невизначений',
};

/** Типи даних сумісні для зв'язку: однакові, або «Автонумерація» з числом «Довге ціле». */
export function compatibleTypes(a: FieldDef, b: FieldDef): boolean {
  const norm = (f: FieldDef) => (f.type === 'autoNumber' ? 'number:longInteger' : f.type === 'number' ? `number:${f.numberSize ?? 'longInteger'}` : f.type);
  if (a.type === 'longText' || b.type === 'longText') return false;
  return norm(a) === norm(b);
}

export type RelationshipSpec = Omit<Relationship, 'id'>;

/** Перевіряє зв'язок перед створенням або зміною; повертає нормалізовану специфікацію. */
export function validateRelationship(db: Database, spec: RelationshipSpec, exceptId?: string): RelationshipSpec {
  const p = tableOf(db, spec.primaryTableId);
  const f = tableOf(db, spec.foreignTableId);
  const pairs = spec.primaryFieldIds
    .map((pid, i) => [pid, spec.foreignFieldIds[i]] as const)
    .filter(([a, b]) => a && b);
  if (!pairs.length) throw new DataError('Виберіть принаймні одну пару полів для зв’язку.');
  if (pairs.length !== spec.primaryFieldIds.filter(Boolean).length || pairs.length !== spec.foreignFieldIds.filter(Boolean).length) {
    throw new DataError('Кожному полю основної таблиці має відповідати поле пов’язаної таблиці.');
  }
  const primaryFieldIds = pairs.map((x) => x[0]);
  const foreignFieldIds = pairs.map((x) => x[1]);
  if (new Set(primaryFieldIds).size !== primaryFieldIds.length || new Set(foreignFieldIds).size !== foreignFieldIds.length) {
    throw new DataError('Те саме поле не можна використати у зв’язку двічі.');
  }
  if (p.id === f.id && sameSet(primaryFieldIds, foreignFieldIds)) {
    throw new DataError('Поле не можна зв’язати саме із собою.');
  }
  for (const [a, b] of pairs) {
    const fa = fieldOf(p, a);
    const fb = fieldOf(f, b);
    if (!compatibleTypes(fa, fb)) {
      throw new DataError(`Відношення має складатися з полів з однаковою кількістю й однаковими типами даних. Поля «${fa.name}» і «${fb.name}» мають несумісні типи.`);
    }
  }
  const dup = db.relationships.find(
    (r) =>
      r.id !== exceptId &&
      ((r.primaryTableId === p.id && r.foreignTableId === f.id && sameSet(r.primaryFieldIds, primaryFieldIds) && sameSet(r.foreignFieldIds, foreignFieldIds)) ||
        (r.primaryTableId === f.id && r.foreignTableId === p.id && sameSet(r.primaryFieldIds, foreignFieldIds) && sameSet(r.foreignFieldIds, primaryFieldIds))),
  );
  if (dup) throw new DataError('Такий зв’язок уже існує.');

  const out: RelationshipSpec = {
    ...spec,
    primaryFieldIds,
    foreignFieldIds,
    cascadeUpdate: spec.enforceIntegrity && spec.cascadeUpdate,
    cascadeDelete: spec.enforceIntegrity && spec.cascadeDelete,
  };
  if (out.enforceIntegrity) {
    if (!isUniqueKey(p, primaryFieldIds)) {
      throw new DataError(
        `Не вдалося знайти унікальний індекс для пов’язаного поля основної таблиці «${p.name}». Щоб забезпечити цілісність даних, поле основної таблиці має бути первинним ключем або мати унікальний індекс.`,
      );
    }
    const keys = new Set(p.rows.filter((r) => !hasNull(r, primaryFieldIds)).map((r) => rowKey(r, primaryFieldIds)));
    const orphan = f.rows.find((r) => !hasNull(r, foreignFieldIds) && !keys.has(rowKey(r, foreignFieldIds)));
    if (orphan) {
      throw new DataError(
        `Неможливо створити цей зв’язок і забезпечити цілісність даних.\n\nДані в таблиці «${f.name}» порушують правила цілісності даних: таблиця містить записи, для яких немає відповідних записів у таблиці «${p.name}».`,
      );
    }
  }
  return out;
}

export function createRelationship(db: Database, spec: RelationshipSpec): { db: Database; rel: Relationship } {
  const valid = validateRelationship(db, spec);
  const rel: Relationship = { id: newId('rel'), ...valid };
  return { db: { ...db, relationships: [...db.relationships, rel], modifiedAt: new Date().toISOString() }, rel };
}

export function updateRelationship(db: Database, id: string, spec: RelationshipSpec): Database {
  if (!db.relationships.some((r) => r.id === id)) throw new DataError('Зв’язок не знайдено.');
  const valid = validateRelationship(db, spec, id);
  return {
    ...db,
    relationships: db.relationships.map((r) => (r.id === id ? { id, ...valid } : r)),
    modifiedAt: new Date().toISOString(),
  };
}

export function deleteRelationship(db: Database, id: string): Database {
  return { ...db, relationships: db.relationships.filter((r) => r.id !== id), modifiedAt: new Date().toISOString() };
}

/* ---------------------- Цілісність під час змін записів ---------------------- */

/** Перевіряє, що для нового/зміненого запису пов'язаної таблиці існує запис в основній. */
export function checkForeignKeys(db: Database, table: TableDef, row: Row): void {
  for (const rel of db.relationships) {
    if (!rel.enforceIntegrity || rel.foreignTableId !== table.id) continue;
    if (hasNull(row, rel.foreignFieldIds)) continue; // Null дозволено, як в Access
    const p = db.tables.find((t) => t.id === rel.primaryTableId);
    if (!p) continue;
    const k = rowKey(row, rel.foreignFieldIds);
    const source = p.id === table.id ? [...p.rows.filter((r) => r._id !== row._id), row] : p.rows;
    if (!source.some((r) => rowKey(r, rel.primaryFieldIds) === k)) {
      throw new DataError(`Неможливо додати або змінити запис, оскільки для таблиці «${p.name}» потрібен пов’язаний запис.`, rel.foreignFieldIds[0]);
    }
  }
}

type RowMap = Map<string, Row[]>;

/**
 * Застосовує наслідки зміни ключових полів запису основної таблиці:
 * каскадно оновлює пов'язані записи або забороняє зміну. Повертає оновлені таблиці.
 */
export function applyPrimaryUpdate(db: Database, table: TableDef, before: Row, after: Row): Database {
  let out = db;
  for (const rel of db.relationships) {
    if (!rel.enforceIntegrity || rel.primaryTableId !== table.id) continue;
    if (rowKey(before, rel.primaryFieldIds) === rowKey(after, rel.primaryFieldIds)) continue;
    if (hasNull(before, rel.primaryFieldIds)) continue;
    const ft = out.tables.find((t) => t.id === rel.foreignTableId);
    if (!ft) continue;
    const oldKey = rowKey(before, rel.primaryFieldIds);
    const related = ft.rows.filter((r) => r._id !== before._id && !hasNull(r, rel.foreignFieldIds) && rowKey(r, rel.foreignFieldIds) === oldKey);
    if (!related.length) continue;
    if (!rel.cascadeUpdate) {
      throw new DataError(`Неможливо видалити або змінити запис, оскільки таблиця «${ft.name}» містить пов’язані записи.`, rel.primaryFieldIds[0]);
    }
    const ids = new Set(related.map((r) => r._id));
    const rows = ft.rows.map((r) => {
      if (!ids.has(r._id)) return r;
      const nr = { ...r };
      rel.foreignFieldIds.forEach((fid, i) => (nr[fid] = after[rel.primaryFieldIds[i]]));
      return nr;
    });
    out = { ...out, tables: out.tables.map((t) => (t.id === ft.id ? { ...ft, rows } : t)) };
  }
  return out;
}

/**
 * Обчислює, які записи буде видалено разом із вказаними (каскадне видалення),
 * або кидає помилку, якщо видалення заборонене цілісністю даних.
 */
export function planDelete(db: Database, tableId: string, rowIds: string[]): RowMap {
  const plan: RowMap = new Map();
  const queue: { tableId: string; rows: Row[] }[] = [];
  const add = (tid: string, rows: Row[]) => {
    const existing = plan.get(tid) ?? [];
    const known = new Set(existing.map((r) => r._id));
    const fresh = rows.filter((r) => !known.has(r._id));
    if (!fresh.length) return;
    plan.set(tid, [...existing, ...fresh]);
    queue.push({ tableId: tid, rows: fresh });
  };
  const t0 = tableOf(db, tableId);
  const ids = new Set(rowIds);
  add(tableId, t0.rows.filter((r) => ids.has(r._id)));

  while (queue.length) {
    const { tableId: tid, rows } = queue.shift()!;
    for (const rel of db.relationships) {
      if (!rel.enforceIntegrity || rel.primaryTableId !== tid) continue;
      const ft = db.tables.find((t) => t.id === rel.foreignTableId);
      if (!ft) continue;
      const keys = new Set(rows.filter((r) => !hasNull(r, rel.primaryFieldIds)).map((r) => rowKey(r, rel.primaryFieldIds)));
      if (!keys.size) continue;
      const deleting = new Set((plan.get(ft.id) ?? []).map((r) => r._id));
      const related = ft.rows.filter((r) => !deleting.has(r._id) && !hasNull(r, rel.foreignFieldIds) && keys.has(rowKey(r, rel.foreignFieldIds)));
      if (!related.length) continue;
      if (!rel.cascadeDelete) {
        throw new DataError(`Неможливо видалити або змінити запис, оскільки таблиця «${ft.name}» містить пов’язані записи.`);
      }
      add(ft.id, related);
    }
  }
  return plan;
}

/** Кількість записів в інших таблицях, які буде видалено каскадно. */
export function cascadeDeleteCount(db: Database, tableId: string, rowIds: string[]): number {
  const plan = planDelete(db, tableId, rowIds);
  let n = 0;
  for (const [, rows] of plan) n += rows.length;
  return n - rowIds.length;
}

/** Видаляє записи з урахуванням каскадного видалення. */
export function applyDelete(db: Database, tableId: string, rowIds: string[]): Database {
  const plan = planDelete(db, tableId, rowIds);
  const now = new Date().toISOString();
  return {
    ...db,
    tables: db.tables.map((t) => {
      const del = plan.get(t.id);
      if (!del) return t;
      const ids = new Set(del.map((r) => r._id));
      return { ...t, rows: t.rows.filter((r) => !ids.has(r._id)), modifiedAt: now };
    }),
    modifiedAt: now,
  };
}

/** Поля, що беруть участь у зв'язках (їх не можна вилучати чи змінювати їм тип). */
export function fieldsInRelationships(db: Database, tableId: string): Set<string> {
  const out = new Set<string>();
  for (const r of db.relationships) {
    if (r.primaryTableId === tableId) r.primaryFieldIds.forEach((id) => out.add(id));
    if (r.foreignTableId === tableId) r.foreignFieldIds.forEach((id) => out.add(id));
  }
  return out;
}

