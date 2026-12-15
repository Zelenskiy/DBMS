import { describe, expect, it } from 'vitest';
import { createEmptyDatabase, createTable, insertRowFromText } from './db';
import { newField } from './fieldTypes';
import { newColumn, newQuery, queryParameters, queryToSql, runQuery, saveQuery } from './query';
import { createRelationship } from './relationships';
import type { Database, QueryDef } from './types';

/** База «Автобуси і маршрути» з підручника 9 класу. */
function busesDb() {
  let db: Database = createEmptyDatabase();
  const num = newField('Номер', 'number');
  const len = { ...newField('Довжина', 'number'), numberSize: 'single' as const };
  const stops = newField('Кількість зупинок', 'number');
  let r = createTable(db, { name: 'Маршрути', fields: [num, len, stops], primaryKey: [num.id] });
  db = r.db;
  const routes = r.table;
  const plate = newField('Номерний знак');
  const model = newField('Модель');
  const year = newField('Рік випуску', 'number');
  const route = newField('Маршрут', 'number');
  r = createTable(db, { name: 'Автобуси', fields: [plate, model, year, route], primaryKey: [plate.id] });
  db = r.db;
  const buses = r.table;
  for (const [n, l, s] of [['9', '7,3', '18'], ['11', '12,5', '25'], ['12', '5,4', '14']]) {
    db = insertRowFromText(db, routes.id, { Номер: n, Довжина: l, 'Кількість зупинок': s }).db;
  }
  for (const [p, m, y, rt] of [
    ['AA3129KH', 'CityLAZ-12', '2010', '9'],
    ['AA1684PT', 'Богдан А144', '2017', '9'],
    ['AI4124KK', 'CityLAZ-12', '2012', '11'],
    ['AA3312TB', 'Isuzu Citiport 12', '2021', '11'],
    ['AI2917KT', 'Богдан А144', '2017', '12'],
    ['AA4409KH', 'CityLAZ-12', '2012', '12'],
  ]) {
    db = insertRowFromText(db, buses.id, { 'Номерний знак': p, Модель: m, 'Рік випуску': y, Маршрут: rt }).db;
  }
  db = createRelationship(db, {
    primaryTableId: routes.id,
    primaryFieldIds: [num.id],
    foreignTableId: buses.id,
    foreignFieldIds: [route.id],
    enforceIntegrity: true,
    cascadeUpdate: false,
    cascadeDelete: false,
  }).db;
  return { db, routes, buses };
}

function q(tables: string[], columns: Partial<QueryDef['columns'][number]>[]): QueryDef {
  return { ...newQuery('Запит1'), tables: tables.map((tableId) => ({ tableId, x: 0, y: 0 })), columns: columns.map((c) => newColumn(c)) };
}

describe('queries', () => {
  it('joins tables by relationship and filters', () => {
    const { db, routes, buses } = busesDb();
    // номерні знаки й моделі автобусів, на маршрутах яких більше 15 зупинок
    const res = runQuery(
      db,
      q([buses.id, routes.id], [
        { tableId: buses.id, field: 'Номерний знак', sort: 'asc' },
        { tableId: buses.id, field: 'Модель' },
        { tableId: routes.id, field: 'Кількість зупинок', show: false, criteria: ['>15'] },
      ]),
    );
    expect(res.columns.map((c) => c.name)).toEqual(['Номерний знак', 'Модель']);
    expect(res.rows.map((r) => r[0])).toEqual(['AA1684PT', 'AA3129KH', 'AA3312TB', 'AI4124KK']);
  });

  it('supports OR rows, Like/Схоже and *', () => {
    const { db, buses } = busesDb();
    // або випущені після 2015 року, або курсують маршрутом із номером >10
    const res = runQuery(
      db,
      q([buses.id], [
        { tableId: buses.id, field: '*' },
        { tableId: buses.id, field: 'Рік випуску', show: false, criteria: ['>2015', ''] },
        { tableId: buses.id, field: 'Маршрут', show: false, criteria: ['', '>10'] },
      ]),
    );
    expect(res.columns).toHaveLength(4);
    expect(res.rows).toHaveLength(5);
    const like = runQuery(db, q([buses.id], [{ tableId: buses.id, field: 'Номерний знак' }, { tableId: buses.id, field: 'Модель', criteria: ['Схоже "*LAZ*"'] }]));
    expect(like.rows).toHaveLength(3);
  });

  it('asks for parameters', () => {
    const { db, routes, buses } = busesDb();
    const query = q([routes.id, buses.id], [
      { tableId: routes.id, field: '*' },
      { tableId: buses.id, field: 'Модель', show: false, criteria: ['[Введіть модель]'] },
      { tableId: routes.id, field: 'Довжина', show: false, criteria: ['>[Мінімальна довжина]'] },
    ]);
    expect(queryParameters(db, query)).toEqual(['Введіть модель', 'Мінімальна довжина']);
    const res = runQuery(db, query, { 'Введіть модель': 'Богдан А144', 'Мінімальна довжина': '6' });
    expect(res.rows.map((r) => r[0])).toEqual([9]);
  });

  it('computes expressions and cross-joins unrelated tables', () => {
    const { db, routes, buses } = busesDb();
    const res = runQuery(db, q([routes.id], [{ tableId: routes.id, field: 'Номер' }, { field: 'Середня відстань: Round([Довжина]/[Кількість зупинок], 2)', sort: 'desc' }]));
    expect(res.columns[1].name).toBe('Середня відстань');
    expect(res.rows[0]).toEqual([11, 0.5]);
    const db2 = { ...db, relationships: [] };
    expect(runQuery(db2, q([routes.id, buses.id], [{ tableId: routes.id, field: 'Номер' }])).rows).toHaveLength(18);
  });

  it('generates SQL and saves with a unique name', () => {
    const { db, routes, buses } = busesDb();
    const query = q([buses.id, routes.id], [
      { tableId: buses.id, field: 'Модель' },
      { tableId: routes.id, field: 'Довжина', criteria: ['>10'] },
    ]);
    expect(queryToSql(db, query)).toBe(
      'SELECT Автобуси.Модель, Маршрути.Довжина\nFROM Автобуси INNER JOIN Маршрути ON Маршрути.Номер = Автобуси.Маршрут\nWHERE Маршрути.Довжина >10;',
    );
    const saved = saveQuery(db, query);
    expect(saved.queries).toHaveLength(1);
    expect(() => saveQuery(saved, { ...query, id: 'other', name: 'Автобуси' })).toThrow(/уже існує/);
  });
});
