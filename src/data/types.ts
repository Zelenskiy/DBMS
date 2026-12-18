/**
 * Модель бази даних. Уся база — один серіалізований у JSON об'єкт `Database`,
 * тому експорт/імпорт і зберігання в localStorage тривіальні.
 *
 * Значення записів зберігаються за ідентифікатором поля (а не за назвою),
 * тож перейменування поля не потребує переписування даних.
 */

export type DataType =
  | 'shortText'
  | 'longText'
  | 'number'
  | 'currency'
  | 'dateTime'
  | 'yesNo'
  | 'autoNumber';

export type NumberSize = 'byte' | 'integer' | 'longInteger' | 'single' | 'double' | 'decimal';

export type IndexedMode = 'no' | 'duplicates' | 'unique';

export interface FieldDef {
  id: string;
  name: string;
  type: DataType;
  description: string;
  /** Розмір поля: для тексту — максимальна довжина, для числа — підтип. */
  textSize?: number;
  numberSize?: NumberSize;
  decimalPlaces?: number | 'auto';
  format: string;
  caption: string;
  defaultValue: string;
  validationRule: string;
  validationText: string;
  required: boolean;
  allowZeroLength: boolean;
  indexed: IndexedMode;
}

/** Значення клітинки. Дати зберігаються як ISO-рядки. */
export type CellValue = string | number | boolean | null;

export interface Row {
  /** Внутрішній стабільний ідентифікатор запису. */
  _id: string;
  [fieldId: string]: CellValue;
}

export interface TableDef {
  id: string;
  name: string;
  description: string;
  fields: FieldDef[];
  /** Ідентифікатори полів, що складають первинний ключ. */
  primaryKey: string[];
  /** Наступне значення лічильника для полів типу autoNumber. */
  counters: Record<string, number>;
  rows: Row[];
  createdAt: string;
  modifiedAt: string;
}

export interface Relationship {
  id: string;
  primaryTableId: string;
  primaryFieldIds: string[];
  foreignTableId: string;
  foreignFieldIds: string[];
  enforceIntegrity: boolean;
  cascadeUpdate: boolean;
  cascadeDelete: boolean;
  /** Тип об'єднання для запитів: 1 — внутрішнє, 2 — усі записи основної таблиці, 3 — усі записи пов'язаної. */
  joinType?: 1 | 2 | 3;
}

/** Стовпець бланка запиту (QBE), як у нижній частині конструктора запитів Access. */
export interface QbeColumn {
  id: string;
  /** Таблиця, з якої взято поле; для обчислюваного поля може бути відсутня. */
  tableId?: string;
  /** «*», ім'я поля або обчислюване поле «Ім'я: вираз». */
  field: string;
  sort: '' | 'asc' | 'desc';
  show: boolean;
  /** Рядки «Умова відбору», «або», … */
  criteria: string[];
}

export interface QueryTable {
  tableId: string;
  x: number;
  y: number;
}

export interface QueryDef {
  id: string;
  name: string;
  description: string;
  tables: QueryTable[];
  columns: QbeColumn[];
  createdAt: string;
  modifiedAt: string;
}
/* ---------------------- Форми та звіти ---------------------- */

export type ControlType = 'label' | 'textBox' | 'comboBox' | 'checkBox' | 'button' | 'line' | 'rectangle';

/** Дія кнопки (спрощений аналог вбудованого макросу «Натиснення кнопки»). */
export type ButtonAction =
  | ''
  | 'firstRecord'
  | 'prevRecord'
  | 'nextRecord'
  | 'lastRecord'
  | 'newRecord'
  | 'saveRecord'
  | 'deleteRecord'
  | 'undoRecord'
  | 'findRecord'
  | 'openForm'
  | 'openReport'
  | 'previewReport'
  | 'closeForm';

/** Елемент керування форми чи звіту. Координати й розміри — у пікселях (96 точок на дюйм). */
export interface ControlDef {
  id: string;
  type: ControlType;
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Підпис (напис, кнопка) або текст напису. */
  caption?: string;
  /** Джерело елемента: ім'я поля або вираз, що починається з «=». */
  controlSource?: string;
  format?: string;
  decimalPlaces?: number | 'auto';
  /** Ідентифікатор елемента, до якого приєднано напис. */
  parentId?: string;
  fontName?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  textAlign?: 'general' | 'left' | 'center' | 'right';
  foreColor?: string;
  backColor?: string;
  backStyle?: 'normal' | 'transparent';
  borderStyle?: 'transparent' | 'solid' | 'dashes' | 'dots';
  borderColor?: string;
  borderWidth?: number;
  visible?: boolean;
  enabled?: boolean;
  locked?: boolean;
  tabStop?: boolean;
  defaultValue?: string;
  /** Підказка в рядку стану. */
  statusBarText?: string;
  /** Поле зі списком. */
  rowSourceType?: 'tableQuery' | 'valueList';
  rowSource?: string;
  boundColumn?: number;
  columnCount?: number;
  columnWidths?: string;
  limitToList?: boolean;
  /** Кнопка. */
  onClick?: ButtonAction;
  onClickArg?: string;
  /** Звіт: поточна сума. */
  runningSum?: 'no' | 'overGroup' | 'overAll';
  hideDuplicates?: boolean;
}

export interface SectionDef {
  height: number;
  visible: boolean;
  backColor: string;
  /** Колір чергування рядків (неперервна форма, звіт). Порожній — без чергування. */
  altBackColor?: string;
  forceNewPage?: 'none' | 'before' | 'after';
  keepTogether?: boolean;
  controls: ControlDef[];
}

/** Ключі розділів: formHeader/formFooter, reportHeader/reportFooter, pageHeader/pageFooter, detail, groupHeader:id, groupFooter:id. */
export type SectionKey = string;

export interface FormDef {
  id: string;
  name: string;
  description: string;
  /** Ім'я таблиці чи запиту — джерело записів. */
  recordSource: string;
  caption: string;
  defaultView: 'single' | 'continuous' | 'datasheet';
  allowEdits: boolean;
  allowAdditions: boolean;
  allowDeletions: boolean;
  dataEntry: boolean;
  recordSelectors: boolean;
  navigationButtons: boolean;
  dividingLines: boolean;
  width: number;
  sections: Record<SectionKey, SectionDef>;
  createdAt: string;
  modifiedAt: string;
}

export type TotalFn = '' | 'sum' | 'avg' | 'count' | 'min' | 'max';

/** Рівень групування або сортування звіту (область «Групування, сортування й підсумки»). */
export interface GroupLevel {
  id: string;
  /** Поле або вираз «=…». */
  field: string;
  order: 'asc' | 'desc';
  /** Рівень лише сортує записи (без розділів заголовка та примітки). */
  sortOnly: boolean;
  header: boolean;
  footer: boolean;
  keepTogether: 'no' | 'whole' | 'first';
  /** Групування за першими символами (0 — за повним значенням). */
  prefixChars?: number;
}

export interface ReportDef {
  id: string;
  name: string;
  description: string;
  recordSource: string;
  caption: string;
  width: number;
  orientation: 'portrait' | 'landscape';
  paperSize: 'A4' | 'A5' | 'Letter';
  /** Поля сторінки, пікселі. */
  margin: number;
  groups: GroupLevel[];
  sections: Record<SectionKey, SectionDef>;
  createdAt: string;
  modifiedAt: string;
}

export interface Database {
  format: 'web-access';
  version: 1;
  id: string;
  name: string;
  tables: TableDef[];
  relationships: Relationship[];
  queries: QueryDef[];
  forms: FormDef[];
  reports: ReportDef[];
  /** Розташування таблиць у вікні «Зв'язки» (лише показані таблиці). */
  relationshipLayout: Record<string, { x: number; y: number }>;
  createdAt: string;
  modifiedAt: string;
}

export type ObjectKind = 'table' | 'query' | 'form' | 'report';

/** Вид вкладки документа: об'єкт бази або службове вікно. */
export type DocKind = ObjectKind | 'relationships' | 'filter';
