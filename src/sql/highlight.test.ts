import { describe, expect, it } from 'vitest';
import { tokenizeSql } from './highlight';

describe('tokenizeSql', () => {
  it('розпізнає ключові слова, імена, рядки, дати й функції', () => {
    const sql = 'SELECT [Т].[Ім’я], Year([Дата]) AS Рік\nFROM Т\nWHERE [Ціна]>=10.5 AND [Назва] Like "А*" OR [Дата]<#2024-01-01#;';
    const toks = tokenizeSql(sql);
    expect(toks.map((t) => t.text).join('')).toBe(sql);
    const kinds = (k: string) => toks.filter((t) => t.kind === k).map((t) => t.text);
    expect(kinds('keyword')).toEqual(['SELECT', 'AS', 'FROM', 'WHERE', 'AND', 'Like', 'OR']);
    expect(kinds('function')).toEqual(['Year']);
    expect(kinds('string')).toEqual(['"А*"']);
    expect(kinds('date')).toEqual(['#2024-01-01#']);
    expect(kinds('number')).toEqual(['10.5']);
    expect(kinds('operator')).toEqual(['>=', '<']);
    expect(kinds('name')).toContain('[Ім’я]');
  });
});
