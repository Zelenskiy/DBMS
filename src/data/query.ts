/**
 * Виконання запитів на вибірку, побудованих у бланку QBE (як конструктор запитів Access):
 * з'єднання таблиць за зв'язками, умови відбору («Умова відбору» / «або»), сортування,
 * обчислювані поля, параметри у квадратних дужках і «*».
 */
import { compare, evaluate, toBool, type Value } from '../expr/evaluate';
import { ExprError } from '../expr/lexer';
import { collectFieldRefs, parseCriteria, parseExpression, type Node } from '../expr/parser';
import { isNameTaken, validateObjectName } from './db';
import { DataError } from './errors';
import { dateToStored, newId, storedToDate } from './fieldTypes';
import type { CellValue, Database, FieldDef, QbeColumn, QueryDef, Row, TableDef } from './types';

export function newColumn(patch: Partial<QbeColumn> = {}): QbeColumn {
  return { id: newId('c'), field: '', sort: '', show: true, criteria: [], ...patch };
}

export function newQuery(name: string): QueryDef {
  const t = new Date().toISOString();
  return { id: newId('q'), name, description: '', tables: [], columns: [], createdAt: t, modifiedAt: t };
}

/** Розбирає «Ім'я: вираз» обчислюваного поля. */
export function splitAlias(field: string): { alias: string | null; expr: string } {
  const m = /^\s*([^:[\]"']+?)\s*:\s*(.+)$/.exec(field);
  if (m && !/^\s*[[\]]/.test(m[1])) return { alias: m[1].trim(), expr: m[2].trim() };
  return { alias: null, expr: field.trim() };
}

type Rec = Map<string, Row | null>;

interface Ctx {
  tables: TableDef[];
  params: Record<string, Value>;
}

const usedColumns = (q: QueryDef) => q.columns.filter((c) => c.field.trim() !== '');

function findField(ctx: Ctx, name: string): { table: TableDef; field: FieldDef } | null {
  const lower = (s: string) => s.trim().toLocaleLowerCase('uk');
  const dot = name.lastIndexOf('.');
  if (dot > 0) {
    const tn = lower(name.slice(0, dot));
    const fn = lower(name.slice(dot + 1));
    const t = ctx.tables.find((x) => lower(x.name) === tn);
    const f = t?.fields.find((x) => lower(x.name) === fn);
    if (t && f) return { table: t, field: f };
  }
  for (const t of ctx.tables) {
    const f = t.fields.find((x) => lower(x.name) === lower(name));
    if (f) return { table: t, field: f };
  }
  return null;
}

const toValue = (f: FieldDef, v: CellValue | undefined): Value => {
  if (v === undefined || v === null) return null;
  if (f.type === 'dateTime' && typeof v === 'string') return storedToDate(v);
  return v;
};

const fromValue = (v: Value): CellValue => (v instanceof Date ? dateToStored(v) : v);

/** Описує стовпець з виразом: поле таблиці чи обчислюване поле. */
interface ColPlan {
  col: QbeColumn;
  index: number;
  kind: 'star' | 'field' | 'expr';
  table?: TableDef;
  field?: FieldDef;
  expr?: Node;
  name: string;
}

function planColumns(q: QueryDef, ctx: Ctx): ColPlan[] {
  let exprN = 0;
  return usedColumns(q).map((col, index) => {
    const f = col.field.trim();
    if (f === '*' || f.endsWith('.*')) {
      const table = ctx.tables.find((t) => t.id === col.tableId) ?? ctx.tables.find((t) => f === `${t.name}.*`);
      if (!table) throw new DataError(`Таблицю для «${f}» не знайдено в запиті.`);
      return { col, index, kind: 'star', table, name: `${table.name}.*` };
    }
    const { alias, expr } = splitAlias(f);
    const bare = expr.replace(/^\[(.*)\]$/, '$1');
    if (!alias) {
      const table = ctx.tables.find((t) => t.id === col.tableId);
      const field = table?.fields.find((x) => x.name.toLocaleLowerCase('uk') === bare.toLocaleLowerCase('uk'));
      if (table && field) return { col, index, kind: 'field', table, field, name: field.name };
      const found = /^[\p{L}\p{N}_ .]+$/u.test(bare) ? findField(ctx, bare) : null;
      if (found) return { col, index, kind: 'field', table: found.table, field: found.field, name: found.field.name };
    }
    let node: Node;
    try {
      node = parseExpression(expr);
    } catch (e) {
      throw new DataError(`Помилка у виразі «${f}»: ${(e as Error).message}`);
    }
    return { col, index, kind: 'expr', expr: node, name: alias ?? `Вираз${++exprN}` };
  });
}

function contextTables(db: Database, q: QueryDef): TableDef[] {
  return q.tables.map((qt) => {
    const t = db.tables.find((x) => x.id === qt.tableId);
    if (!t) throw new DataError('Таблицю, що використовується в запиті, не знайдено. Можливо, її видалено.');
    return t;
  });
}

/** Параметри запиту: імена в квадратних дужках, що не є полями таблиць запиту. */
export function queryParameters(db: Database, q: QueryDef): string[] {
  const ctx: Ctx = { tables: contextTables(db, q), params: {} };
  const out: string[] = [];
  const aliases = new Set(usedColumns(q).map((c) => splitAlias(c.field).alias?.toLocaleLowerCase('uk')).filter(Boolean));
  const visit = (node: Node) => {
    for (const ref of collectFieldRefs(node)) {
      if (findField(ctx, ref) || aliases.has(ref.toLocaleLowerCase('uk'))) continue;
      if (!out.includes(ref)) out.push(ref);
    }
  };
  for (const c of usedColumns(q)) {
    const { alias, expr } = splitAlias(c.field);
    if (alias) {
      try {
        visit(parseExpression(expr));
      } catch {
        /* помилку покаже виконання */
      }
    }
    for (const cr of c.criteria) {
      if (!cr.trim()) continue;
      try {
        visit(parseCriteria(cr));
      } catch {
        /* помилку покаже виконання */
      }
    }
  }
  return out;
}

/* ---------------------- З'єднання таблиць ---------------------- */

interface JoinCond {
  leftTable: string;
  leftFields: string[];
  rightFields: string[];
  /** Чи зберігати записи вже з'єднаної частини без пари / нової таблиці без пари. */
  keepLeft: boolean;
  keepRight: boolean;
}

function buildRecords(db: Database, tables: TableDef[]): Rec[] {
  if (!tables.length) return [];
  const included: TableDef[] = [];
  const pending = [...tables];
  let recs: Rec[] = [];

  const connections = (t: TableDef): JoinCond[] => {
    const out: JoinCond[] = [];
    for (const r of db.relationships) {
      const j = r.joinType ?? 1;
      if (r.foreignTableId === t.id && included.some((x) => x.id === r.primaryTableId) && r.primaryTableId !== t.id) {
        out.push({ leftTable: r.primaryTableId, leftFields: r.primaryFieldIds, rightFields: r.foreignFieldIds, keepLeft: j === 2, keepRight: j === 3 });
      } else if (r.primaryTableId === t.id && included.some((x) => x.id === r.foreignTableId) && r.foreignTableId !== t.id) {
        out.push({ leftTable: r.foreignTableId, leftFields: r.foreignFieldIds, rightFields: r.primaryFieldIds, keepLeft: j === 3, keepRight: j === 2 });
      }
    }
    return out;
  };

  while (pending.length) {
    let idx = included.length ? pending.findIndex((t) => connections(t).length > 0) : 0;
    if (idx < 0) idx = 0;
    const t = pending.splice(idx, 1)[0];
    if (!included.length) {
      recs = t.rows.map((r) => new Map([[t.id, r]]));
      included.push(t);
      continue;
    }
    const conds = connections(t);
    const next: Rec[] = [];
    if (!conds.length) {
      // таблиці не з'єднані: кожен запис з кожним (як в Access)
      for (const rec of recs) for (const r of t.rows) next.push(new Map(rec).set(t.id, r));
    } else {
      const matched = new Set<string>();
      const matches = (rec: Rec, r: Row) =>
        conds.every((c) => {
          const left = rec.get(c.leftTable);
          if (!left) return false;
          return c.leftFields.every((lf, i) => {
            const a = left[lf];
            const b = r[c.rightFields[i]];
            return a !== null && a !== undefined && b !== null && b !== undefined && compare(a, b) === 0;
          });
        });
      const keepLeft = conds.some((c) => c.keepLeft);
      const keepRight = conds.some((c) => c.keepRight);
      for (const rec of recs) {
        let any = false;
        for (const r of t.rows) {
          if (matches(rec, r)) {
            next.push(new Map(rec).set(t.id, r));
            matched.add(r._id);
            any = true;
          }
        }
        if (!any && keepLeft) next.push(new Map(rec).set(t.id, null));
      }
      if (keepRight) {
        for (const r of t.rows) {
          if (matched.has(r._id)) continue;
          const rec: Rec = new Map();
          for (const inc of included) rec.set(inc.id, null);
          next.push(rec.set(t.id, r));
        }
      }
    }
    recs = next;
    included.push(t);
  }
  return recs;
}

/* ---------------------- Виконання ---------------------- */

export interface ResultColumn {
  name: string;
  field?: FieldDef;
}

export interface QueryResult {
  columns: ResultColumn[];
  rows: CellValue[][];
}

type Selected = { rec: Rec; values: Value[] };

/** Відбирає й сортує записи за бланком запиту. */
function execute(db: Database, q: QueryDef, params: Record<string, Value>): { plans: ColPlan[]; out: Selected[] } {
  const tables = contextTables(db, q);
  const ctx: Ctx = { tables, params };
  const plans = planColumns(q, ctx);

  const paramLookup = new Map(Object.entries(params).map(([k, v]) => [k.toLocaleLowerCase('uk'), v]));
  const exprCache = new Map<number, Node>();
  const critCache = new Map<string, Node>();

  const fieldValue = (rec: Rec, name: string, computed: Map<string, Value>): Value | undefined => {
    const lname = name.toLocaleLowerCase('uk');
    if (computed.has(lname)) return computed.get(lname);
    const found = findField(ctx, name);
    if (found) {
      const r = rec.get(found.table.id);
      return r ? toValue(found.field, r[found.field.id]) : null;
    }
    if (paramLookup.has(lname)) return paramLookup.get(lname)!;
    return undefined;
  };

  const evalRec = (rec: Rec) => {
    const computed = new Map<string, Value>();
    const values: Value[] = [];
    for (const p of plans) {
      if (p.kind === 'star') {
        values.push(null);
        continue;
      }
      if (p.kind === 'field') {
        const r = rec.get(p.table!.id);
        values.push(r ? toValue(p.field!, r[p.field!.id]) : null);
        continue;
      }
      const node = exprCache.get(p.index) ?? p.expr!;
      exprCache.set(p.index, node);
      let v: Value;
      try {
        v = evaluate(node, { field: (n) => fieldValue(rec, n, computed) });
      } catch (e) {
        if (e instanceof ExprError && /Ділення на нуль|не є числом/.test(e.message)) v = null;
        else throw new DataError(`Помилка у виразі «${p.col.field}»: ${(e as Error).message}`);
      }
      values.push(v);
      computed.set(p.name.toLocaleLowerCase('uk'), v);
    }
    return { values, computed };
  };

  const rowsCount = Math.max(0, ...plans.map((p) => p.col.criteria.length));
  const passes = (rec: Rec, values: Value[], computed: Map<string, Value>) => {
    let anyCriteria = false;
    for (let r = 0; r < rowsCount; r++) {
      let rowHas = false;
      let ok = true;
      for (const p of plans) {
        const text = p.col.criteria[r]?.trim();
        if (!text || p.kind === 'star') continue;
        rowHas = true;
        let node = critCache.get(text);
        if (!node) {
          try {
            node = parseCriteria(text);
          } catch (e) {
            throw new DataError(`Помилка в умові відбору «${text}»: ${(e as Error).message}`);
          }
          critCache.set(text, node);
        }
        let res: Value;
        try {
          res = evaluate(node, { implicit: values[p.index], field: (n) => fieldValue(rec, n, computed) });
        } catch (e) {
          if (e instanceof ExprError && /Невідоме поле/.test(e.message)) throw new DataError(e.message);
          res = null;
        }
        if (res === null || !toBool(res)) {
          ok = false;
          break;
        }
      }
      if (rowHas) {
        anyCriteria = true;
        if (ok) return true;
      }
    }
    return !anyCriteria;
  };

  const out: { rec: Rec; values: Value[] }[] = [];
  for (const rec of buildRecords(db, tables)) {
    const { values, computed } = evalRec(rec);
    if (passes(rec, values, computed)) out.push({ rec, values });
  }

  const sorts = plans.filter((p) => p.col.sort && p.kind !== 'star');
  if (sorts.length) {
    out.sort((a, b) => {
      for (const p of sorts) {
        const va = a.values[p.index];
        const vb = b.values[p.index];
        let c = 0;
        if (va === null && vb === null) c = 0;
        else if (va === null) c = -1;
        else if (vb === null) c = 1;
        else c = compare(va, vb);
        if (c) return p.col.sort === 'asc' ? c : -c;
      }
      return 0;
    });
  }

  return { plans, out };
}

/** Записи однієї таблиці, що відповідають розширеному фільтру (бланк з умовами й сортуванням). */
export function filterTableRows(db: Database, table: TableDef, columns: QbeColumn[]): Row[] {
  const q: QueryDef = { ...newQuery(''), tables: [{ tableId: table.id, x: 0, y: 0 }], columns: columns.map((c) => ({ ...c, tableId: c.tableId ?? table.id })) };
  if (!usedColumns(q).length) return table.rows;
  return execute(db, q, {}).out.map((x) => x.rec.get(table.id)!).filter(Boolean);
}

export function runQuery(db: Database, q: QueryDef, params: Record<string, Value> = {}): QueryResult {
  if (!q.tables.length && !usedColumns(q).length) return { columns: [], rows: [] };
  const { plans, out } = execute(db, q, params);
  if (!plans.some((p) => p.col.show)) throw new DataError('Запит повинен містити принаймні одне поле, що відображається.');

  // Вихідні стовпці; «*» розгортається в усі поля таблиці.
  const columns: ResultColumn[] = [];
  const getters: ((x: { rec: Rec; values: Value[] }) => CellValue)[] = [];
  const names = new Set<string>();
  const uniq = (n: string, table?: TableDef) => {
    let name = n;
    if (names.has(name.toLocaleLowerCase('uk')) && table) name = `${table.name}.${n}`;
    let i = 1;
    while (names.has(name.toLocaleLowerCase('uk'))) name = `${n}${i++}`;
    names.add(name.toLocaleLowerCase('uk'));
    return name;
  };
  for (const p of plans) {
    if (!p.col.show) continue;
    if (p.kind === 'star') {
      for (const f of p.table!.fields) {
        columns.push({ name: uniq(f.name, p.table), field: f });
        const tid = p.table!.id;
        getters.push((x) => x.rec.get(tid)?.[f.id] ?? null);
      }
    } else if (p.kind === 'field') {
      columns.push({ name: uniq(p.field!.caption || p.name, p.table), field: p.field });
      getters.push((x) => fromValue(x.values[p.index]));
    } else {
      columns.push({ name: uniq(p.name) });
      getters.push((x) => fromValue(x.values[p.index]));
    }
  }
  return { columns, rows: out.map((x) => getters.map((g) => g(x))) };
}

/* ---------------------- Текст SQL ---------------------- */

const sqlName = (n: string) => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) ? n : `[${n}]`);

/** Формує текст інструкції SQL, що відповідає бланку запиту (режим SQL). */
export function queryToSql(db: Database, q: QueryDef): string {
  const tables = q.tables.map((qt) => db.tables.find((t) => t.id === qt.tableId)).filter(Boolean) as TableDef[];
  const tname = (id?: string) => tables.find((t) => t.id === id)?.name;
  const ref = (c: QbeColumn) => {
    const f = c.field.trim();
    const tn = tname(c.tableId);
    if (f === '*') return tn ? `${sqlName(tn)}.*` : '*';
    const { alias, expr } = splitAlias(f);
    if (alias) return `${expr} AS ${sqlName(alias)}`;
    const bare = expr.replace(/^\[(.*)\]$/, '$1');
    return tn ? `${sqlName(tn)}.${sqlName(bare)}` : sqlName(bare);
  };
  const valueRef = (c: QbeColumn) => {
    const { alias, expr } = splitAlias(c.field);
    return alias ? expr : ref(c);
  };
  const cols = usedColumns(q);
  const select = cols.filter((c) => c.show).map(ref);

  // FROM з JOIN за зв'язками
  let from = '';
  const inc: TableDef[] = [];
  for (const t of tables) {
    if (!inc.length) {
      from = sqlName(t.name);
      inc.push(t);
      continue;
    }
    const rels = db.relationships.filter(
      (r) => (r.primaryTableId === t.id && inc.some((x) => x.id === r.foreignTableId)) || (r.foreignTableId === t.id && inc.some((x) => x.id === r.primaryTableId)),
    );
    if (!rels.length) {
      from += `, ${sqlName(t.name)}`;
    } else {
      const r = rels[0];
      const j = r.joinType ?? 1;
      const tPrimary = r.primaryTableId === t.id;
      const kind = j === 1 ? 'INNER JOIN' : (j === 2) === tPrimary ? 'RIGHT JOIN' : 'LEFT JOIN';
      const pt = db.tables.find((x) => x.id === r.primaryTableId)!;
      const ft = db.tables.find((x) => x.id === r.foreignTableId)!;
      const on = r.primaryFieldIds
        .map((pid, i) => {
          const pf = pt.fields.find((f) => f.id === pid)?.name ?? '?';
          const ff = ft.fields.find((f) => f.id === r.foreignFieldIds[i])?.name ?? '?';
          return `${sqlName(pt.name)}.${sqlName(pf)} = ${sqlName(ft.name)}.${sqlName(ff)}`;
        })
        .join(' AND ');
      from = `(${from} ${kind} ${sqlName(t.name)} ON ${on})`;
    }
    inc.push(t);
  }
  if (from.startsWith('(') && from.endsWith(')')) from = from.slice(1, -1);

  const rowsCount = Math.max(0, ...cols.map((c) => c.criteria.length));
  const ors: string[] = [];
  for (let r = 0; r < rowsCount; r++) {
    const ands = cols
      .filter((c) => c.criteria[r]?.trim() && c.field.trim() !== '*')
      .map((c) => {
        const cr = c.criteria[r].trim();
        const target = valueRef(c);
        return /^(=|<|>|between\b|like\b|схоже\b|in\b|is\b|not\b)/i.test(cr) ? `${target} ${cr}` : `${target} = ${cr}`;
      });
    if (ands.length) ors.push(ands.length > 1 ? `(${ands.join(' AND ')})` : ands[0]);
  }
  const order = cols.filter((c) => c.sort && c.field.trim() !== '*').map((c) => `${valueRef(c)}${c.sort === 'desc' ? ' DESC' : ''}`);

  let sql = `SELECT ${select.join(', ') || '*'}\nFROM ${from || '?'}`;
  if (ors.length) sql += `\nWHERE ${ors.join(' OR ')}`;
  if (order.length) sql += `\nORDER BY ${order.join(', ')}`;
  return sql + ';';
}

/** Перевірка запиту перед збереженням. */
export function validateQuery(q: QueryDef): void {
  for (const c of usedColumns(q)) {
    const { alias, expr } = splitAlias(c.field);
    if (alias) {
      try {
        parseExpression(expr);
      } catch (e) {
        throw new DataError(`Помилка у виразі «${c.field}»: ${(e as Error).message}`);
      }
    }
    for (const cr of c.criteria) {
      if (!cr.trim()) continue;
      try {
        parseCriteria(cr);
      } catch (e) {
        throw new DataError(`Помилка в умові відбору «${cr}»: ${(e as Error).message}`);
      }
    }
  }
}

/* ---------------------- Збереження запитів у базі ---------------------- */


export function saveQuery(db: Database, q: QueryDef): Database {
  const err = validateObjectName(q.name);
  if (err) throw new DataError(err);
  if (isNameTaken(db, q.name, q.id)) throw new DataError(`Об’єкт з ім’ям «${q.name}» уже існує.`);
  validateQuery(q);
  const saved: QueryDef = { ...q, name: q.name.trim(), modifiedAt: new Date().toISOString() };
  const exists = db.queries.some((x) => x.id === q.id);
  return {
    ...db,
    queries: exists ? db.queries.map((x) => (x.id === q.id ? saved : x)) : [...db.queries, saved],
    modifiedAt: saved.modifiedAt,
  };
}

export function deleteQuery(db: Database, id: string): Database {
  return { ...db, queries: db.queries.filter((q) => q.id !== id), modifiedAt: new Date().toISOString() };
}

export function renameQuery(db: Database, id: string, name: string): Database {
  const q = db.queries.find((x) => x.id === id);
  if (!q) throw new DataError('Запит не знайдено.');
  return saveQuery(db, { ...q, name });
}

export function duplicateQuery(db: Database, id: string, name: string): { db: Database; query: QueryDef } {
  const q = db.queries.find((x) => x.id === id);
  if (!q) throw new DataError('Запит не знайдено.');
  const copy: QueryDef = { ...structuredClone(q), id: newId('q'), name };
  return { db: saveQuery(db, copy), query: copy };
}
