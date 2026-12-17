/**
 * Формування звіту: сортування й групування записів, послідовність розділів
 * (заголовки й примітки груп, область даних), поточні суми та розбиття на сторінки.
 */
import { compare, toNumber, type Value } from '../expr/evaluate';
import { controlValue, evalExpression, type ExprScope } from './formExpr';
import { cellToValue, pageSize, reportSectionOrder, type RecordSet } from './forms';
import type { CellValue, ReportDef, SectionDef, SectionKey } from './types';

export interface Band {
  key: SectionKey;
  section: SectionDef;
  record: Record<string, CellValue> | null;
  rows: Record<string, CellValue>[];
  /** Номер рядка області даних (для чергування кольору). */
  index: number;
  top: number;
  overrides?: Record<string, Value>;
}

export interface ReportPage {
  number: number;
  bands: Band[];
}

export interface ReportLayout {
  pages: ReportPage[];
  /** Ширина й висота аркуша (у режимі звіту — висота всього вмісту). */
  width: number;
  height: number;
  margin: number;
}

const lower = (s: string) => s.trim().toLocaleLowerCase('uk');

function groupKey(r: ReportDef, level: number, rec: Record<string, CellValue>, rs: RecordSet): Value {
  const g = r.groups[level];
  const src = g.field.trim();
  let v: Value;
  if (src.startsWith('=')) v = evalExpression(src.slice(1), { record: rec, fields: rs.fields, rows: [rec] });
  else {
    const f = rs.fields.find((x) => lower(x.name) === lower(src.replace(/^\[(.*)\]$/, '$1')));
    v = f ? cellToValue(f, rec[f.name]) : null;
  }
  if (g.prefixChars && v !== null) v = String(v instanceof Date ? v.toISOString() : v).slice(0, g.prefixChars);
  return v;
}

const cmpVal = (a: Value, b: Value) => (a === null && b === null ? 0 : a === null ? -1 : b === null ? 1 : compare(a, b));

/** Послідовність розділів звіту (без розбиття на сторінки). */
export function reportBands(r: ReportDef, rs: RecordSet): Omit<Band, 'top'>[] {
  const recs = rs.rows.map((x) => x.values);
  const keys = recs.map((rec) => r.groups.map((_, l) => groupKey(r, l, rec, rs)));
  const order = recs.map((_, i) => i);
  if (r.groups.length) {
    order.sort((a, b) => {
      for (let l = 0; l < r.groups.length; l++) {
        const c = cmpVal(keys[a][l], keys[b][l]);
        if (c) return r.groups[l].order === 'asc' ? c : -c;
      }
      return a - b;
    });
  }
  const sorted = order.map((i) => recs[i]);
  const skeys = order.map((i) => keys[i]);
  const levels = r.groups.map((g, l) => ({ g, l })).filter((x) => !x.g.sortOnly);
  const same = (i: number, j: number, upTo: number) => {
    for (let l = 0; l <= upTo; l++) if (cmpVal(skeys[i][l], skeys[j][l]) !== 0) return false;
    return true;
  };
  const groupEnd = (start: number, upTo: number) => {
    let j = start;
    while (j + 1 < sorted.length && same(start, j + 1, upTo)) j++;
    return j;
  };
  const sec = (k: SectionKey) => {
    const s = r.sections[k];
    return s && s.visible !== false ? s : null;
  };

  const out: Omit<Band, 'top'>[] = [];
  const push = (key: SectionKey, record: Record<string, CellValue> | null, rows: Record<string, CellValue>[], index = 0) => {
    const s = sec(key);
    if (s) out.push({ key, section: s, record, rows, index });
  };

  push('reportHeader', sorted[0] ?? null, sorted);
  const starts = new Map<number, number>();
  for (let i = 0; i < sorted.length; i++) {
    for (const { g, l } of levels) {
      if (i === 0 || !same(i - 1, i, l)) {
        const end = groupEnd(i, l);
        starts.set(l, i);
        if (g.header) push(`groupHeader:${g.id}`, sorted[i], sorted.slice(i, end + 1));
      }
    }
    push('detail', sorted[i], [sorted[i]], i);
    for (const { g, l } of [...levels].reverse()) {
      if (i === sorted.length - 1 || !same(i, i + 1, l)) {
        const st = starts.get(l) ?? 0;
        if (g.footer) push(`groupFooter:${g.id}`, sorted[i], sorted.slice(st, i + 1));
      }
    }
  }
  push('reportFooter', sorted[sorted.length - 1] ?? null, sorted);

  // поточні суми
  const runCtls = Object.entries(r.sections).flatMap(([k, s]) => s.controls.filter((c) => c.runningSum && c.runningSum !== 'no').map((c) => ({ k, c })));
  if (runCtls.length) {
    const acc: Record<string, number> = {};
    const innermost = levels[levels.length - 1];
    const allControls = Object.values(r.sections).flatMap((s) => s.controls);
    for (const b of out) {
      if (innermost && b.key === `groupHeader:${innermost.g.id}`) {
        for (const { c } of runCtls) if (c.runningSum === 'overGroup') acc[c.id] = 0;
      }
      // скидання для груп без заголовка: на початку кожної групи найглибшого рівня
      for (const { k, c } of runCtls) {
        if (k !== b.key) continue;
        const v = controlValue({ ...c, runningSum: 'no' }, { record: b.record, rows: b.rows, fields: rs.fields, controls: allControls });
        acc[c.id] = (acc[c.id] ?? 0) + (v === null || typeof v === 'string' ? 0 : toNumber(v));
        b.overrides = { ...(b.overrides ?? {}), [c.id]: acc[c.id] };
      }
      if (innermost && b.key === 'detail' && !innermost.g.header) {
        // наступний запис починає нову групу — скинути суми «для групи»
        const idx = b.index;
        if (idx + 1 < sorted.length && !same(idx, idx + 1, innermost.l)) for (const { c } of runCtls) if (c.runningSum === 'overGroup') acc[c.id] = 0;
      }
    }
  }
  return out;
}

/** Розбиває звіт на сторінки (попередній перегляд) або формує одну довгу сторінку (режим звіту). */
export function layoutReport(r: ReportDef, rs: RecordSet, paginate: boolean): ReportLayout {
  const bands = reportBands(r, rs);
  const sec = (k: SectionKey) => {
    const s = r.sections[k];
    return s && s.visible !== false ? s : null;
  };
  const ph = sec('pageHeader');
  const pf = sec('pageFooter');
  const size = pageSize(r);
  const margin = paginate ? r.margin : 0;

  if (!paginate) {
    const page: ReportPage = { number: 1, bands: [] };
    let y = 0;
    const first = bands[0]?.key === 'reportHeader' ? bands.shift()! : null;
    if (first) {
      page.bands.push({ ...first, top: y });
      y += first.section.height;
    }
    if (ph) {
      page.bands.push({ key: 'pageHeader', section: ph, record: bands[0]?.record ?? null, rows: rs.rows.map((x) => x.values), index: 0, top: y });
      y += ph.height;
    }
    for (const b of bands) {
      page.bands.push({ ...b, top: y });
      y += b.section.height;
    }
    if (pf) {
      page.bands.push({ key: 'pageFooter', section: pf, record: null, rows: rs.rows.map((x) => x.values), index: 0, top: y });
      y += pf.height;
    }
    return { pages: [page], width: Math.max(r.width, 1), height: y, margin: 0 };
  }

  const bottom = size.h - margin - (pf?.height ?? 0);
  const pages: ReportPage[] = [];
  let page: ReportPage = { number: 1, bands: [] };
  let y = margin;
  const all = rs.rows.map((x) => x.values);
  const startPage = (first: boolean, rec: Record<string, CellValue> | null) => {
    if (!first) {
      pages.push(page);
      page = { number: pages.length + 1, bands: [] };
      y = margin;
    }
    if (ph && !(first && r.sections.reportHeader?.forceNewPage === 'after')) {
      page.bands.push({ key: 'pageHeader', section: ph, record: rec, rows: all, index: 0, top: y });
      y += ph.height;
    }
  };
  let i = 0;
  if (bands[0]?.key === 'reportHeader') {
    const b = bands[0];
    page.bands.push({ ...b, top: y });
    y += b.section.height;
    i = 1;
    if (b.section.forceNewPage === 'after') startPage(false, bands[1]?.record ?? null);
    else if (ph) {
      page.bands.push({ key: 'pageHeader', section: ph, record: bands[1]?.record ?? null, rows: all, index: 0, top: y });
      y += ph.height;
    }
  } else startPage(true, bands[0]?.record ?? null);
  const headerAtTop = () => page.bands.every((b) => b.key === 'pageHeader' || b.key === 'reportHeader');

  for (; i < bands.length; i++) {
    const b = bands[i];
    const h = b.section.height;
    if (b.section.forceNewPage === 'before' && !headerAtTop()) startPage(false, b.record);
    // заголовок групи не залишається внизу сторінки без жодного запису
    let need = h;
    if (b.key.startsWith('groupHeader')) {
      for (let j = i + 1; j < bands.length; j++) {
        need += bands[j].section.height;
        if (bands[j].key === 'detail') break;
      }
    }
    if (y + need > bottom && !headerAtTop()) startPage(false, b.record);
    page.bands.push({ ...b, top: y });
    y += h;
    if (b.section.forceNewPage === 'after' && i < bands.length - 1) startPage(false, bands[i + 1].record);
  }
  pages.push(page);
  if (pf) for (const p of pages) p.bands.push({ key: 'pageFooter', section: pf, record: null, rows: all, index: 0, top: size.h - margin - pf.height });
  return { pages, width: size.w, height: size.h, margin };
}

export function makeScope(b: Band, rs: RecordSet, r: ReportDef, page: number, pages: number): ExprScope {
  return {
    record: b.record,
    rows: b.rows,
    fields: rs.fields,
    page,
    pages,
    controls: Object.values(r.sections).flatMap((s) => s.controls),
    overrides: b.overrides,
  };
}

export { reportSectionOrder };
