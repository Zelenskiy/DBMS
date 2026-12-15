import { ExprError, tokenize, type Token } from './lexer';

/**
 * AST виразів у стилі Access. Використовується для правил перевірки полів,
 * а на наступних етапах — для умов відбору в запитах і обчислюваних полів.
 */
export type Node =
  | { kind: 'literal'; value: string | number | boolean | Date | null }
  | { kind: 'field'; name: string }
  /** Неявний операнд: значення поточного поля в правилі перевірки чи умові (">0"). */
  | { kind: 'implicit' }
  | { kind: 'unary'; op: '-' | 'not'; arg: Node }
  | { kind: 'binary'; op: string; left: Node; right: Node }
  | { kind: 'between'; arg: Node; low: Node; high: Node; negate: boolean }
  | { kind: 'like'; arg: Node; pattern: Node; negate: boolean }
  | { kind: 'in'; arg: Node; items: Node[]; negate: boolean }
  | { kind: 'isNull'; arg: Node; negate: boolean }
  | { kind: 'call'; name: string; args: Node[] };

const CMP_OPS = new Set(['=', '<>', '<', '>', '<=', '>=']);

/** Українські відповідники ключових слів, як в українській версії Access («Схоже» замість Like). */
const KW_ALIASES: Record<string, string> = { схоже: 'like' };

class Parser {
  private i = 0;
  constructor(
    private tokens: Token[],
    private allowImplicit: boolean,
  ) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.i + offset, this.tokens.length - 1)];
  }
  private next(): Token {
    return this.tokens[this.i++];
  }
  private isKw(word: string, offset = 0): boolean {
    const t = this.peek(offset);
    if (t.type !== 'ident' || t.bracketed) return false;
    const w = t.value.toLowerCase();
    return w === word || KW_ALIASES[w] === word;
  }
  private acceptKw(word: string): boolean {
    if (this.isKw(word)) {
      this.i++;
      return true;
    }
    return false;
  }
  private expectKw(word: string) {
    if (!this.acceptKw(word)) throw new ExprError(`Очікувалося «${word}»`, this.peek().pos);
  }

  parse(): Node {
    const node = this.parseOr();
    if (this.peek().type !== 'eof') {
      throw new ExprError(`Неочікуване «${this.peek().value}»`, this.peek().pos);
    }
    return node;
  }

  private parseOr(): Node {
    let left = this.parseAnd();
    while (this.isKw('or') || this.isKw('xor')) {
      const op = this.next().value.toLowerCase();
      left = { kind: 'binary', op, left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): Node {
    let left = this.parseNot();
    while (this.isKw('and')) {
      this.next();
      left = { kind: 'binary', op: 'and', left, right: this.parseNot() };
    }
    return left;
  }

  private parseNot(): Node {
    // "Not Like ..." / "Not In ..." / "Not Between ..." з неявним операндом
    if (this.isKw('not') && !this.startsPostfix(1)) {
      this.next();
      return { kind: 'unary', op: 'not', arg: this.parseNot() };
    }
    return this.parseComparison();
  }

  /** Чи починається з позиції offset постфіксна частина порівняння. */
  private startsPostfix(offset = 0): boolean {
    const t = this.peek(offset);
    if (t.type === 'op' && CMP_OPS.has(t.value)) return true;
    if (t.type !== 'ident' || t.bracketed) return false;
    const lw = t.value.toLowerCase();
    const w = KW_ALIASES[lw] ?? lw;
    if (w === 'between' || w === 'like' || w === 'in' || w === 'is') return true;
    if (w === 'not') return this.startsPostfix(offset + 1) && !this.isKw('not', offset + 1);
    return false;
  }

  private parseComparison(): Node {
    let left: Node;
    if (this.allowImplicit && this.startsPostfix()) {
      left = { kind: 'implicit' };
    } else {
      left = this.parseConcat();
    }
    for (;;) {
      const t = this.peek();
      if (t.type === 'op' && CMP_OPS.has(t.value)) {
        this.next();
        left = { kind: 'binary', op: t.value, left, right: this.parseConcat() };
        continue;
      }
      if (this.isKw('is')) {
        this.next();
        const negate = this.acceptKw('not');
        this.expectKw('null');
        left = { kind: 'isNull', arg: left, negate };
        continue;
      }
      let negate = false;
      if (this.isKw('not') && (this.isKw('like', 1) || this.isKw('in', 1) || this.isKw('between', 1))) {
        this.next();
        negate = true;
      }
      if (this.acceptKw('between')) {
        const low = this.parseConcat();
        this.expectKw('and');
        const high = this.parseConcat();
        left = { kind: 'between', arg: left, low, high, negate };
        continue;
      }
      if (this.acceptKw('like')) {
        left = { kind: 'like', arg: left, pattern: this.parseConcat(), negate };
        continue;
      }
      if (this.acceptKw('in')) {
        if (this.next().type !== 'lparen') throw new ExprError('Очікувалося «(» після In', t.pos);
        const items: Node[] = [];
        if (this.peek().type !== 'rparen') {
          do items.push(this.parseConcat());
          while (this.peek().type === 'comma' && this.next());
        }
        if (this.next().type !== 'rparen') throw new ExprError('Очікувалося «)»', this.peek().pos);
        left = { kind: 'in', arg: left, items, negate };
        continue;
      }
      return left;
    }
  }

  private parseConcat(): Node {
    let left = this.parseAdditive();
    while (this.peek().type === 'op' && this.peek().value === '&') {
      this.next();
      left = { kind: 'binary', op: '&', left, right: this.parseAdditive() };
    }
    return left;
  }

  private parseAdditive(): Node {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseMultiplicative() };
    }
    return left;
  }

  private parseMultiplicative(): Node {
    let left = this.parsePower();
    for (;;) {
      const t = this.peek();
      if (t.type === 'op' && (t.value === '*' || t.value === '/' || t.value === '\\')) {
        this.next();
        left = { kind: 'binary', op: t.value, left, right: this.parsePower() };
      } else if (this.isKw('mod')) {
        this.next();
        left = { kind: 'binary', op: 'mod', left, right: this.parsePower() };
      } else return left;
    }
  }

  private parsePower(): Node {
    const base = this.parseUnary();
    if (this.peek().type === 'op' && this.peek().value === '^') {
      this.next();
      return { kind: 'binary', op: '^', left: base, right: this.parsePower() };
    }
    return base;
  }

  private parseUnary(): Node {
    const t = this.peek();
    if (t.type === 'op' && (t.value === '-' || t.value === '+')) {
      this.next();
      const arg = this.parseUnary();
      return t.value === '-' ? { kind: 'unary', op: '-', arg } : arg;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Node {
    const t = this.next();
    switch (t.type) {
      case 'number':
        return { kind: 'literal', value: Number(t.value) };
      case 'string':
        return { kind: 'literal', value: t.value };
      case 'date': {
        const d = parseDateLiteral(t.value);
        if (!d) throw new ExprError(`Некоректна дата #${t.value}#`, t.pos);
        return { kind: 'literal', value: d };
      }
      case 'lparen': {
        const inner = this.parseOr();
        if (this.next().type !== 'rparen') throw new ExprError('Очікувалося «)»', t.pos);
        return inner;
      }
      case 'ident': {
        if (!t.bracketed) {
          const w = t.value.toLowerCase();
          if (w === 'null') return { kind: 'literal', value: null };
          if (w === 'true' || w === 'yes' || w === 'on') return { kind: 'literal', value: true };
          if (w === 'false' || w === 'no' || w === 'off') return { kind: 'literal', value: false };
          if (this.peek().type === 'lparen') {
            this.next();
            const args: Node[] = [];
            if (this.peek().type !== 'rparen') {
              do args.push(this.parseOr());
              while (this.peek().type === 'comma' && this.next());
            }
            if (this.next().type !== 'rparen') throw new ExprError('Очікувалося «)»', t.pos);
            return { kind: 'call', name: w, args };
          }
        }
        let name = t.value;
        while (this.peek().type === 'op' && this.peek().value === '.' && this.peek(1).type === 'ident') {
          this.next();
          name += '.' + this.next().value;
        }
        return { kind: 'field', name };
      }
      case 'eof':
        throw new ExprError('Вираз неповний', t.pos);
      default:
        throw new ExprError(`Неочікуване «${t.value}»`, t.pos);
    }
  }
}

/** Розбирає дату з літерала #...#: ISO (2024-01-31), дд.мм.рррр або мм/дд/рррр (як в Access). */
export function parseDateLiteral(text: string): Date | null {
  const s = text.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) return mkDate(+m[1], +m[2], +m[3], m[4], m[5], m[6]);
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) return mkDate(+m[3], +m[2], +m[1], m[4], m[5], m[6]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) return mkDate(+m[3], +m[1], +m[2], m[4], m[5], m[6]);
  return null;
}

function mkDate(y: number, mo: number, d: number, h?: string, mi?: string, se?: string): Date | null {
  const date = new Date(y, mo - 1, d, Number(h ?? 0), Number(mi ?? 0), Number(se ?? 0));
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}

/** Розбирає звичайний вираз (обчислюване поле, значення за замовчуванням). */
export function parseExpression(src: string): Node {
  return new Parser(tokenize(src), false).parse();
}

/**
 * Розбирає умову з неявним операндом, як у правилі перевірки чи рядку «Умова» запиту:
 * ">0", "Between 1 And 10", "Like 'A*'", "Is Not Null", або просто "5" (означає "= 5").
 */
export function parseCriteria(src: string): Node {
  const node = new Parser(tokenize(src), true).parse();
  return isPredicate(node) ? node : { kind: 'binary', op: '=', left: { kind: 'implicit' }, right: node };
}

function isPredicate(node: Node): boolean {
  switch (node.kind) {
    case 'between':
    case 'like':
    case 'in':
    case 'isNull':
      return true;
    case 'unary':
      return node.op === 'not';
    case 'binary':
      return CMP_OPS.has(node.op) || node.op === 'and' || node.op === 'or' || node.op === 'xor';
    case 'call':
    case 'field':
      // як в Access: одиночне значення, поле, параметр чи функція в умові означають «= значення»
      return false;
    default:
      return false;
  }
}

/** Імена всіх полів (і параметрів), на які посилається вираз. */
export function collectFieldRefs(node: Node, out: string[] = []): string[] {
  switch (node.kind) {
    case 'field':
      if (!out.includes(node.name)) out.push(node.name);
      break;
    case 'unary':
      collectFieldRefs(node.arg, out);
      break;
    case 'binary':
      collectFieldRefs(node.left, out);
      collectFieldRefs(node.right, out);
      break;
    case 'between':
      [node.arg, node.low, node.high].forEach((n) => collectFieldRefs(n, out));
      break;
    case 'like':
      collectFieldRefs(node.arg, out);
      collectFieldRefs(node.pattern, out);
      break;
    case 'in':
      [node.arg, ...node.items].forEach((n) => collectFieldRefs(n, out));
      break;
    case 'isNull':
      collectFieldRefs(node.arg, out);
      break;
    case 'call':
      node.args.forEach((n) => collectFieldRefs(n, out));
      break;
  }
  return out;
}
