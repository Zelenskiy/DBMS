/**
 * Форми та звіти: структура (розділи й елементи керування), автоматичне створення
 * («Створення → Форма / Звіт»), джерело записів і збереження в базі.
 */
import { DataError } from './errors';
import { dateToStored, newId, storedToDate } from './fieldTypes';
import { queryParameters, runQuery } from './query';
import type { Value } from '../expr/evaluate';
import type {
  CellValue,
  ControlDef,
  ControlType,
  Database,
  FieldDef,
  FormDef,
  GroupLevel,
  ReportDef,
  SectionDef,
  SectionKey,
} from './types';

/** Пікселів в одному сантиметрі (96 точок на дюйм). */
export const CM = 96 / 2.54;
export const DEFAULT_FONT = 'Calibri';
export const DEFAULT_FONT_SIZE = 11;
/** Кольори теми Office, які Access 2021 використовує для нових форм і звітів. */
export const THEME = {
  header: '#d6dce4',
  label: '#595959',
  text: '#262626',
  border: '#c0c0c0',
  title: '#262626',
  altRow: '#f2f2f2',
  line: '#a5a5a5',
};

export const PAPER: Record<ReportDef['paperSize'], { w: number; h: number; label: string }> = {
  A4: { w: 21 * CM, h: 29.7 * CM, label: 'A4 (21 × 29,7 см)' },
  A5: { w: 14.8 * CM, h: 21 * CM, label: 'A5 (14,8 × 21 см)' },
  Letter: { w: 21.59 * CM, h: 27.94 * CM, label: 'Letter (21,59 × 27,94 см)' },
};

export const cmText = (px: number) => `${(Math.round((px / CM) * 1000) / 1000).toString().replace('.', ',')}см`;
export function parseCm(text: string): number | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(см|cm|пкс|px)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return m[2] && /п|px/i.test(m[2]) ? n : n * CM;
}

/* ---------------------- Розділи ---------------------- */

export function newSection(height: number, patch: Partial<SectionDef> = {}): SectionDef {
  return { height, visible: true, backColor: '#ffffff', controls: [], ...patch };
}

export const FORM_SECTIONS = ['formHeader', 'detail', 'formFooter'] as const;

/** Порядок розділів звіту з урахуванням рівнів групування. */
export function reportSectionOrder(r: ReportDef): SectionKey[] {
  const out: SectionKey[] = ['reportHeader', 'pageHeader'];
  for (const g of r.groups) if (!g.sortOnly && g.header) out.push(`groupHeader:${g.id}`);
  out.push('detail');
  for (const g of [...r.groups].reverse()) if (!g.sortOnly && g.footer) out.push(`groupFooter:${g.id}`);
  out.push('pageFooter', 'reportFooter');
  return out.filter((k) => r.sections[k]);
}

export function formSectionOrder(f: FormDef): SectionKey[] {
  return FORM_SECTIONS.filter((k) => f.sections[k]);
}

export function sectionLabel(key: SectionKey, groups: GroupLevel[] = []): string {
  const fixed: Record<string, string> = {
    formHeader: 'Заголовок форми',
    formFooter: 'Примітка форми',
    detail: 'Область даних',
    reportHeader: 'Заголовок звіту',
    reportFooter: 'Примітка звіту',
    pageHeader: 'Верхній колонтитул',
    pageFooter: 'Нижній колонтитул',
  };
  if (fixed[key]) return fixed[key];
  const [kind, id] = key.split(':');
  const g = groups.find((x) => x.id === id);
  const name = g ? g.field.replace(/^=/, '') : '?';
  return kind === 'groupHeader' ? `Заголовок групи «${name}»` : `Примітка групи «${name}»`;
}

/* ---------------------- Елементи керування ---------------------- */

export const CONTROL_LABELS: Record<ControlType, string> = {
  label: 'Напис',
  textBox: 'Текстове поле',
  comboBox: 'Поле зі списком',
  checkBox: 'Прапорець',
  button: 'Кнопка',
  line: 'Лінія',
  rectangle: 'Прямокутник',
};

/** Базові імена нових елементів, як в Access: «Надпись12» → тут «Напис12». */
const NAME_BASE: Record<ControlType, string> = {
  label: 'Напис',
  textBox: 'Текст',
  comboBox: 'ПолеЗіСписком',
  checkBox: 'Прапорець',
  button: 'Кнопка',
  line: 'Лінія',
  rectangle: 'Прямокутник',
};

export function allControls(def: { sections: Record<string, SectionDef> }): ControlDef[] {
  return Object.values(def.sections).flatMap((s) => s.controls);
}

export function uniqueControlName(def: { sections: Record<string, SectionDef> }, base: string, extra: string[] = []): string {
  const used = new Set([...allControls(def).map((c) => c.name.toLocaleLowerCase('uk')), ...extra.map((x) => x.toLocaleLowerCase('uk'))]);
  if (!used.has(base.toLocaleLowerCase('uk'))) return base;
  for (let i = 1; ; i++) {
    const n = `${base}_${i}`;
    if (!used.has(n.toLocaleLowerCase('uk'))) return n;
  }
}

export function nextControlName(def: { sections: Record<string, SectionDef> }, type: ControlType, extra: string[] = []) {
  const used = new Set([...allControls(def).map((c) => c.name.toLocaleLowerCase('uk')), ...extra.map((x) => x.toLocaleLowerCase('uk'))]);
  for (let i = 0; ; i++) {
    const n = `${NAME_BASE[type]}${i}`;
    if (!used.has(n.toLocaleLowerCase('uk'))) return n;
  }
}

export function newControl(type: ControlType, patch: Partial<ControlDef> = {}): ControlDef {
  const base: ControlDef = {
    id: newId('ctl'),
    type,
    name: '',
    left: 0,
    top: 0,
    width: type === 'checkBox' ? 16 : type === 'line' ? 2.5 * CM : 3 * CM,
    height: type === 'checkBox' ? 16 : type === 'line' ? 0 : type === 'button' ? 0.8 * CM : 0.6 * CM,
    fontName: DEFAULT_FONT,
    fontSize: DEFAULT_FONT_SIZE,
    visible: true,
  };
  switch (type) {
    case 'label':
      Object.assign(base, { caption: '', foreColor: THEME.label, backStyle: 'transparent', borderStyle: 'transparent', textAlign: 'general' });
      break;
    case 'textBox':
    case 'comboBox':
      Object.assign(base, {
        controlSource: '',
        foreColor: THEME.text,
        backColor: '#ffffff',
        backStyle: 'normal',
        borderStyle: 'solid',
        borderColor: THEME.border,
        borderWidth: 1,
        textAlign: 'general',
        enabled: true,
        locked: false,
        tabStop: true,
        format: '',
      });
      if (type === 'comboBox') Object.assign(base, { rowSourceType: 'tableQuery', rowSource: '', boundColumn: 1, columnCount: 1, columnWidths: '', limitToList: false });
      break;
    case 'checkBox':
      Object.assign(base, { controlSource: '', enabled: true, locked: false, tabStop: true });
      break;
    case 'button':
      Object.assign(base, { caption: 'Кнопка', onClick: '', onClickArg: '', foreColor: '#262626', backColor: '#f2f2f2', enabled: true, tabStop: true });
      break;
    case 'line':
      Object.assign(base, { borderStyle: 'solid', borderColor: THEME.line, borderWidth: 1 });
      break;
    case 'rectangle':
      Object.assign(base, { borderStyle: 'solid', borderColor: THEME.line, borderWidth: 1, backStyle: 'transparent', backColor: '#ffffff' });
      break;
  }
  return { ...base, ...patch };
}

/* ---------------------- Джерело записів ---------------------- */

export interface SourceRow {
  /** Ідентифікатор запису таблиці або номер рядка результату запиту. */
  id: string;
  values: Record<string, CellValue>;
}

export interface RecordSet {
  kind: 'table' | 'query' | 'none';
  /** Для таблиці — її ідентифікатор (записи можна редагувати). */
  tableId?: string;
  fields: FieldDef[];
  rows: SourceRow[];
}

const lower = (s: string) => s.trim().toLocaleLowerCase('uk');

export function findSource(db: Database, name: string) {
  const n = lower(name);
  if (!n) return null;
  const table = db.tables.find((t) => lower(t.name) === n);
  if (table) return { kind: 'table' as const, table };
  const query = db.queries.find((q) => lower(q.name) === n);
  if (query) return { kind: 'query' as const, query };
  return null;
}

function synthField(name: string, sample: CellValue[]): FieldDef {
  const v = sample.find((x) => x !== null && x !== undefined);
  const type: FieldDef['type'] =
    typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'yesNo' : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? 'dateTime' : 'shortText';
  return {
    id: `x_${name}`,
    name,
    type,
    description: '',
    format: '',
    caption: '',
    defaultValue: '',
    validationRule: '',
    validationText: '',
    required: false,
    allowZeroLength: true,
    indexed: 'no',
    ...(type === 'number' ? { numberSize: 'double' as const, decimalPlaces: 'auto' as const } : {}),
  };
}

/** Параметри запиту-джерела (їх потрібно запитати перед відкриттям форми чи звіту). */
export function sourceParameters(db: Database, name: string): string[] {
  const s = findSource(db, name);
  return s?.kind === 'query' ? queryParameters(db, s.query) : [];
}

/** Завантажує записи джерела. Значення індексуються за назвою поля. */
export function loadRecordSet(db: Database, name: string, params: Record<string, Value> = {}): RecordSet {
  if (!name.trim()) return { kind: 'none', fields: [], rows: [] };
  const s = findSource(db, name);
  if (!s) throw new DataError(`Ядро бази даних WebAccess не може знайти вхідну таблицю або запит «${name}». Переконайтеся, що об’єкт існує і його ім’я введено правильно.`);
  if (s.kind === 'table') {
    const t = s.table;
    return {
      kind: 'table',
      tableId: t.id,
      fields: t.fields,
      rows: t.rows.map((r) => ({ id: r._id, values: Object.fromEntries(t.fields.map((f) => [f.name, r[f.id] ?? null])) })),
    };
  }
  const res = runQuery(db, s.query, params);
  const fields = res.columns.map((c, i) => (c.field ? { ...c.field, name: c.name } : synthField(c.name, res.rows.map((r) => r[i]))));
  return {
    kind: 'query',
    fields,
    rows: res.rows.map((r, i) => ({ id: `q${i}`, values: Object.fromEntries(fields.map((f, j) => [f.name, r[j]])) })),
  };
}

/** Поля джерела (для списку полів у конструкторі); параметри запиту вважаються порожніми. */
export function sourceFields(db: Database, name: string): FieldDef[] {
  try {
    const params = Object.fromEntries(sourceParameters(db, name).map((p) => [p, null]));
    return loadRecordSet(db, name, params).fields;
  } catch {
    return [];
  }
}

export function cellToValue(f: FieldDef | undefined, v: CellValue | undefined): Value {
  if (v === undefined || v === null) return null;
  if (f?.type === 'dateTime' && typeof v === 'string') return storedToDate(v);
  return v;
}

export function valueToCell(v: Value): CellValue {
  return v instanceof Date ? dateToStored(v) : v;
}

/* ---------------------- Нові форми ---------------------- */

function stamp() {
  return new Date().toISOString();
}

export function newForm(name: string, recordSource = ''): FormDef {
  const t = stamp();
  return {
    id: newId('frm'),
    name,
    description: '',
    recordSource,
    caption: '',
    defaultView: 'single',
    allowEdits: true,
    allowAdditions: true,
    allowDeletions: true,
    dataEntry: false,
    recordSelectors: true,
    navigationButtons: true,
    dividingLines: false,
    width: 12 * CM,
    sections: { detail: newSection(6 * CM) },
    createdAt: t,
    modifiedAt: t,
  };
}

const fieldLabel = (f: FieldDef) => f.caption || f.name;

/** Найдовший текст поля серед перших записів (для ширини стовпців автоматичних форм і звітів). */
function dataChars(db: Database, source: string, f: FieldDef): number {
  try {
    const params = Object.fromEntries(sourceParameters(db, source).map((p) => [p, null]));
    const rs = loadRecordSet(db, source, params);
    let n = 0;
    for (const r of rs.rows.slice(0, 200)) {
      const v = r.values[f.name];
      if (v !== null && v !== undefined) n = Math.max(n, String(v).length);
    }
    return n;
  } catch {
    return 0;
  }
}

function boundControlType(f: FieldDef): ControlType {
  return f.type === 'yesNo' ? 'checkBox' : 'textBox';
}

function boundAlign(f: FieldDef): ControlDef['textAlign'] {
  return f.type === 'number' || f.type === 'currency' || f.type === 'autoNumber' || f.type === 'dateTime' ? 'right' : 'general';
}

/** Заголовок з назвою об'єкта, як у формах і звітах, створених кнопками «Форма» та «Звіт». */
function titleControls(text: string, height: number): ControlDef[] {
  return [
    newControl('label', {
      name: 'Заголовок',
      caption: text,
      left: 0.3 * CM,
      top: (height - 0.9 * CM) / 2,
      width: 8 * CM,
      height: 0.9 * CM,
      fontSize: 18,
      foreColor: THEME.title,
    }),
  ];
}

/**
 * «Створення → Форма» (стовпчиковий макет), «Кілька елементів» (табличний макет — неперервна форма)
 * та «Таблиця» (форма в режимі таблиці).
 */
export function autoForm(db: Database, source: string, layout: 'columnar' | 'tabular' | 'datasheet' = 'columnar', name = source): FormDef {
  const form = newForm(name, source);
  const fields = sourceFields(db, source);
  const header = newSection(1.4 * CM, { backColor: THEME.header });
  header.controls = titleControls(source, header.height);
  form.sections.formHeader = header;
  form.sections.formFooter = newSection(0, { visible: true });
  const used: string[] = ['Заголовок'];
  const label = (f: FieldDef, patch: Partial<ControlDef>) => {
    const n = `${NAME_BASE.label}${used.length - 1}`;
    used.push(n);
    return newControl('label', { name: n, caption: fieldLabel(f), ...patch });
  };
  const bound = (f: FieldDef, patch: Partial<ControlDef>) => {
    const name = used.some((u) => lower(u) === lower(f.name)) ? `${f.name}_1` : f.name;
    used.push(name);
    const type = boundControlType(f);
    return newControl(type, { name, controlSource: f.name, textAlign: type === 'textBox' ? boundAlign(f) : undefined, ...patch });
  };

  if (layout === 'columnar' || layout === 'datasheet') {
    form.defaultView = layout === 'datasheet' ? 'datasheet' : 'single';
    const labelW = Math.min(5 * CM, Math.max(2.5 * CM, Math.max(0, ...fields.map((f) => fieldLabel(f).length)) * 0.21 * CM + 0.4 * CM));
    const boxW = 7 * CM;
    let y = 0.3 * CM;
    const detail = newSection(0);
    for (const f of fields) {
      const h = f.type === 'longText' ? 2 * CM : 0.6 * CM;
      const box = bound(f, {
        left: 0.4 * CM + labelW + 0.2 * CM,
        top: f.type === 'yesNo' ? y + 0.1 * CM : y,
        width: f.type === 'yesNo' ? 16 : boxW,
        height: f.type === 'yesNo' ? 16 : h,
      });
      detail.controls.push(box);
      detail.controls.push(label(f, { left: 0.4 * CM, top: y, width: labelW, height: 0.6 * CM, parentId: box.id }));
      y += h + 0.15 * CM;
    }
    detail.height = Math.max(3 * CM, y + 0.3 * CM);
    form.sections.detail = detail;
    form.width = Math.max(12 * CM, 0.4 * CM + labelW + 0.2 * CM + boxW + 0.5 * CM);
  } else {
    form.defaultView = 'continuous';
    header.height = 2.2 * CM;
    const detail = newSection(0.8 * CM, { altBackColor: THEME.altRow });
    let x = 0.3 * CM;
    for (const f of fields) {
      const chars = Math.max(fieldLabel(f).length, f.type === 'dateTime' ? 10 : dataChars(db, source, f));
      const w = f.type === 'yesNo' ? 1.6 * CM : f.type === 'longText' ? 5 * CM : Math.min(5.5 * CM, Math.max(2.5 * CM, chars * 0.22 * CM + 0.2 * CM));
      const box = bound(f, {
        left: f.type === 'yesNo' ? x + w / 2 - 8 : x,
        top: f.type === 'yesNo' ? 0.2 * CM : 0.1 * CM,
        width: f.type === 'yesNo' ? 16 : w,
        height: f.type === 'yesNo' ? 16 : 0.6 * CM,
        borderStyle: f.type === 'yesNo' ? undefined : 'transparent',
        backStyle: f.type === 'yesNo' ? undefined : 'transparent',
      });
      detail.controls.push(box);
      header.controls.push(label(f, { left: x, top: 1.5 * CM, width: w, height: 0.6 * CM, bold: false }));
      x += w + 0.15 * CM;
    }
    form.sections.detail = detail;
    form.width = Math.max(12 * CM, x + 0.3 * CM);
  }
  return form;
}

/* ---------------------- Нові звіти ---------------------- */

export function newReport(name: string, recordSource = ''): ReportDef {
  const t = stamp();
  return {
    id: newId('rpt'),
    name,
    description: '',
    recordSource,
    caption: '',
    width: 16 * CM,
    orientation: 'portrait',
    paperSize: 'A4',
    margin: 0.635 * CM,
    groups: [],
    sections: {
      pageHeader: newSection(0.8 * CM),
      detail: newSection(3 * CM),
      pageFooter: newSection(0.8 * CM),
    },
    createdAt: t,
    modifiedAt: t,
  };
}

export function pageSize(r: Pick<ReportDef, 'paperSize' | 'orientation'>) {
  const p = PAPER[r.paperSize] ?? PAPER.A4;
  return r.orientation === 'landscape' ? { w: p.h, h: p.w } : { w: p.w, h: p.h };
}

/** «Створення → Звіт»: табличний звіт з назвою, датою, номерами сторінок і кількістю записів. */
export function autoReport(db: Database, source: string, name = source): ReportDef {
  const r = newReport(name, source);
  const fields = sourceFields(db, source);
  const widths = fields.map((f) =>
    f.type === 'yesNo'
      ? 1.6 * CM
      : f.type === 'longText'
        ? 6 * CM
        : Math.min(6 * CM, Math.max(2.4 * CM, Math.max(fieldLabel(f).length, f.type === 'dateTime' ? 10 : dataChars(db, source, f), 6) * 0.22 * CM + 0.2 * CM)),
  );
  const gap = 0.15 * CM;
  let total = widths.reduce((a, b) => a + b + gap, 0);
  const portraitW = pageSize({ paperSize: 'A4', orientation: 'portrait' }).w - 2 * r.margin;
  if (total > portraitW) r.orientation = 'landscape';
  const avail = pageSize(r).w - 2 * r.margin - 0.3 * CM;
  if (total > avail) {
    const k = avail / total;
    for (let i = 0; i < widths.length; i++) widths[i] *= k;
    total = avail;
  }
  r.width = Math.max(portraitW > total ? Math.min(portraitW, Math.max(total + 0.6 * CM, 16 * CM)) : total + 0.3 * CM, 10 * CM);

  const rh = newSection(1.6 * CM);
  rh.controls = titleControls(source, 1.1 * CM);
  rh.controls.push(
    newControl('textBox', {
      name: 'Авто_Дата',
      controlSource: '=Date()',
      format: 'longDate',
      left: r.width - 6.3 * CM,
      top: 0.1 * CM,
      width: 6 * CM,
      height: 0.5 * CM,
      textAlign: 'right',
      borderStyle: 'transparent',
      backStyle: 'transparent',
    }),
    newControl('textBox', {
      name: 'Авто_Час',
      controlSource: '=Time()',
      format: 'longTime',
      left: r.width - 6.3 * CM,
      top: 0.65 * CM,
      width: 6 * CM,
      height: 0.5 * CM,
      textAlign: 'right',
      borderStyle: 'transparent',
      backStyle: 'transparent',
    }),
  );
  const ph = newSection(0.85 * CM);
  const detail = newSection(0.75 * CM);
  let x = 0.3 * CM;
  const used = new Set<string>(['заголовок', 'авто_дата', 'авто_час']);
  fields.forEach((f, i) => {
    const w = widths[i];
    let nm = f.name;
    if (used.has(lower(nm))) nm = `${nm}_1`;
    used.add(lower(nm));
    const type = boundControlType(f);
    detail.controls.push(
      newControl(type, {
        name: nm,
        controlSource: f.name,
        left: type === 'checkBox' ? x + w / 2 - 8 : x,
        top: type === 'checkBox' ? 0.15 * CM : 0.1 * CM,
        width: type === 'checkBox' ? 16 : w,
        height: type === 'checkBox' ? 16 : 0.55 * CM,
        textAlign: type === 'textBox' ? boundAlign(f) : undefined,
        borderStyle: type === 'checkBox' ? undefined : 'transparent',
        backStyle: type === 'checkBox' ? undefined : 'transparent',
      }),
    );
    ph.controls.push(
      newControl('label', {
        name: `${NAME_BASE.label}${i}`,
        caption: fieldLabel(f),
        left: x,
        top: 0.15 * CM,
        width: w,
        height: 0.6 * CM,
        textAlign: type === 'textBox' && boundAlign(f) === 'right' ? 'right' : 'general',
      }),
    );
    x += w + gap;
  });
  ph.controls.push(newControl('line', { name: 'Лінія0', left: 0.3 * CM, top: 0.8 * CM, width: Math.max(1, x - gap - 0.3 * CM), height: 0, borderColor: THEME.line }));
  const pf = newSection(0.9 * CM);
  pf.controls.push(
    newControl('textBox', {
      name: 'Текст_Сторінка',
      controlSource: '="Сторінка " & [Page] & " з " & [Pages]',
      left: r.width - 6.3 * CM,
      top: 0.25 * CM,
      width: 6 * CM,
      height: 0.5 * CM,
      textAlign: 'right',
      borderStyle: 'transparent',
      backStyle: 'transparent',
    }),
  );
  const rf = newSection(0.8 * CM);
  if (fields.length) {
    rf.controls.push(
      newControl('textBox', {
        name: 'Підсумок_Кількість',
        controlSource: '=Count(*)',
        left: 0.3 * CM,
        top: 0.15 * CM,
        width: widths[0],
        height: 0.55 * CM,
        textAlign: 'right',
        borderStyle: 'transparent',
        backStyle: 'transparent',
        bold: true,
      }),
    );
  }
  r.sections = { reportHeader: rh, pageHeader: ph, detail, pageFooter: pf, reportFooter: rf };
  return r;
}

/** Порожній звіт (Створення → Пустий звіт / Конструктор звітів). */
export function blankReport(name: string): ReportDef {
  const r = newReport(name);
  return r;
}

/* ---------------------- Рівні групування ---------------------- */

export function newGroupLevel(field: string, sortOnly = false): GroupLevel {
  return { id: newId('g'), field, order: 'asc', sortOnly, header: !sortOnly, footer: false, keepTogether: 'no' };
}

/** Додає/прибирає розділи заголовка й примітки групи відповідно до рівнів групування. */
export function syncGroupSections(r: ReportDef): ReportDef {
  const sections = { ...r.sections };
  const wanted = new Set<string>();
  for (const g of r.groups) {
    if (g.sortOnly) continue;
    if (g.header) wanted.add(`groupHeader:${g.id}`);
    if (g.footer) wanted.add(`groupFooter:${g.id}`);
  }
  for (const k of Object.keys(sections)) if (k.startsWith('group') && !wanted.has(k)) delete sections[k];
  for (const k of wanted) if (!sections[k]) sections[k] = newSection(0.8 * CM);
  return { ...r, sections };
}

/* ---------------------- Збереження ---------------------- */

const now = () => new Date().toISOString();

function checkName(list: { id: string; name: string }[], name: string, id: string, what: string) {
  const n = name.trim();
  if (!n) throw new DataError('Ім’я не може бути порожнім.');
  if (n.length > 64) throw new DataError('Ім’я не може бути довшим за 64 символи.');
  if (/[.!`[\]]/.test(n)) throw new DataError('Ім’я не може містити крапку (.), знак оклику (!), гравіс (`) чи квадратні дужки ([ ]).');
  if (list.some((o) => o.id !== id && lower(o.name) === lower(n))) throw new DataError(`${what} з ім’ям «${n}» уже існує.`);
}

export function isFormNameTaken(db: Database, name: string, exceptId?: string) {
  return db.forms.some((f) => f.id !== exceptId && lower(f.name) === lower(name));
}
export function isReportNameTaken(db: Database, name: string, exceptId?: string) {
  return db.reports.some((f) => f.id !== exceptId && lower(f.name) === lower(name));
}

export function suggestFormName(db: Database, base: string, kind: 'form' | 'report'): string {
  const taken = (n: string) => (kind === 'form' ? isFormNameTaken(db, n) : isReportNameTaken(db, n));
  if (!taken(base) && !/\d$/.test(base) && base !== 'Форма' && base !== 'Звіт') return base;
  for (let i = 1; ; i++) if (!taken(`${base}${i}`)) return `${base}${i}`;
}

export function saveForm(db: Database, f: FormDef): Database {
  checkName(db.forms, f.name, f.id, 'Форма');
  const saved: FormDef = { ...f, name: f.name.trim(), modifiedAt: now() };
  const exists = db.forms.some((x) => x.id === f.id);
  return { ...db, forms: exists ? db.forms.map((x) => (x.id === f.id ? saved : x)) : [...db.forms, saved], modifiedAt: saved.modifiedAt };
}

export function saveReport(db: Database, r: ReportDef): Database {
  checkName(db.reports, r.name, r.id, 'Звіт');
  const saved: ReportDef = { ...r, name: r.name.trim(), modifiedAt: now() };
  const exists = db.reports.some((x) => x.id === r.id);
  return { ...db, reports: exists ? db.reports.map((x) => (x.id === r.id ? saved : x)) : [...db.reports, saved], modifiedAt: saved.modifiedAt };
}

export function deleteForm(db: Database, id: string): Database {
  return { ...db, forms: db.forms.filter((f) => f.id !== id), modifiedAt: now() };
}
export function deleteReport(db: Database, id: string): Database {
  return { ...db, reports: db.reports.filter((f) => f.id !== id), modifiedAt: now() };
}

export function renameForm(db: Database, id: string, name: string): Database {
  const f = db.forms.find((x) => x.id === id);
  if (!f) throw new DataError('Форму не знайдено.');
  return saveForm(db, { ...f, name });
}
export function renameReport(db: Database, id: string, name: string): Database {
  const r = db.reports.find((x) => x.id === id);
  if (!r) throw new DataError('Звіт не знайдено.');
  return saveReport(db, { ...r, name });
}

export function duplicateForm(db: Database, id: string, name: string) {
  const f = db.forms.find((x) => x.id === id);
  if (!f) throw new DataError('Форму не знайдено.');
  const copy: FormDef = { ...structuredClone(f), id: newId('frm'), name };
  return { db: saveForm(db, copy), form: copy };
}
export function duplicateReport(db: Database, id: string, name: string) {
  const r = db.reports.find((x) => x.id === id);
  if (!r) throw new DataError('Звіт не знайдено.');
  const copy: ReportDef = { ...structuredClone(r), id: newId('rpt'), name };
  return { db: saveReport(db, copy), report: copy };
}

/** Оновлює джерело записів форм і звітів після перейменування таблиці чи запиту. */
export function renameSourceReferences(db: Database, oldName: string, newName: string): Database {
  if (lower(oldName) === lower(newName)) return db;
  const fix = <T extends { recordSource: string }>(x: T): T => (lower(x.recordSource) === lower(oldName) ? { ...x, recordSource: newName } : x);
  return { ...db, forms: db.forms.map(fix), reports: db.reports.map(fix) };
}
