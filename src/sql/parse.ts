/**
 * Перетворення інструкції SQL (SELECT діалекту Access) на бланк запиту QBE,
 * щоб зміни, зроблені в режимі SQL, з'являлися в конструкторі й під час виконання.
 * З'єднання таблиць, як і в конструкторі, визначаються зв'язками бази.
 */
import { DataError } from '../data/errors';
import { newColumn } from '../data/query';
import type { Database, QbeColumn, QueryDef, QueryTable, TableDef } from '../data/types';
import { tokenizeSql, type SqlToken } from './highlight';

interface Tok extends SqlToken {
  start: number;
  end: number;
  upper: string;
}

const lower = (s: string) => s.trim().toLocaleLowerCase('uk');
const unbracket = (s: string) => s.replace(/^\[(.*)\]$/s, '$1');

function lex(sql: string): Tok[] {
  const out: Tok[] = [];
  let pos = 0;
  for (const t of tokenizeSql(sql)) {
    const start = pos;
    pos += t.text.length;
    if (t.kind === 'text' && !t.text.trim()) continue;
    if (t.kind === 'comment') continue;
    out.push({ ...t, start, end: pos, upper: t.text.toUpperCase() });
  }
  return out;
}

const isKw = (t: Tok | undefined, ...words: string[]) => !!t && t.kind === 'keyword' && words.includes(t.upper);
const isPunct = (t: Tok | undefined, p: string) => !!t && t.kind === 'punct' && t.text === p;

/** Розбиває послідовність лексем на частини за роздільником на верхньому рівні дужок. */
function splitTop(toks: Tok[], isSep: (t: Tok, i: number, part: Tok[]) => boolean): Tok[][] {
  const parts: Tok[][] = [[]];
  let depth = 0;
  toks.forEach((t, i) => {
    if (isPunct(t, '(')) depth++;
    if (isPunct(t, ')')) depth--;
    const cur = parts[parts.length - 1];
    if (depth === 0 && isSep(t, i, cur)) parts.push([]);
    else cur.push(t);
  });
  return parts;
}

/** Знімає зовнішні дужки, що охоплюють увесь вираз. */
function stripParens(toks: Tok[]): Tok[] {
  while (toks.length >= 2 && isPunct(toks[0], '(') && isPunct(toks[toks.length - 1], ')')) {
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < toks.length; i++) {
      if (isPunct(toks[i], '(')) depth++;
      if (isPunct(toks[i], ')')) depth--;
      if (depth === 0 && i < toks.length - 1) {
        wraps = false;
        break;
      }
    }
    if (!wraps) break;
    toks = toks.slice(1, -1);
  }
  return toks;
}

export function sqlToQuery(db: Database, sql: string, base: QueryDef): QueryDef {
  const src = sql.replace(/;\s*$/, '');
  const toks = lex(src);
  const text = (ts: Tok[]) => (ts.length ? src.slice(ts[0].start, ts[ts.length - 1].end).trim() : '');
  if (!toks.length) throw new DataError('Інструкція SQL порожня.');
  if (!isKw(toks[0], 'SELECT')) throw new DataError('Підтримуються лише запити на вибірку: інструкція має починатися з SELECT.');
  for (const t of toks) if (isPunct(t, ';') && t !== toks[toks.length - 1]) throw new DataError('Символи після кінця інструкції SQL (;).');

  // Пропозиції верхнього рівня
  const clauses: Record<string, Tok[]> = {};
  let current = '';
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isPunct(t, '(')) depth++;
    if (isPunct(t, ')')) depth--;
    if (depth === 0 && t.kind === 'keyword') {
      let name = '';
      if (['SELECT', 'FROM', 'WHERE', 'HAVING'].includes(t.upper)) name = t.upper;
      else if ((t.upper === 'ORDER' || t.upper === 'GROUP') && isKw(toks[i + 1], 'BY')) {
        name = `${t.upper} BY`;
        i++;
      }
      if (name) {
        if (clauses[name]) throw new DataError(`Пропозиція ${name} трапляється двічі.`);
        if (name === 'GROUP BY' || name === 'HAVING') throw new DataError('Групування (GROUP BY, HAVING) поки не підтримується.');
        clauses[name] = [];
        current = name;
        continue;
      }
    }
    if (current) clauses[current].push(t);
  }
  if (!clauses.FROM?.length) throw new DataError('Пропущено пропозицію FROM з іменами таблиць.');

  // FROM: таблиці
  const findTable = (name: string) => db.tables.find((t) => lower(t.name) === lower(unbracket(name)));
  const tables: TableDef[] = [];
  const from = clauses.FROM;
  from.forEach((t, i) => {
    if (t.kind !== 'name') return;
    if (isPunct(from[i - 1], '.') || isPunct(from[i - 1], '!') || isPunct(from[i + 1], '.') || isPunct(from[i + 1], '!')) return;
    const table = findTable(t.text);
    if (table) {
      if (!tables.includes(table)) tables.push(table);
      return;
    }
    const usedAsField = db.tables.some((x) => x.fields.some((f) => lower(f.name) === lower(unbracket(t.text))));
    if (!usedAsField) throw new DataError(`Таблицю «${unbracket(t.text)}» не знайдено.`);
  });
  if (!tables.length) throw new DataError('У пропозиції FROM не знайдено жодної таблиці.');

  const columns: QbeColumn[] = [];
  let exprN = 0;

  /** Розпізнає посилання на поле: Поле, [Поле], Таблиця.Поле, [Таблиця].[Поле]. */
  const fieldRef = (ts: Tok[]): { table: TableDef; field: string } | null => {
    if (ts.length === 1 && ts[0].kind === 'name') {
      const n = lower(unbracket(ts[0].text));
      for (const t of tables) {
        const f = t.fields.find((x) => lower(x.name) === n);
        if (f) return { table: t, field: f.name };
      }
      return null;
    }
    if (ts.length === 3 && ts[0].kind === 'name' && (isPunct(ts[1], '.') || isPunct(ts[1], '!')) && ts[2].kind === 'name') {
      const t = tables.find((x) => lower(x.name) === lower(unbracket(ts[0].text)));
      const f = t?.fields.find((x) => lower(x.name) === lower(unbracket(ts[2].text)));
      if (t && f) return { table: t, field: f.name };
      if (!t) throw new DataError(`Таблиці «${unbracket(ts[0].text)}» немає в пропозиції FROM.`);
      throw new DataError(`Поля «${unbracket(ts[2].text)}» немає в таблиці «${t.name}».`);
    }
    return null;
  };

  /** Знаходить стовпець бланку для поля чи псевдоніма або додає прихований. */
  const columnFor = (ts: Tok[]): QbeColumn => {
    const ref = fieldRef(ts);
    if (ref) {
      const c = columns.find((x) => x.tableId === ref.table.id && lower(x.field) === lower(ref.field));
      if (c) return c;
      const nc = newColumn({ tableId: ref.table.id, field: ref.field, show: false });
      columns.push(nc);
      return nc;
    }
    if (ts.length === 1 && ts[0].kind === 'name') {
      const alias = lower(unbracket(ts[0].text));
      const c = columns.find((x) => {
        const m = /^\s*([^:[\]"']+?)\s*:/.exec(x.field);
        return m && lower(m[1]) === alias;
      });
      if (c) return c;
    }
    const nc = newColumn({ field: `Вираз${++exprN}: ${text(ts)}`, show: false });
    columns.push(nc);
    return nc;
  };

  // SELECT
  const sel = clauses.SELECT ?? [];
  if (isKw(sel[0], 'DISTINCT', 'DISTINCTROW', 'TOP')) throw new DataError(`${sel[0].upper} поки не підтримується.`);
  if (!sel.length) throw new DataError('Після SELECT потрібно вказати поля.');
  for (const item of splitTop(sel, (t) => isPunct(t, ','))) {
    if (!item.length) throw new DataError('Зайва кома в списку полів SELECT.');
    let expr = item;
    let alias: string | null = null;
    const asIdx = item.findIndex((t, i) => isKw(t, 'AS') && i === item.length - 2);
    if (asIdx > 0) {
      alias = unbracket(item[asIdx + 1].text);
      expr = item.slice(0, asIdx);
    }
    if (expr.length === 1 && expr[0].text === '*') {
      columns.push(newColumn({ tableId: tables[0].id, field: '*' }));
      continue;
    }
    if (expr.length === 3 && expr[2].text === '*') {
      const t = findTable(expr[0].text);
      if (!t || !tables.includes(t)) throw new DataError(`Таблиці «${unbracket(expr[0].text)}» немає в пропозиції FROM.`);
      columns.push(newColumn({ tableId: t.id, field: '*' }));
      continue;
    }
    const ref = fieldRef(expr);
    if (ref && !alias) {
      columns.push(newColumn({ tableId: ref.table.id, field: ref.field }));
      continue;
    }
    if (!ref && expr.length === 1 && expr[0].kind === 'name') {
      throw new DataError(`Поле «${unbracket(expr[0].text)}» не знайдено в таблицях запиту.`);
    }
    columns.push(newColumn({ tableId: ref?.table.id, field: `${alias ?? `Вираз${++exprN}`}: ${text(expr)}` }));
  }

  // WHERE: «або» — окремі рядки умов, «і» — умови в одному рядку
  if (clauses.WHERE) {
    if (!clauses.WHERE.length) throw new DataError('Після WHERE потрібно вказати умову.');
    const rows = splitTop(stripParens(clauses.WHERE), (t) => isKw(t, 'OR'));
    rows.forEach((rowToks, r) => {
      const conj = splitTop(stripParens(rowToks), (t, _i, part) => {
        if (!isKw(t, 'AND')) return false;
        // And всередині Between … And …
        const b = part.findIndex((x) => isKw(x, 'BETWEEN'));
        return b < 0 || part.slice(b + 1).some((x) => isKw(x, 'AND'));
      });
      for (const c of conj) {
        const cond = stripParens(c);
        if (!cond.length) throw new DataError('Порожня умова в пропозиції WHERE.');
        const opIdx = cond.findIndex((t) => t.kind === 'operator' && ['=', '<>', '<', '>', '<=', '>='].includes(t.text) || isKw(t, 'BETWEEN', 'LIKE', 'СХОЖЕ', 'IN', 'IS', 'NOT'));
        let col: QbeColumn;
        let crit: string;
        if (opIdx > 0 && opIdx <= 3 && (fieldRef(cond.slice(0, opIdx)) || opIdx === 1)) {
          col = columnFor(cond.slice(0, opIdx));
          const rest = cond.slice(opIdx);
          crit = rest[0].text === '=' ? text(rest.slice(1)) : text(rest);
          if (!crit) throw new DataError(`Неповна умова «${text(cond)}».`);
        } else {
          col = newColumn({ field: `Вираз${++exprN}: ${text(cond)}`, show: false });
          columns.push(col);
          crit = '<> False';
        }
        while (col.criteria.length <= r) col.criteria.push('');
        col.criteria[r] = col.criteria[r] ? `${col.criteria[r]} And ${crit}` : crit;
      }
    });
  }

  // ORDER BY
  if (clauses['ORDER BY']) {
    let lastSorted = -1;
    for (const item of splitTop(clauses['ORDER BY'], (t) => isPunct(t, ','))) {
      if (!item.length) throw new DataError('Зайва кома в ORDER BY.');
      let dir: 'asc' | 'desc' = 'asc';
      let ts = item;
      if (isKw(ts[ts.length - 1], 'ASC', 'DESC')) {
        dir = ts[ts.length - 1].upper === 'DESC' ? 'desc' : 'asc';
        ts = ts.slice(0, -1);
      }
      const col = columnFor(ts);
      if (col.sort || columns.indexOf(col) < lastSorted) {
        // порядок сортування в бланку — зліва направо, тож потрібна прихована копія поля праворуч
        const copy = newColumn({ tableId: col.tableId, field: col.field, show: false, sort: dir });
        columns.push(copy);
        lastSorted = columns.length - 1;
      } else {
        col.sort = dir;
        lastSorted = columns.indexOf(col);
      }
    }
  }

  // Розташування таблиць у верхній частині конструктора зберігається
  const qtables: QueryTable[] = tables.map((t, i) => base.tables.find((x) => x.tableId === t.id) ?? { tableId: t.id, x: 20 + i * 200, y: 20 });
  return { ...base, tables: qtables, columns };
}
