import { describe, expect, it } from 'vitest';
import { createBusesDemo } from '../data/demo';
import { newQuery, queryToSql, runQuery } from '../data/query';
import { sqlToQuery } from './parse';

const db = createBusesDemo();
const run = (sql: string, params = {}) => {
  const q = sqlToQuery(db, sql, newQuery('Запит1'));
  return { q, res: runQuery(db, q, params) };
};

describe('sqlToQuery', () => {
  it('поля, з’єднання за зв’язком, умова з параметром і сортування', () => {
    const { q, res } = run(
      'SELECT Автобуси.[Номерний знак], Автобуси.Модель\nFROM Автобуси INNER JOIN Маршрути ON Маршрути.Номер = Автобуси.Маршрут\nWHERE Маршрути.[Кількість зупинок] >[Мінімальна кількість зупинок]\nORDER BY Автобуси.[Номерний знак];',
      { 'Мінімальна кількість зупинок': 15 },
    );
    expect(q.tables).toHaveLength(2);
    expect(q.columns.map((c) => [c.field, c.show, c.sort, c.criteria])).toEqual([
      ['Номерний знак', true, 'asc', []],
      ['Модель', true, '', []],
      ['Кількість зупинок', false, '', ['>[Мінімальна кількість зупинок]']],
    ]);
    expect(res.rows.length).toBeGreaterThan(0);
    // повторне перетворення дає той самий SQL
    expect(sqlToQuery(db, queryToSql(db, q), q).columns.map((c) => c.field)).toEqual(q.columns.map((c) => c.field));
  });

  it('OR дає рядки «або», AND — умови в одному рядку, Between і Like', () => {
    const { q } = run('select * from Автобуси where ([Рік випуску] Between 2010 And 2015 and Модель Like "C*") or Маршрут = 12 order by [Рік випуску] desc');
    const by = (f: string) => q.columns.find((c) => c.field === f)!;
    expect(by('*').show).toBe(true);
    expect(by('Рік випуску').criteria).toEqual(['Between 2010 And 2015']);
    expect(by('Рік випуску').sort).toBe('desc');
    expect(by('Модель').criteria).toEqual(['Like "C*"']);
    expect(by('Маршрут').criteria).toEqual(['', '12']);
  });

  it('обчислюване поле з псевдонімом', () => {
    const { res } = run('SELECT Модель, 2026-[Рік випуску] AS Вік FROM Автобуси WHERE Вік > 100');
    expect(res.columns.map((c) => c.name)).toEqual(['Модель', 'Вік']);
    expect(res.rows).toEqual([]);
  });

  it('зрозумілі помилки', () => {
    expect(() => run('DELETE FROM Автобуси')).toThrow(/SELECT/);
    expect(() => run('SELECT * FROM Невідома')).toThrow(/Невідома/);
    expect(() => run('SELECT Колір FROM Автобуси')).toThrow(/Колір/);
    expect(() => run('SELECT Модель')).toThrow(/FROM/);
  });
});
