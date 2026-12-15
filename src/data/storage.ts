import { createEmptyDatabase } from './db';
import type { Database } from './types';

const KEY = 'webaccess:db';

export function loadDatabase(storage: Storage = localStorage): Database | null {
  const raw = storage.getItem(KEY);
  if (!raw) return null;
  try {
    return parseDatabase(raw);
  } catch {
    return null;
  }
}

export function saveDatabase(db: Database, storage: Storage = localStorage): void {
  storage.setItem(KEY, serializeDatabase(db));
}

export function serializeDatabase(db: Database): string {
  return JSON.stringify(db);
}

/** Розбирає JSON бази (з localStorage або з імпортованого файлу) і доповнює відсутні розділи. */
export function parseDatabase(json: string): Database {
  const data = JSON.parse(json);
  if (!data || data.format !== 'web-access' || !Array.isArray(data.tables)) {
    throw new Error('Файл не є базою даних WebAccess.');
  }
  if (data.version > 1) throw new Error('Файл створено новішою версією WebAccess.');
  const base = createEmptyDatabase(data.name);
  return { ...base, ...data };
}

/** Завантажує базу на комп'ютер як файл .waccdb (JSON). */
export function downloadDatabase(db: Database): void {
  const blob = new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${db.name}.waccdb`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
