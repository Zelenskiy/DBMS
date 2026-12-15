import type { CellValue, Row } from './types';

export class DataError extends Error {
  constructor(
    message: string,
    public fieldId?: string,
  ) {
    super(message);
  }
}

/** Ключ для порівняння значень як в Access: текст без урахування регістру. */
export const normKey = (v: CellValue | undefined) =>
  v === null || v === undefined ? 'null' : typeof v === 'string' ? 's:' + v.toLocaleLowerCase('uk') : typeof v + ':' + String(v);

export const rowKey = (r: Row, ids: string[]) => ids.map((id) => normKey(r[id] ?? null)).join('\u0001');

export const hasNull = (r: Row, ids: string[]) => ids.some((id) => r[id] === null || r[id] === undefined);
