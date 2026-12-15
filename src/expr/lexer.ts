export type TokenType = 'number' | 'string' | 'date' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eof';

export interface Token {
  type: TokenType;
  value: string;
  pos: number;
  /** Ідентифікатор у квадратних дужках ([Назва поля]) ніколи не є ключовим словом. */
  bracketed?: boolean;
}

export class ExprError extends Error {
  constructor(
    message: string,
    public pos = -1,
  ) {
    super(message);
  }
}

const OPS = ['<=', '>=', '<>', '=', '<', '>', '+', '-', '*', '/', '\\', '&', '^'];

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const start = i;
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      while (i < src.length && /[0-9.]/.test(src[i])) i++;
      if (/[eE]/.test(src[i] ?? '') && /[-+0-9]/.test(src[i + 1] ?? '')) {
        i += 2;
        while (i < src.length && /[0-9]/.test(src[i])) i++;
      }
      tokens.push({ type: 'number', value: src.slice(start, i), pos: start });
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let s = '';
      for (;;) {
        if (i >= src.length) throw new ExprError('Незакритий рядок', start);
        if (src[i] === quote) {
          if (src[i + 1] === quote) {
            s += quote;
            i += 2;
            continue;
          }
          i++;
          break;
        }
        s += src[i++];
      }
      tokens.push({ type: 'string', value: s, pos: start });
      continue;
    }
    if (ch === '#') {
      const end = src.indexOf('#', i + 1);
      if (end < 0) throw new ExprError('Незакрита дата (#...#)', start);
      tokens.push({ type: 'date', value: src.slice(i + 1, end).trim(), pos: start });
      i = end + 1;
      continue;
    }
    if (ch === '[') {
      const end = src.indexOf(']', i + 1);
      if (end < 0) throw new ExprError('Незакрита дужка ]', start);
      tokens.push({ type: 'ident', value: src.slice(i + 1, end), pos: start, bracketed: true });
      i = end + 1;
      continue;
    }
    if (/[\p{L}_]/u.test(ch)) {
      while (i < src.length && /[\p{L}\p{N}_]/u.test(src[i])) i++;
      tokens.push({ type: 'ident', value: src.slice(start, i), pos: start });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos: i++ });
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos: i++ });
      continue;
    }
    if (ch === '.' || ch === '!') {
      // роздільник у кваліфікованому імені: [Таблиця].[Поле] або Таблиця!Поле
      tokens.push({ type: 'op', value: '.', pos: i++ });
      continue;
    }
    if (ch === ',' || ch === ';') {
      tokens.push({ type: 'comma', value: ch, pos: i++ });
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      tokens.push({ type: 'op', value: op, pos: i });
      i += op.length;
      continue;
    }
    throw new ExprError(`Неочікуваний символ «${ch}»`, i);
  }
  tokens.push({ type: 'eof', value: '', pos: src.length });
  return tokens;
}
