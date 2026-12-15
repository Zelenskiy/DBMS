/** Навчальна база з підручника інформатики 9 класу: «Автобуси» та «Маршрути». */
import { createEmptyDatabase, createTable, insertRowFromText } from './db';
import { newField } from './fieldTypes';
import { createRelationship } from './relationships';
import type { Database } from './types';

export function createBusesDemo(): Database {
  let db: Database = createEmptyDatabase('Автобуси та маршрути');

  const num = { ...newField('Номер', 'number'), validationRule: 'Between 1 And 500', validationText: 'Номер маршруту має бути від 1 до 500' };
  const len = { ...newField('Довжина', 'number'), numberSize: 'single' as const, validationRule: '>0', validationText: 'Довжина маршруту має бути більшою за 0' };
  const stops = { ...newField('Кількість зупинок', 'number'), validationRule: '>0', validationText: 'Кількість зупинок має бути додатною' };
  let r = createTable(db, { name: 'Маршрути', fields: [num, len, stops], primaryKey: [num.id] });
  db = r.db;
  const routes = r.table;

  const plate = { ...newField('Номерний знак'), textSize: 8 };
  const model = newField('Модель');
  const year = {
    ...newField('Рік випуску', 'number'),
    defaultValue: '',
    validationRule: 'Between 2000 And Year(Date())',
    validationText: 'Рік випуску має бути від 2000 до поточного року',
  };
  const route = { ...newField('Маршрут', 'number'), defaultValue: '' };
  r = createTable(db, { name: 'Автобуси', fields: [plate, model, year, route], primaryKey: [plate.id] });
  db = r.db;
  const buses = r.table;

  for (const [n, l, s] of [
    ['9', '7,3', '18'],
    ['11', '12,5', '25'],
    ['12', '5,4', '14'],
  ]) {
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
    joinType: 1,
  }).db;
  return { ...db, relationshipLayout: { [routes.id]: { x: 40, y: 40 }, [buses.id]: { x: 320, y: 60 } } };
}
