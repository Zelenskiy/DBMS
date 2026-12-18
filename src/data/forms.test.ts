import { describe, expect, it } from 'vitest';
import { createBusesDemo } from './demo';
import { controlValue, displayValue, evalExpression } from './formExpr';
import {
  autoForm,
  autoReport,
  CM,
  loadRecordSet,
  newControl,
  newGroupLevel,
  renameSourceReferences,
  saveForm,
  saveReport,
  syncGroupSections,
  reportSectionOrder,
} from './forms';
import { layoutReport, reportBands } from './reportLayout';
import { insertRowFromText } from './db';
import type { Database, ReportDef } from './types';

describe('форми', () => {
  it('«Створення → Форма» додає напис і поле для кожного поля таблиці', () => {
    const db = createBusesDemo();
    const f = autoForm(db, 'Автобуси');
    expect(f.recordSource).toBe('Автобуси');
    expect(f.defaultView).toBe('single');
    const detail = f.sections.detail.controls;
    expect(detail.filter((c) => c.type === 'textBox').map((c) => c.controlSource)).toEqual(['Номерний знак', 'Модель', 'Рік випуску', 'Маршрут']);
    // кожен напис приєднано до свого поля
    for (const l of detail.filter((c) => c.type === 'label')) expect(detail.some((c) => c.id === l.parentId)).toBe(true);
    expect(f.sections.formHeader.controls[0].caption).toBe('Автобуси');
  });

  it('«Кілька елементів» створює неперервну форму з написами в заголовку', () => {
    const f = autoForm(createBusesDemo(), 'Маршрути', 'tabular');
    expect(f.defaultView).toBe('continuous');
    expect(f.sections.formHeader.controls.filter((c) => c.type === 'label').length).toBe(4);
  });

  it('форми й звіти мають окремі простори імен і зберігаються в базі', () => {
    let db: Database = { ...createBusesDemo(), forms: [], reports: [] };
    db = saveForm(db, autoForm(db, 'Автобуси'));
    db = saveReport(db, autoReport(db, 'Автобуси'));
    expect(db.forms[0].name).toBe('Автобуси');
    expect(db.reports[0].name).toBe('Автобуси');
    expect(() => saveForm(db, { ...autoForm(db, 'Маршрути'), name: 'автобуси' })).toThrow(/уже існує/);
  });

  it('перейменування таблиці оновлює джерело записів', () => {
    let db = createBusesDemo();
    expect(db.forms.length).toBe(1);
    db = renameSourceReferences(db, 'Автобуси', 'Транспорт');
    expect(db.forms[0].recordSource).toBe('Транспорт');
    expect(db.reports[0].recordSource).toBe('Транспорт');
  });
});

describe('вирази елементів', () => {
  const db = createBusesDemo();
  const rs = loadRecordSet(db, 'Маршрути');
  const rows = rs.rows.map((r) => r.values);

  it('агрегатні функції, [Page]/[Pages] та конкатенація', () => {
    const scope = { record: rows[0], rows, fields: rs.fields, page: 2, pages: 5 };
    expect(evalExpression('Sum([Кількість зупинок])', scope)).toBe(57);
    expect(evalExpression('Count(*)', scope)).toBe(3);
    expect(evalExpression('Max([Довжина])', scope)).toBeCloseTo(12.5);
    expect(evalExpression('"Сторінка " & [Page] & " з " & [Pages]', scope)).toBe('Сторінка 2 з 5');
    expect(evalExpression('[Довжина]*2', scope)).toBeCloseTo(14.6);
    expect(evalExpression('[Немає]', scope)).toBe('#Ім’я?');
  });

  it('посилання на інший елемент за іменем', () => {
    const a = newControl('textBox', { name: 'Разом', controlSource: '=Sum([Кількість зупинок])' });
    const b = newControl('textBox', { name: 'Середнє', controlSource: '=[Разом]/Count(*)' });
    expect(controlValue(b, { record: rows[0], rows, fields: rs.fields, controls: [a, b] })).toBe(19);
  });

  it('формат елемента', () => {
    expect(displayValue(1234.5, { format: 'fixed' })).toBe('1234,50');
    expect(displayValue(true, { format: 'onOff' })).toBe('Увімк');
    expect(displayValue(new Date(2024, 0, 31), { format: 'shortDate' })).toBe('31.01.2024');
  });
});

describe('звіти', () => {
  function groupedReport(): { r: ReportDef; db: ReturnType<typeof createBusesDemo> } {
    const db = createBusesDemo();
    let r = autoReport(db, 'Автобуси');
    const g = { ...newGroupLevel('Маршрут'), footer: true };
    r = syncGroupSections({ ...r, groups: [g, { ...newGroupLevel('Модель', true), order: 'desc' }] });
    const foot = `groupFooter:${g.id}`;
    r.sections[foot].controls.push(newControl('textBox', { name: 'Кількість', controlSource: '=Count(*)' }));
    return { r, db };
  }

  it('порядок розділів з групуванням', () => {
    const { r } = groupedReport();
    const order = reportSectionOrder(r);
    expect(order[0]).toBe('reportHeader');
    expect(order.indexOf('detail')).toBeGreaterThan(order.findIndex((k) => k.startsWith('groupHeader')));
    expect(order.findIndex((k) => k.startsWith('groupFooter'))).toBeGreaterThan(order.indexOf('detail'));
  });

  it('групує записи й сортує всередині групи', () => {
    const { r, db } = groupedReport();
    const rs = loadRecordSet(db, 'Автобуси');
    const bands = reportBands(r, rs);
    const seq = bands.map((b) => (b.key === 'detail' ? `${b.record!['Маршрут']}:${b.record!['Модель']}` : b.key.split(':')[0]));
    expect(seq).toEqual([
      'reportHeader',
      'groupHeader',
      '9:CityLAZ-12',
      '9:Богдан А144',
      'groupFooter',
      'groupHeader',
      '11:Isuzu Citiport 12',
      '11:CityLAZ-12',
      'groupFooter',
      'groupHeader',
      '12:CityLAZ-12',
      '12:Богдан А144',
      'groupFooter',
      'reportFooter',
    ]);
    const footers = bands.filter((b) => b.key.startsWith('groupFooter'));
    expect(footers.map((b) => b.rows.length)).toEqual([2, 2, 2]);
  });

  it('розбиває довгий звіт на сторінки з колонтитулами', () => {
    let db = createBusesDemo();
    for (let i = 0; i < 120; i++) db = insertRowFromText(db, db.tables[1].id, { 'Номерний знак': `BX${1000 + i}`, Модель: 'Тест', 'Рік випуску': '2015', Маршрут: '9' }).db;
    const r = autoReport(db, 'Автобуси');
    const rs = loadRecordSet(db, 'Автобуси');
    const layout = layoutReport(r, rs, true);
    expect(layout.pages.length).toBeGreaterThan(2);
    for (const p of layout.pages) {
      expect(p.bands.some((b) => b.key === 'pageHeader')).toBe(true);
      expect(p.bands.some((b) => b.key === 'pageFooter')).toBe(true);
      const footer = p.bands.find((b) => b.key === 'pageFooter')!;
      for (const b of p.bands) if (b !== footer) expect(b.top + b.section.height).toBeLessThanOrEqual(footer.top + 0.01);
    }
    const details = layout.pages.flatMap((p) => p.bands.filter((b) => b.key === 'detail'));
    expect(details.length).toBe(126);
    expect(layout.pages[0].bands[0].key).toBe('reportHeader');
  });

  it('поточна сума в області даних', () => {
    const db = createBusesDemo();
    const r = autoReport(db, 'Маршрути');
    const c = newControl('textBox', { name: 'Наростання', controlSource: 'Кількість зупинок', runningSum: 'overAll', left: 10 * CM });
    r.sections.detail.controls.push(c);
    const bands = reportBands(r, loadRecordSet(db, 'Маршрути')).filter((b) => b.key === 'detail');
    expect(bands.map((b) => b.overrides?.[c.id])).toEqual([18, 43, 57]);
  });
});
