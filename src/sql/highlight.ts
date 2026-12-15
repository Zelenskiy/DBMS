/** Розбиття тексту SQL (діалект Access) на фрагменти для підсвітки синтаксису. */
export type SqlTokenKind = 'keyword' | 'function' | 'name' | 'string' | 'number' | 'date' | 'comment' | 'operator' | 'punct' | 'text';

export interface SqlToken {
  kind: SqlTokenKind;
  text: string;
}

const KEYWORDS = new Set(
  (
    'SELECT DISTINCT DISTINCTROW TOP PERCENT FROM WHERE AND OR NOT XOR EQV IMP ORDER BY GROUP HAVING AS ASC DESC ' +
    'INNER LEFT RIGHT OUTER JOIN ON UNION ALL INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE ALTER DROP ' +
    'BETWEEN LIKE IN IS NULL TRUE FALSE PARAMETERS TRANSFORM PIVOT WITH OWNERACCESS OPTION MOD СХОЖЕ'
  ).split(' '),
);

const RULES: [SqlTokenKind, RegExp][] = [
  ['comment', /--[^\n]*/y],
  ['string', /"(?:[^"]|"")*"?|'(?:[^']|'')*'?/y],
  ['date', /#[^#\n]*#?/y],
  ['name', /\[[^\]\n]*\]?/y],
  ['number', /\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?/y],
  ['operator', /<>|<=|>=|[=<>+\-*/&^\\]/y],
  ['punct', /[(),;.!]/y],
  ['text', /\s+/y],
];

export function tokenizeSql(sql: string): SqlToken[] {
  const out: SqlToken[] = [];
  const push = (kind: SqlTokenKind, text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind === 'text') last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  outer: while (i < sql.length) {
    for (const [kind, re] of RULES) {
      re.lastIndex = i;
      const m = re.exec(sql);
      if (m && m[0]) {
        push(kind, m[0]);
        i += m[0].length;
        continue outer;
      }
    }
    const word = /[\p{L}_][\p{L}\p{N}_]*/uy;
    word.lastIndex = i;
    const w = word.exec(sql);
    if (w) {
      const text = w[0];
      const rest = sql.slice(i + text.length);
      if (KEYWORDS.has(text.toUpperCase())) push('keyword', text);
      else if (/^\s*\(/.test(rest)) push('function', text);
      else push('name', text);
      i += text.length;
      continue;
    }
    push('text', sql[i]);
    i++;
  }
  return out;
}
