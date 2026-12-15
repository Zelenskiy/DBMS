import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { parseCriteria, parseExpression } from './parser';

const crit = (rule: string, v: unknown) => evaluate(parseCriteria(rule), { implicit: v as never });
const ex = (src: string, fields: Record<string, unknown> = {}) =>
  evaluate(parseExpression(src), { field: (n) => fields[n] as never });

describe('criteria with implicit operand', () => {
  it('comparisons', () => {
    expect(crit('>0', 5)).toBe(true);
    expect(crit('>0', -1)).toBe(false);
    expect(crit('>0', null)).toBe(null);
    expect(crit('<>""', 'a')).toBe(true);
    expect(crit('5', 5)).toBe(true);
    expect(crit('"abc"', 'ABC')).toBe(true);
  });
  it('between / and / or', () => {
    expect(crit('Between 1 And 10', 10)).toBe(true);
    expect(crit('Between 1 And 10', 11)).toBe(false);
    expect(crit('>=1 And <=10', 3)).toBe(true);
    expect(crit('<1 Or >10', 3)).toBe(false);
    expect(crit('Not Between 1 And 10', 11)).toBe(true);
  });
  it('like, in, is null', () => {
    expect(crit('Like "А*"', 'Андрій')).toBe(true);
    expect(crit('Like "???"', 'abcd')).toBe(false);
    expect(crit('Like "[A-C]#"', 'b7')).toBe(true);
    expect(crit('Not Like "*x*"', 'abc')).toBe(true);
    expect(crit('Схоже "*LAZ*"', 'CityLAZ-12')).toBe(true);
    expect(crit('Not Схоже "*LAZ*"', 'Богдан')).toBe(true);
    expect(crit('In ("a","b")', 'B')).toBe(true);
    expect(crit('Not In (1,2)', 3)).toBe(true);
    expect(crit('Is Null', null)).toBe(true);
    expect(crit('Is Not Null', 'x')).toBe(true);
  });
  it('dates', () => {
    expect(crit('>=#2024-01-01#', new Date(2024, 5, 1))).toBe(true);
    expect(crit('<#01.01.2024#', new Date(2024, 5, 1))).toBe(false);
    expect(crit('<=Date()', new Date(2000, 0, 1))).toBe(true);
  });
});

describe('expressions', () => {
  it('arithmetic and strings', () => {
    expect(ex('1 + 2 * 3')).toBe(7);
    expect(ex('(1 + 2) * 3')).toBe(9);
    expect(ex('2 ^ 3 ^ 2')).toBe(512);
    expect(ex('7 \\ 2')).toBe(3);
    expect(ex('7 Mod 3')).toBe(1);
    expect(ex('"a" & 1 & Null')).toBe('a1');
    expect(ex('[Ціна] * [Кількість]', { 'Ціна': 2.5, 'Кількість': 4 })).toBe(10);
  });
  it('functions', () => {
    expect(ex('Len("Київ")')).toBe(4);
    expect(ex('IIf(1>2, "так", "ні")')).toBe('ні');
    expect(ex('Nz(Null, 0)')).toBe(0);
    expect(ex('Year(#2024-03-05#)')).toBe(2024);
    expect(ex('Mid("abcdef", 2, 3)')).toBe('bcd');
  });
  it('errors', () => {
    expect(() => parseExpression('1 +')).toThrow();
    expect(() => parseExpression('"abc')).toThrow();
    expect(() => ex('[Нема]')).toThrow();
  });
});
