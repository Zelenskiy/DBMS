/** Високорівневі дії інтерфейсу: поєднують операції з базою, вкладки й діалоги. */
import {
  applyTableDesign,
  createEmptyDatabase,
  createTable,
  DataError,
  deleteTable,
  duplicateTable,
  getTable,
  renameTable,
  suggestName,
  validateObjectName,
  isNameTaken,
  type TableDesign,
} from './data/db';
import { createBusesDemo } from './data/demo';
import { newField } from './data/fieldTypes';
import { deleteQuery, duplicateQuery, newQuery, renameQuery, saveQuery, validateQuery } from './data/query';
import { downloadDatabase, parseDatabase } from './data/storage';
import { sqlToQuery } from './sql/parse';
import {
  autoForm,
  autoReport,
  blankReport,
  deleteForm,
  deleteReport,
  duplicateForm,
  duplicateReport,
  findSource,
  isFormNameTaken,
  isReportNameTaken,
  newForm,
  renameForm,
  renameReport,
  renameSourceReferences,
  saveForm,
  saveReport,
  suggestFormName,
} from './data/forms';
import type { Database, ObjectKind } from './data/types';
import {
  activeTab,
  alertError,
  alertInfo,
  closeTab,
  closeTabsForObject,
  confirm,
  getState,
  openNewTableDesign,
  openObject,
  openTab,
  prompt,
  setDb,
  setState,
  showDialog,
  updateTab,
  type ViewMode,
} from './store';

/** Подання можуть зареєструвати перевірку перед закриттям (наприклад, незбережений запис). */
const beforeCloseHooks = new Map<string, () => Promise<boolean> | boolean>();
export function registerBeforeClose(key: string, hook: (() => Promise<boolean> | boolean) | null) {
  if (hook) beforeCloseHooks.set(key, hook);
  else beforeCloseHooks.delete(key);
}

function reportError(e: unknown) {
  if (e instanceof DataError) return alertError(e.message);
  console.error(e);
  return alertError(`Неочікувана помилка: ${(e as Error).message}`);
}

/* ---------------------------- Таблиці ---------------------------- */

/** Створення → Таблиця: нова таблиця з полем ID відкривається в режимі таблиці. */
export function newTable() {
  try {
    const { db, table } = createTable(getState().db);
    setDb(db);
    openObject('table', table.id, 'datasheet');
  } catch (e) {
    reportError(e);
  }
}

/** Створення → Конструктор таблиць: ще не збережена таблиця. */
export function newTableDesign() {
  const db = getState().db;
  openNewTableDesign({ name: suggestName(db, 'Таблиця'), description: '', fields: [newField('')], primaryKey: [] });
}

export function tableToDesign(db: Database, tableId: string): TableDesign {
  const t = getTable(db, tableId);
  return {
    name: t.name,
    description: t.description,
    fields: t.fields.map((f) => ({ ...f })),
    primaryKey: [...t.primaryKey],
  };
}

/** Порожні рядки конструктора (без імені поля) не зберігаються. */
function cleanDesign(d: TableDesign): TableDesign {
  const fields = d.fields.filter((f) => f.name.trim() !== '');
  return { ...d, fields, primaryKey: d.primaryKey.filter((id) => fields.some((f) => f.id === id)) };
}

/** Зберігає структуру таблиці з вкладки конструктора. Повертає false, якщо збереження скасовано. */
export async function saveDesign(tabKey: string): Promise<boolean> {
  const tab = getState().tabs.find((t) => t.key === tabKey);
  if (!tab?.draft) return true;
  let design = cleanDesign(tab.draft);
  if (design.fields.length === 0) {
    await alertError('Таблиця повинна містити принаймні одне поле.');
    return false;
  }
  try {
    if (!tab.objectId) {
      // Нова таблиця: запитуємо ім'я, як «Зберегти як» в Access.
      let name: string | null = design.name;
      for (;;) {
        name = await prompt('Зберегти як', 'Ім’я таблиці:', name);
        if (name === null) return false;
        const err = validateObjectName(name) ?? (isNameTaken(getState().db, name) ? `Об’єкт з ім’ям «${name}» уже існує.` : null);
        if (!err) break;
        await alertError(err);
      }
      design = { ...design, name };
      if (design.primaryKey.length === 0) {
        const r = await showDialog({
          title: 'WebAccess',
          icon: 'warning',
          message:
            'Первинний ключ не визначено.\n\nХоча первинний ключ не є обов’язковим, його настійно рекомендується визначити. Він потрібен для створення зв’язків між цією таблицею та іншими таблицями в базі даних.\n\nСтворити первинний ключ зараз?',
          buttons: [
            { label: 'Так', value: 'yes', primary: true },
            { label: 'Ні', value: 'no' },
            { label: 'Скасувати', value: 'cancel' },
          ],
        });
        if (r.button === 'cancel') return false;
        if (r.button === 'yes') {
          const auto = design.fields.find((f) => f.type === 'autoNumber');
          if (auto) design = { ...design, primaryKey: [auto.id] };
          else {
            const id = newField(design.fields.some((f) => f.name.toLowerCase() === 'id') ? 'Код' : 'ID', 'autoNumber');
            design = { ...design, fields: [id, ...design.fields], primaryKey: [id.id] };
          }
        }
      }
      const { db, table } = createTable(getState().db, design);
      setDb(db);
      updateTab(tabKey, { objectId: table.id, draft: tableToDesign(db, table.id), dirty: false });
      setState({ selectedObjectId: table.id });
      return true;
    }
    const res = applyTableDesign(getState().db, tab.objectId, design);
    if (res.warnings.length) {
      const ok = await confirm(
        `Під час зміни структури деякі дані може бути втрачено:\n\n${res.warnings.join('\n')}\n\nПродовжити?`,
      );
      if (!ok) return false;
    }
    setDb(res.db);
    updateTab(tabKey, { draft: tableToDesign(res.db, tab.objectId), dirty: false });
    return true;
  } catch (e) {
    await reportError(e);
    return false;
  }
}

/** Перемикає подання активної вкладки (Режим таблиці ⇄ Конструктор). */
export async function switchView(view: ViewMode, tabKey = getState().activeKey) {
  const tab = getState().tabs.find((t) => t.key === tabKey);
  if (!tab || tab.view === view) return;
  if (tab.kind === 'query') {
    if (!(await applySqlDraft(tab.key))) return;
    // запит можна виконати й без збереження, як в Access
    updateTab(tab.key, { view, runSeq: (tab.runSeq ?? 0) + 1 });
    return;
  }
  if (tab.kind === 'form' || tab.kind === 'report') {
    if (tab.view === 'form' || tab.view === 'datasheet') {
      const hook = beforeCloseHooks.get(tab.key);
      if (hook && !(await hook())) return;
    }
    updateTab(tab.key, {
      view,
      returnView: view === 'preview' ? (tab.view === 'preview' ? tab.returnView : tab.view) : undefined,
      showProps: view === 'design' ? (tab.showProps ?? true) : tab.showProps,
      runSeq: (tab.runSeq ?? 0) + 1,
    });
    return;
  }
  if (tab.kind !== 'table') return;
  if (tab.view === 'design' && tab.dirty) {
    const ok = await confirm('Спочатку потрібно зберегти таблицю.\n\nЗберегти зараз?', 'WebAccess', 'question');
    if (!ok || !(await saveDesign(tab.key))) return;
  }
  if (tab.view === 'datasheet') {
    const hook = beforeCloseHooks.get(tab.key);
    if (hook && !(await hook())) return;
  }
  const fresh = getState().tabs.find((t) => t.key === tab.key);
  if (!fresh?.objectId) return;
  updateTab(tab.key, {
    view,
    draft: view === 'design' ? tableToDesign(getState().db, fresh.objectId) : undefined,
    dirty: false,
  });
}

export async function requestCloseTab(key: string): Promise<boolean> {
  const tab = getState().tabs.find((t) => t.key === key);
  if (!tab) return true;
  if (tab.dirty && tab.kind !== 'filter' && (tab.kind === 'query' || tab.kind === 'form' || tab.kind === 'report' || tab.view === 'design')) {
    const isQuery = tab.kind === 'query';
    const name = (isQuery ? tab.queryDraft?.name : tab.kind === 'form' ? tab.formDraft?.name : tab.kind === 'report' ? tab.reportDraft?.name : tab.draft?.name) ?? '';
    const what = isQuery ? 'запиту' : tab.kind === 'form' ? 'форми' : tab.kind === 'report' ? 'звіту' : 'таблиці';
    if (tab.kind === 'form' || tab.kind === 'report') {
      // спершу дати режиму форми зберегти поточний запис
      const hook = beforeCloseHooks.get(key);
      if (hook && !(await hook())) return false;
    }
    const r = await showDialog({
      title: 'WebAccess',
      icon: 'warning',
      message: `Зберегти зміни до структури ${what} «${name}»?`,
      buttons: [
        { label: 'Так', value: 'yes', primary: true },
        { label: 'Ні', value: 'no' },
        { label: 'Скасувати', value: 'cancel' },
      ],
    });
    if (r.button === 'cancel') return false;
    if (r.button === 'yes' && !(await (isQuery ? saveQueryTab(key) : tab.kind === 'form' ? saveFormTab(key) : tab.kind === 'report' ? saveReportTab(key) : saveDesign(key)))) return false;
  }
  const hook = beforeCloseHooks.get(key);
  if (hook && !(await hook())) return false;
  beforeCloseHooks.delete(key);
  closeTab(key);
  return true;
}

export async function closeAllTabs(): Promise<boolean> {
  for (const t of [...getState().tabs]) {
    if (!(await requestCloseTab(t.key))) return false;
  }
  return true;
}

const KIND_NAMES: Record<ObjectKind, { one: string; acc: string }> = {
  table: { one: 'таблиця', acc: 'таблицю' },
  query: { one: 'запит', acc: 'запит' },
  form: { one: 'форма', acc: 'форму' },
  report: { one: 'звіт', acc: 'звіт' },
};

function findObject(kind: ObjectKind, id: string) {
  const db = getState().db;
  const list = kind === 'table' ? db.tables : kind === 'query' ? db.queries : kind === 'form' ? db.forms : db.reports;
  return list.find((x) => x.id === id);
}

export async function renameObjectInteractive(id: string, kind: ObjectKind = 'table') {
  const obj = findObject(kind, id);
  if (!obj) return;
  const k = KIND_NAMES[kind];
  if (getState().tabs.some((tab) => tab.objectId === id)) {
    await alertError(`Неможливо перейменувати ${k.acc} «${obj.name}», поки ${kind === 'table' ? 'її' : 'його'} відкрито. Закрийте об’єкт і повторіть спробу.`);
    return;
  }
  const name = await prompt('Перейменування', `Нове ім’я (${k.one}):`, obj.name);
  if (name === null || name === obj.name) return;
  try {
    const db = getState().db;
    if (kind === 'form') setDb(renameForm(db, id, name));
    else if (kind === 'report') setDb(renameReport(db, id, name));
    else setDb(renameSourceReferences(kind === 'table' ? renameTable(db, id, name) : renameQuery(db, id, name), obj.name, name.trim()));
  } catch (e) {
    reportError(e);
  }
}

export async function deleteObjectInteractive(id: string, kind: ObjectKind = 'table') {
  const obj = findObject(kind, id);
  if (!obj) return;
  const k = KIND_NAMES[kind];
  if (getState().tabs.some((tab) => tab.objectId === id)) {
    await alertError(`Неможливо видалити ${k.acc} «${obj.name}», поки ${kind === 'table' ? 'її' : 'його'} відкрито. Закрийте об’єкт і повторіть спробу.`);
    return;
  }
  let extra = '';
  if (kind === 'table') {
    const rels = getState().db.relationships.filter((r) => r.primaryTableId === id || r.foreignTableId === id);
    if (rels.length) extra = '\n\nЗв’язки цієї таблиці з іншими таблицями також буде видалено.';
  }
  if (!(await confirm(`Видалити ${k.acc} «${obj.name}»?${extra}\n\nЦю дію неможливо скасувати.`))) return;
  closeTabsForObject(id);
  const db = getState().db;
  setDb(kind === 'table' ? deleteTable(db, id) : kind === 'query' ? deleteQuery(db, id) : kind === 'form' ? deleteForm(db, id) : deleteReport(db, id));
  setState({ selectedObjectId: null });
}

export async function copyObjectInteractive(id: string, kind: ObjectKind = 'table') {
  const obj = findObject(kind, id);
  if (!obj) return;
  const name = await prompt('Вставлення як', 'Ім’я об’єкта:', `Копія ${obj.name}`);
  if (name === null) return;
  try {
    const db = getState().db;
    if (kind === 'form' || kind === 'report') {
      const r = kind === 'form' ? duplicateForm(db, id, name) : duplicateReport(db, id, name);
      setDb(r.db);
      setState({ selectedObjectId: 'form' in r ? r.form.id : r.report.id });
      return;
    }
    const r = kind === 'table' ? duplicateTable(db, id, name, true) : duplicateQuery(db, id, name);
    setDb(r.db);
    setState({ selectedObjectId: 'table' in r ? r.table.id : r.query.id });
  } catch (e) {
    reportError(e);
  }
}

/* ---------------------------- Запити ---------------------------- */

/** Створення → Макет запиту: новий незбережений запит у конструкторі. */
export function newQueryDesign() {
  const db = getState().db;
  openTab({ kind: 'query', view: 'design', queryDraft: newQuery(suggestName(db, 'Запит')), dirty: true });
}

/** Зберігає запит з вкладки; для нового запиту запитує ім'я. */
/** Переносить текст, змінений у режимі SQL, у бланк запиту; при помилці показує її. */
export async function applySqlDraft(tabKey: string): Promise<boolean> {
  const tab = getState().tabs.find((t) => t.key === tabKey);
  if (!tab?.queryDraft || tab.sqlDraft === undefined) return true;
  try {
    const q = sqlToQuery(getState().db, tab.sqlDraft, tab.queryDraft);
    updateTab(tabKey, { queryDraft: q, sqlDraft: undefined });
    return true;
  } catch (e) {
    await alertError(`Помилка в інструкції SQL.\n\n${(e as Error).message}`);
    return false;
  }
}

export async function saveQueryTab(tabKey: string): Promise<boolean> {
  if (!(await applySqlDraft(tabKey))) return false;
  const tab = getState().tabs.find((t) => t.key === tabKey);
  if (!tab?.queryDraft) return true;
  let q = tab.queryDraft;
  try {
    if (!tab.objectId) {
      let name: string | null = q.name;
      for (;;) {
        name = await prompt('Зберегти як', 'Ім’я запиту:', name);
        if (name === null) return false;
        const err = validateObjectName(name) ?? (isNameTaken(getState().db, name) ? `Об’єкт з ім’ям «${name}» уже існує.` : null);
        if (!err) break;
        await alertError(err);
      }
      q = { ...q, name: name.trim() };
    }
    setDb(saveQuery(getState().db, q));
    updateTab(tabKey, { objectId: q.id, queryDraft: q, dirty: false });
    setState({ selectedObjectId: q.id });
    return true;
  } catch (e) {
    await reportError(e);
    return false;
  }
}

/* ---------------------------- Розширений фільтр ---------------------------- */

/** Основне → Додатково → Розширений фільтр/сортування: бланк фільтра для активної таблиці. */
export function openAdvancedFilter() {
  const tab = activeTab();
  if (!tab || tab.kind !== 'table' || tab.view !== 'datasheet' || !tab.objectId) return;
  const existing = getState().tabs.find((t) => t.kind === 'filter' && t.parentKey === tab.key);
  if (existing) {
    setState({ activeKey: existing.key });
    return;
  }
  const table = getTable(getState().db, tab.objectId);
  const q = newQuery(`${table.name}Фільтр1`);
  q.tables = [{ tableId: table.id, x: 20, y: 12 }];
  q.columns = (tab.advFilter ?? []).map((c) => ({ ...c }));
  openTab({ kind: 'filter', view: 'design', queryDraft: q, parentKey: tab.key, objectId: undefined });
}

/** «Застосувати фільтр» на вкладці розширеного фільтра. */
export async function applyAdvancedFilter(filterKey: string) {
  const ft = getState().tabs.find((t) => t.key === filterKey);
  const parent = getState().tabs.find((t) => t.key === ft?.parentKey);
  if (!ft?.queryDraft) return;
  if (!parent) {
    await alertError('Таблицю, до якої належить цей фільтр, закрито.');
    return;
  }
  const columns = ft.queryDraft.columns.filter((c) => c.field.trim());
  try {
    validateQuery({ ...ft.queryDraft, columns });
  } catch (e) {
    await reportError(e);
    return;
  }
  updateTab(parent.key, { advFilter: columns, filterOn: columns.length > 0, sort: [] });
  setState({ activeKey: parent.key });
}

/* ---------------------------- Файл ---------------------------- */

export async function newDatabase() {
  if (!(await confirm('Створити нову порожню базу даних?\n\nПоточну базу буде замінено. Щоб зберегти її, спочатку експортуйте базу у файл.'))) return;
  if (!(await closeAllTabs())) return;
  const name = await prompt('Нова база даних', 'Ім’я файлу:', 'База даних1');
  if (name === null) return;
  setState({ db: createEmptyDatabase(name.trim() || 'База даних1'), selectedObjectId: null, backstage: false });
}

export async function openDemoDatabase() {
  if (!(await confirm('Відкрити навчальну базу «Автобуси та маршрути» з підручника?\n\nПоточну базу в браузері буде замінено. Щоб зберегти її, спочатку збережіть базу у файл.'))) return;
  if (!(await closeAllTabs())) return;
  setState({ db: createBusesDemo(), selectedObjectId: null, backstage: false });
}

export function exportDatabase() {
  downloadDatabase(getState().db);
}

export async function importDatabaseFile(file: File) {
  let db: Database;
  try {
    db = parseDatabase(await file.text());
  } catch (e) {
    await alertError(`Не вдалося відкрити файл «${file.name}».\n\n${(e as Error).message}`);
    return;
  }
  if (!(await confirm(`Відкрити базу «${db.name}» з файлу?\n\nПоточну базу в браузері буде замінено.`))) return;
  if (!(await closeAllTabs())) return;
  setState({ db, selectedObjectId: null, backstage: false });
  alertInfo(`Базу даних «${db.name}» відкрито: таблиць — ${db.tables.length}.`);
}

export async function renameDatabase() {
  const name = await prompt('Властивості бази даних', 'Ім’я бази даних:', getState().db.name);
  if (name && name.trim()) setDb({ ...getState().db, name: name.trim() });
}

export function saveActive() {
  const tab = activeTab();
  if (tab?.kind === 'query') return saveQueryTab(tab.key);
  if (tab?.kind === 'form') return saveFormTab(tab.key);
  if (tab?.kind === 'report') return saveReportTab(tab.key);
  if (tab?.kind === 'table' && tab.view === 'design') return saveDesign(tab.key);
  return Promise.resolve(true);
}

/* ---------------------------- Форми та звіти ---------------------------- */

/** Таблиця чи запит, вибрані в області навігації (або відкриті в активній вкладці). */
function selectedSourceName(): string | null {
  const st = getState();
  const id = st.selectedObjectId ?? activeTab()?.objectId;
  const t = st.db.tables.find((x) => x.id === id);
  if (t) return t.name;
  const q = st.db.queries.find((x) => x.id === id);
  return q ? q.name : null;
}

async function needSource(): Promise<string | null> {
  const src = selectedSourceName();
  if (!src) {
    await alertInfo('Виберіть таблицю або запит в області навігації, а потім натисніть цю кнопку ще раз.\n\nФорму чи звіт буде створено на основі вибраного об’єкта.', 'Створення');
    return null;
  }
  return src;
}

/** Створення → Форма / Кілька елементів / Таблиця: автоматична форма для вибраної таблиці чи запиту. */
export async function createAutoForm(layout: 'columnar' | 'tabular' | 'datasheet' = 'columnar') {
  const src = await needSource();
  if (!src) return;
  const db = getState().db;
  const f = autoForm(db, src, layout, suggestFormName(db, src, 'form'));
  openTab({ kind: 'form', view: layout === 'datasheet' ? 'datasheet' : 'form', formDraft: f, dirty: true });
}

/** Створення → Конструктор форм / Пуста форма. */
export function newFormDesign(blank = false) {
  const db = getState().db;
  const f = newForm(suggestFormName(db, 'Форма', 'form'));
  openTab({ kind: 'form', view: 'design', formDraft: f, dirty: true, showProps: !blank, showFields: blank });
}

/** Створення → Звіт: табличний звіт для вибраної таблиці чи запиту. */
export async function createAutoReport() {
  const src = await needSource();
  if (!src) return;
  const db = getState().db;
  const r = autoReport(db, src, suggestFormName(db, src, 'report'));
  openTab({ kind: 'report', view: 'report', reportDraft: r, dirty: true });
}

/** Створення → Конструктор звітів / Пустий звіт. */
export function newReportDesign(blank = false) {
  const db = getState().db;
  const r = blankReport(suggestFormName(db, 'Звіт', 'report'));
  openTab({ kind: 'report', view: 'design', reportDraft: r, dirty: true, showProps: !blank, showFields: blank });
}

async function askObjectName(label: string, initial: string, taken: (n: string) => boolean): Promise<string | null> {
  let name: string | null = initial;
  for (;;) {
    name = await prompt('Зберегти як', label, name);
    if (name === null) return null;
    const err = validateObjectName(name) ?? (taken(name.trim()) ? `Об’єкт з ім’ям «${name.trim()}» уже існує.` : null);
    if (!err) return name.trim();
    await alertError(err);
  }
}

export async function saveFormTab(tabKey: string): Promise<boolean> {
  const tab = getState().tabs.find((t) => t.key === tabKey);
  if (!tab?.formDraft) return true;
  let f = tab.formDraft;
  try {
    if (!tab.objectId) {
      const name = await askObjectName('Ім’я форми:', f.name, (n) => isFormNameTaken(getState().db, n));
      if (name === null) return false;
      f = { ...f, name };
    }
    setDb(saveForm(getState().db, f));
    updateTab(tabKey, { objectId: f.id, formDraft: f, dirty: false });
    setState({ selectedObjectId: f.id });
    return true;
  } catch (e) {
    await reportError(e);
    return false;
  }
}

export async function saveReportTab(tabKey: string): Promise<boolean> {
  const tab = getState().tabs.find((t) => t.key === tabKey);
  if (!tab?.reportDraft) return true;
  let r = tab.reportDraft;
  try {
    if (!tab.objectId) {
      const name = await askObjectName('Ім’я звіту:', r.name, (n) => isReportNameTaken(getState().db, n));
      if (name === null) return false;
      r = { ...r, name };
    }
    setDb(saveReport(getState().db, r));
    updateTab(tabKey, { objectId: r.id, reportDraft: r, dirty: false });
    setState({ selectedObjectId: r.id });
    return true;
  } catch (e) {
    await reportError(e);
    return false;
  }
}

/** Відкриває форму чи звіт за іменем (дії кнопок «Відкрити форму» / «Відкрити звіт»). */
export async function openByName(kind: 'form' | 'report', name: string, view?: ViewMode) {
  const db = getState().db;
  const list = kind === 'form' ? db.forms : db.reports;
  const obj = list.find((x) => x.name.toLocaleLowerCase('uk') === name.trim().toLocaleLowerCase('uk'));
  if (!obj) {
    await alertError(`${kind === 'form' ? 'Форму' : 'Звіт'} «${name}» не знайдено.`);
    return;
  }
  openObject(kind, obj.id, view ?? (kind === 'form' ? 'form' : 'report'));
}

/** Друкує звіт: відкриває попередній перегляд і викликає діалог друку браузера. */
export function printReportById(id: string) {
  openObject('report', id, 'preview');
  setTimeout(() => window.print(), 400);
}

export { findSource };
