import { ExprError } from './lexer';
import { parseDateLiteral, type Node } from './parser';

export type Value = string | number | boolean | Date | null;

export interface EvalContext {
  /** Значення неявного операнда (поточного поля). */
  implicit?: Value;
  /** Повертає значення поля за назвою; undefined — поле не знайдено. */
  field?: (name: string) => Value | undefined;
  /** Додаткові функції (наприклад, агрегатні Sum/Count у звітах); undefined — функцію не оброблено. */
  call?: (name: string, args: Node[], ctx: EvalContext) => Value | undefined;
}

/** Обчислює вираз за правилами Access, включно з тризначною логікою для Null. */
export function evaluate(node: Node, ctx: EvalContext = {}): Value {
  switch (node.kind) {
    case 'literal':
      return node.value;
    case 'implicit':
      return ctx.implicit ?? null;
    case 'field': {
      const v = ctx.field?.(node.name);
      if (v === undefined) throw new ExprError(`Невідоме поле [${node.name}]`);
      return v;
    }
    case 'unary': {
      const v = evaluate(node.arg, ctx);
      if (v === null) return null;
      if (node.op === '-') return -toNumber(v);
      return !toBool(v);
    }
    case 'binary':
      return evalBinary(node.op, node.left, node.right, ctx);
    case 'between': {
      const v = evaluate(node.arg, ctx);
      const lo = evaluate(node.low, ctx);
      const hi = evaluate(node.high, ctx);
      if (v === null || lo === null || hi === null) return null;
      const r = compare(v, lo) >= 0 && compare(v, hi) <= 0;
      return node.negate ? !r : r;
    }
    case 'like': {
      const v = evaluate(node.arg, ctx);
      const p = evaluate(node.pattern, ctx);
      if (v === null || p === null) return null;
      const r = likeToRegExp(toStr(p)).test(toStr(v));
      return node.negate ? !r : r;
    }
    case 'in': {
      const v = evaluate(node.arg, ctx);
      if (v === null) return null;
      const r = node.items.some((it) => {
        const x = evaluate(it, ctx);
        return x !== null && compare(v, x) === 0;
      });
      return node.negate ? !r : r;
    }
    case 'isNull': {
      const v = evaluate(node.arg, ctx);
      const r = v === null || v === '';
      return node.negate ? !r : r;
    }
    case 'call':
      return callFunction(node.name, node.args, ctx);
  }
}

function evalBinary(op: string, ln: Node, rn: Node, ctx: EvalContext): Value {
  if (op === 'and' || op === 'or' || op === 'xor') {
    const l = evaluate(ln, ctx);
    const r = evaluate(rn, ctx);
    const lb = l === null ? null : toBool(l);
    const rb = r === null ? null : toBool(r);
    if (op === 'and') {
      if (lb === false || rb === false) return false;
      if (lb === null || rb === null) return null;
      return true;
    }
    if (op === 'or') {
      if (lb === true || rb === true) return true;
      if (lb === null || rb === null) return null;
      return false;
    }
    if (lb === null || rb === null) return null;
    return lb !== rb;
  }
  const l = evaluate(ln, ctx);
  const r = evaluate(rn, ctx);
  if (op === '&') return toStr(l) + toStr(r);
  if (l === null || r === null) return null;
  switch (op) {
    case '=':
      return compare(l, r) === 0;
    case '<>':
      return compare(l, r) !== 0;
    case '<':
      return compare(l, r) < 0;
    case '>':
      return compare(l, r) > 0;
    case '<=':
      return compare(l, r) <= 0;
    case '>=':
      return compare(l, r) >= 0;
    case '+':
      if (typeof l === 'string' && typeof r === 'string') return l + r;
      if (l instanceof Date) return addDays(l, toNumber(r));
      return toNumber(l) + toNumber(r);
    case '-':
      if (l instanceof Date && r instanceof Date) return (l.getTime() - r.getTime()) / 86400000;
      if (l instanceof Date) return addDays(l, -toNumber(r));
      return toNumber(l) - toNumber(r);
    case '*':
      return toNumber(l) * toNumber(r);
    case '/': {
      const d = toNumber(r);
      if (d === 0) throw new ExprError('Ділення на нуль');
      return toNumber(l) / d;
    }
    case '\\': {
      const d = Math.round(toNumber(r));
      if (d === 0) throw new ExprError('Ділення на нуль');
      return Math.trunc(Math.round(toNumber(l)) / d);
    }
    case 'mod': {
      const d = Math.round(toNumber(r));
      if (d === 0) throw new ExprError('Ділення на нуль');
      return Math.round(toNumber(l)) % d;
    }
    case '^':
      return Math.pow(toNumber(l), toNumber(r));
  }
  throw new ExprError(`Невідомий оператор ${op}`);
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86400000);
}

export function toNumber(v: Value): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? -1 : 0; // як в Access: True = -1
  if (v instanceof Date) return v.getTime();
  if (v === null) return 0;
  const n = Number(v.trim().replace(',', '.'));
  if (v.trim() === '' || Number.isNaN(n)) throw new ExprError(`«${v}» не є числом`);
  return n;
}

export function toBool(v: Value): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null) return false;
  if (v instanceof Date) return true;
  const s = v.trim().toLowerCase();
  if (['true', 'yes', 'on', 'так', 'істина'].includes(s)) return true;
  if (['false', 'no', 'off', 'ні', 'хибність', '0', ''].includes(s)) return false;
  return toNumber(v) !== 0;
}

export function toStr(v: Value): string {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/** Порівняння як в Access: рядки без урахування регістру, автоприведення чисел і дат. */
export function compare(a: Exclude<Value, null>, b: Exclude<Value, null>): number {
  if (a instanceof Date || b instanceof Date) {
    const da = a instanceof Date ? a : coerceDate(a);
    const db = b instanceof Date ? b : coerceDate(b);
    if (da && db) return Math.sign(da.getTime() - db.getTime());
  }
  if (typeof a === 'number' || typeof b === 'number' || typeof a === 'boolean' || typeof b === 'boolean') {
    try {
      return Math.sign(toNumber(a) - toNumber(b));
    } catch {
      /* порівнюємо як рядки */
    }
  }
  return toStr(a).localeCompare(toStr(b), 'uk', { sensitivity: 'accent' });
}

function coerceDate(v: Value): Date | null {
  if (v instanceof Date) return v;
  if (typeof v === 'string') {
    const d = parseDateLiteral(v);
    if (d) return d;
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t);
  }
  return null;
}

/** Шаблон Like в стилі Access: * ? # [abc] [!abc] [a-z]. */
export function likeToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') re += '[\\s\\S]*';
    else if (c === '?') re += '[\\s\\S]';
    else if (c === '#') re += '[0-9]';
    else if (c === '[') {
      const end = pattern.indexOf(']', i + 1);
      if (end < 0) {
        re += '\\[';
        continue;
      }
      let body = pattern.slice(i + 1, end);
      const neg = body.startsWith('!');
      if (neg) body = body.slice(1);
      re += '[' + (neg ? '^' : '') + body.replace(/[\\\]^]/g, '\\$&') + ']';
      i = end;
    } else re += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', 'iu');
}

function callFunction(name: string, argNodes: Node[], ctx: EvalContext): Value {
  if (ctx.call) {
    const r = ctx.call(name, argNodes, ctx);
    if (r !== undefined) return r;
  }
  // IIf обчислює лише потрібну гілку
  if (name === 'iif') {
    if (argNodes.length !== 3) throw new ExprError('IIf потребує 3 аргументи');
    const c = evaluate(argNodes[0], ctx);
    return evaluate(c !== null && toBool(c) ? argNodes[1] : argNodes[2], ctx);
  }
  const args = argNodes.map((a) => evaluate(a, ctx));
  const a0 = args[0] ?? null;
  const need = (n: number) => {
    if (args.length < n) throw new ExprError(`Функція ${name} потребує ${n} аргумент(и)`);
  };
  switch (name) {
    case 'nz':
      return a0 === null ? (args[1] ?? '') : a0;
    case 'len':
      return a0 === null ? null : toStr(a0).length;
    case 'left':
      need(2);
      return a0 === null ? null : toStr(a0).slice(0, toNumber(args[1]));
    case 'right': {
      need(2);
      if (a0 === null) return null;
      const s = toStr(a0);
      const n = toNumber(args[1]);
      return n <= 0 ? '' : s.slice(-n);
    }
    case 'mid': {
      need(2);
      if (a0 === null) return null;
      const start = toNumber(args[1]) - 1;
      return args.length > 2 ? toStr(a0).substr(start, toNumber(args[2])) : toStr(a0).slice(start);
    }
    case 'ucase':
      return a0 === null ? null : toStr(a0).toUpperCase();
    case 'lcase':
      return a0 === null ? null : toStr(a0).toLowerCase();
    case 'trim':
      return a0 === null ? null : toStr(a0).trim();
    case 'ltrim':
      return a0 === null ? null : toStr(a0).trimStart();
    case 'rtrim':
      return a0 === null ? null : toStr(a0).trimEnd();
    case 'instr':
      need(2);
      return a0 === null ? null : toStr(a0).toLowerCase().indexOf(toStr(args[1]).toLowerCase()) + 1;
    case 'abs':
      return a0 === null ? null : Math.abs(toNumber(a0));
    case 'int':
      return a0 === null ? null : Math.floor(toNumber(a0));
    case 'fix':
      return a0 === null ? null : Math.trunc(toNumber(a0));
    case 'round': {
      if (a0 === null) return null;
      const p = Math.pow(10, args[1] == null ? 0 : toNumber(args[1]));
      return Math.round(toNumber(a0) * p) / p;
    }
    case 'val': {
      if (a0 === null) return 0;
      const m = /^\s*[-+]?\d*[.,]?\d+/.exec(toStr(a0));
      return m ? Number(m[0].replace(',', '.')) : 0;
    }
    case 'str':
    case 'cstr':
      return a0 === null ? null : toStr(a0);
    case 'cint':
    case 'clng':
      return a0 === null ? null : Math.round(toNumber(a0));
    case 'cdbl':
    case 'ccur':
    case 'csng':
      return a0 === null ? null : toNumber(a0);
    case 'cbool':
      return a0 === null ? null : toBool(a0);
    case 'cdate':
      return a0 === null ? null : coerceDate(a0);
    case 'isnull':
      return a0 === null;
    case 'isnumeric':
      if (a0 === null) return false;
      try {
        toNumber(a0);
        return true;
      } catch {
        return false;
      }
    case 'date': {
      const d = new Date();
      return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    case 'now':
      return new Date();
    case 'time': {
      const d = new Date();
      return new Date(1899, 11, 30, d.getHours(), d.getMinutes(), d.getSeconds());
    }
    case 'year':
    case 'month':
    case 'day':
    case 'weekday':
    case 'hour':
    case 'minute':
    case 'second': {
      if (a0 === null) return null;
      const d = coerceDate(a0);
      if (!d) throw new ExprError(`${name}: аргумент не є датою`);
      return {
        year: d.getFullYear(),
        month: d.getMonth() + 1,
        day: d.getDate(),
        weekday: d.getDay() + 1,
        hour: d.getHours(),
        minute: d.getMinutes(),
        second: d.getSeconds(),
      }[name];
    }
    case 'format':
      return a0 === null ? null : formatFn(a0, args[1] == null ? '' : toStr(args[1]));
    case 'dateserial':
      need(3);
      return new Date(toNumber(args[0]), toNumber(args[1]) - 1, toNumber(args[2]));
  }
  throw new ExprError(`Невідома функція ${name}()`);
}

/** Спрощена функція Format(): іменовані формати Access та прості шаблони дати й числа. */
function formatFn(v: Exclude<Value, null>, fmt: string): string {
  const f = fmt.trim().toLowerCase();
  const LOC = 'uk-UA';
  const d = v instanceof Date ? v : null;
  if (d) {
    if (f === 'short date' || f === 'короткий формат дати') return d.toLocaleDateString(LOC, { day: '2-digit', month: '2-digit', year: 'numeric' });
    if (f === 'long date' || f === 'довгий формат дати') return d.toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (f === 'medium date') return d.toLocaleDateString(LOC, { day: '2-digit', month: 'short', year: '2-digit' });
    if (f === 'short time') return d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' });
    if (f === 'long time') return d.toLocaleTimeString(LOC);
    if (f === 'general date' || f === '') return d.toLocaleString(LOC);
    const p = (n: number, w = 2) => String(n).padStart(w, '0');
    return fmt.replace(/yyyy|yy|mmmm|mm|m|dd|d|hh|h|nn|ss/gi, (t) => {
      switch (t.toLowerCase()) {
        case 'yyyy':
          return String(d.getFullYear());
        case 'yy':
          return p(d.getFullYear() % 100);
        case 'mmmm':
          return d.toLocaleDateString(LOC, { month: 'long' });
        case 'mm':
          return p(d.getMonth() + 1);
        case 'm':
          return String(d.getMonth() + 1);
        case 'dd':
          return p(d.getDate());
        case 'd':
          return String(d.getDate());
        case 'hh':
          return p(d.getHours());
        case 'h':
          return String(d.getHours());
        case 'nn':
          return p(d.getMinutes());
        case 'ss':
          return p(d.getSeconds());
      }
      return t;
    });
  }
  if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v.replace(',', '.'))))) {
    const n = typeof v === 'number' ? v : Number(v.replace(',', '.'));
    if (f === 'currency') return n.toLocaleString(LOC, { style: 'currency', currency: 'UAH' });
    if (f === 'fixed') return n.toLocaleString(LOC, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (f === 'standard') return n.toLocaleString(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (f === 'percent') return (n * 100).toLocaleString(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
    const m = /^[#0]*[.,]?(0*)$/.exec(fmt.trim());
    if (m && fmt.trim()) return n.toLocaleString(LOC, { useGrouping: false, minimumFractionDigits: m[1].length, maximumFractionDigits: m[1].length });
    return String(n).replace('.', ',');
  }
  return toStr(v);
}
