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
import { newField } from './data/fieldTypes';
import { downloadDatabase, parseDatabase } from './data/storage';
import type { Database } from './data/types';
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
          title: 'Microsoft Access',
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
  if (!tab || tab.view === view || tab.kind !== 'table') return;
  if (tab.view === 'design' && tab.dirty) {
    const ok = await confirm('Спочатку потрібно зберегти таблицю.\n\nЗберегти зараз?', 'Microsoft Access', 'question');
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
  if (tab.view === 'design' && tab.dirty) {
    const name = tab.draft?.name ?? '';
    const r = await showDialog({
      title: 'Microsoft Access',
      icon: 'warning',
      message: `Зберегти зміни до структури таблиці «${name}»?`,
      buttons: [
        { label: 'Так', value: 'yes', primary: true },
        { label: 'Ні', value: 'no' },
        { label: 'Скасувати', value: 'cancel' },
      ],
    });
    if (r.button === 'cancel') return false;
    if (r.button === 'yes' && !(await saveDesign(key))) return false;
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

export async function renameObjectInteractive(tableId: string) {
  const db = getState().db;
  const t = db.tables.find((x) => x.id === tableId);
  if (!t) return;
  if (getState().tabs.some((tab) => tab.objectId === tableId)) {
    await alertError(`Неможливо перейменувати таблицю «${t.name}», поки її відкрито. Закрийте таблицю й повторіть спробу.`);
    return;
  }
  const name = await prompt('Перейменування', 'Нове ім’я таблиці:', t.name);
  if (name === null || name === t.name) return;
  try {
    setDb(renameTable(getState().db, tableId, name));
  } catch (e) {
    reportError(e);
  }
}

export async function deleteObjectInteractive(tableId: string) {
  const t = getState().db.tables.find((x) => x.id === tableId);
  if (!t) return;
  if (getState().tabs.some((tab) => tab.objectId === tableId)) {
    await alertError(`Неможливо видалити таблицю «${t.name}», поки її відкрито. Закрийте таблицю й повторіть спробу.`);
    return;
  }
  const rels = getState().db.relationships.filter((r) => r.primaryTableId === tableId || r.foreignTableId === tableId);
  const extra = rels.length ? '\n\nЗв’язки цієї таблиці з іншими таблицями також буде видалено.' : '';
  if (!(await confirm(`Видалити таблицю «${t.name}»?${extra}\n\nЦю дію неможливо скасувати.`))) return;
  closeTabsForObject(tableId);
  setDb(deleteTable(getState().db, tableId));
  setState({ selectedObjectId: null });
}

export async function copyTableInteractive(tableId: string) {
  const db = getState().db;
  const t = db.tables.find((x) => x.id === tableId);
  if (!t) return;
  const name = await prompt('Вставлення таблиці як', 'Ім’я таблиці:', `Копія ${t.name}`);
  if (name === null) return;
  try {
    const r = duplicateTable(getState().db, tableId, name, true);
    setDb(r.db);
    setState({ selectedObjectId: r.table.id });
  } catch (e) {
    reportError(e);
  }
}

/* ---------------------------- Файл ---------------------------- */

export async function newDatabase() {
  if (!(await confirm('Створити нову порожню базу даних?\n\nПоточну базу буде замінено. Щоб зберегти її, спочатку експортуйте базу у файл.'))) return;
  if (!(await closeAllTabs())) return;
  const name = await prompt('Нова база даних', 'Ім’я файлу:', 'База даних1');
  if (name === null) return;
  setState({ db: createEmptyDatabase(name.trim() || 'База даних1'), selectedObjectId: null, backstage: false });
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
  if (tab?.view === 'design') return saveDesign(tab.key);
  return Promise.resolve(true);
}
