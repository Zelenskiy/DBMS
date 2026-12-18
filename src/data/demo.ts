/** Навчальна база з підручника інформатики 9 класу: «Автобуси» та «Маршрути». */
import { createEmptyDatabase, createTable, insertRowFromText } from './db';
import { newField } from './fieldTypes';
import { createRelationship } from './relationships';
import { autoForm, autoReport, CM, newControl, newGroupLevel, saveForm, saveReport, syncGroupSections } from './forms';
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
  db = { ...db, relationshipLayout: { [routes.id]: { x: 40, y: 40 }, [buses.id]: { x: 320, y: 60 } } };
  return addDemoFormsAndReports(db);
}

/** Зразки форми й звіту: форма «Автобуси» та звіт, згрупований за маршрутами. */
function addDemoFormsAndReports(db: Database): Database {
  db = saveForm(db, autoForm(db, 'Автобуси'));
  let r = autoReport(db, 'Автобуси', 'Автобуси за маршрутами');
  r.sections.reportHeader.controls[0].caption = 'Автобуси за маршрутами';
  const g = { ...newGroupLevel('Маршрут'), footer: true };
  r = syncGroupSections({ ...r, groups: [g, newGroupLevel('Номерний знак', true)] });
  // поле «Маршрут» переноситься з області даних у заголовок групи, як в Access
  const routeCtl = r.sections.detail.controls.find((c) => c.controlSource === 'Маршрут');
  const head = r.sections[`groupHeader:${g.id}`];
  head.height = 0.8 * CM;
  head.controls.push(
    newControl('textBox', {
      name: 'ЗаголовокМаршруту',
      controlSource: '="Маршрут № " & [Маршрут]',
      left: 0.3 * CM,
      top: 0.15 * CM,
      width: 6 * CM,
      height: 0.6 * CM,
      bold: true,
      fontSize: 12,
      borderStyle: 'transparent',
      backStyle: 'transparent',
    }),
  );
  if (routeCtl) r.sections.detail.controls = r.sections.detail.controls.filter((c) => c !== routeCtl);
  r.sections.pageHeader.controls = r.sections.pageHeader.controls.filter((c) => c.caption !== 'Маршрут');
  const foot = r.sections[`groupFooter:${g.id}`];
  foot.controls.push(
    newControl('textBox', {
      name: 'КількістьАвтобусів',
      controlSource: '="Автобусів на маршруті: " & Count(*)',
      left: 0.3 * CM,
      top: 0.1 * CM,
      width: 8 * CM,
      height: 0.55 * CM,
      italic: true,
      borderStyle: 'transparent',
      backStyle: 'transparent',
    }),
  );
  return saveReport(db, r);
}
