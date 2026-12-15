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

/* ----- Об'єкти наступних етапів (поки лише зарезервовані у схемі) ----- */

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
export interface FormDef {
  id: string;
  name: string;
  [key: string]: unknown;
}
export interface ReportDef {
  id: string;
  name: string;
  [key: string]: unknown;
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
