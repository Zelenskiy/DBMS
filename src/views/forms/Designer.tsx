import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { saveFormTab, saveReportTab } from '../../actions';
import {
  CM,
  allControls,
  formSectionOrder,
  newControl,
  newSection,
  nextControlName,
  reportSectionOrder,
  sectionLabel,
  sourceFields,
  uniqueControlName,
  THEME,
} from '../../data/forms';
import type { ControlDef, ControlType, FieldDef, FormDef, ReportDef, SectionDef } from '../../data/types';
import { confirm, setCommands, showDialog, updateTab, useAppState, type DocTab } from '../../store';
import { ContextMenu, type MenuState } from '../../ui/ContextMenu';
import { setDesignerBus } from './bus';
import { FieldList } from './FieldList';
import { GroupPane } from './GroupPane';
import { PropertySheet } from './PropertySheet';
import { controlStyle, LineShape, textAlign } from './render';

export type Def = FormDef | ReportDef;
type Box = { left: number; top: number; width: number; height: number };
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const GRID = CM / 10;
const RULER = 18;
const snap = (v: number, on: boolean) => (on ? Math.round(v / GRID) * GRID : Math.round(v));

let clipboard: ControlDef[] = [];

/** Повертає копію об'єкта, у якій функція змінює (або видаляє — null) елементи керування. */
export function mapControls(def: Def, fn: (c: ControlDef, key: string) => ControlDef | null): Def {
  const sections: Record<string, SectionDef> = {};
  for (const [k, s] of Object.entries(def.sections)) {
    sections[k] = { ...s, controls: s.controls.map((c) => fn(c, k)).filter((c): c is ControlDef => c !== null) };
  }
  return { ...def, sections } as Def;
}

export function findControl(def: Def, id: string): { key: string; c: ControlDef } | null {
  for (const [k, s] of Object.entries(def.sections)) {
    const c = s.controls.find((x) => x.id === id);
    if (c) return { key: k, c };
  }
  return null;
}

function addControls(def: Def, key: string, list: ControlDef[]): Def {
  const s = def.sections[key];
  return { ...def, sections: { ...def.sections, [key]: { ...s, controls: [...s.controls, ...list] } } } as Def;
}

function controlContent(c: ControlDef): ReactNode {
  switch (c.type) {
    case 'label':
    case 'button':
      return c.caption;
    case 'textBox':
      return c.controlSource?.trim() ? c.controlSource : 'Вільний';
    case 'comboBox':
      return (
        <>
          <span className="dz-combo-text">{c.controlSource?.trim() ? c.controlSource : 'Вільний'}</span>
          <span className="dz-combo-arrow">▾</span>
        </>
      );
    case 'checkBox':
      return <span className="fc-checkmark" />;
    case 'line':
      return <LineShape c={c} />;
    default:
      return null;
  }
}

/** Конструктор форм і звітів: розділи з сіткою, лінійки, елементи керування, області властивостей і полів. */
export function DesignerView({ tab, active, kind }: { tab: DocTab; active: boolean; kind: 'form' | 'report' }) {
  const def = (kind === 'form' ? tab.formDraft : tab.reportDraft) as Def;
  const db = useAppState((s) => s.db);
  const [sel, setSel] = useState<string[]>([]);
  const [selObj, setSelObj] = useState<string>('def');
  const [drag, setDrag] = useState<null | { dx: number; dy: number; dw: number; dh: number; handle?: Handle; ids: string[] }>(null);
  const [marquee, setMarquee] = useState<null | { key: string; x0: number; y0: number; x1: number; y1: number }>(null);
  const [secDrag, setSecDrag] = useState<null | { key: string; h: number }>(null);
  const [widthDrag, setWidthDrag] = useState<number | null>(null);
  const [editing, setEditing] = useState<null | { id: string; text: string }>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const history = useRef<Def[]>([]);
  const future = useRef<Def[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const defRef = useRef(def);
  defRef.current = def;

  const order = kind === 'form' ? formSectionOrder(def as FormDef) : reportSectionOrder(def as ReportDef);
  const fields = useMemo(() => sourceFields(db, def.recordSource), [db, def.recordSource]);
  const groups = kind === 'report' ? (def as ReportDef).groups : [];

  const commit = (next: Def, record = true) => {
    if (record) {
      history.current.push(defRef.current);
      if (history.current.length > 60) history.current.shift();
      future.current = [];
    }
    defRef.current = next;
    updateTab(tab.key, kind === 'form' ? { formDraft: next as FormDef, dirty: true } : { reportDraft: next as ReportDef, dirty: true });
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    future.current.push(defRef.current);
    commit(prev, false);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    history.current.push(defRef.current);
    commit(next, false);
  };

  const selected = useMemo(() => sel.map((id) => findControl(def, id)?.c).filter((c): c is ControlDef => !!c), [sel, def]);

  const select = (ids: string[], obj?: string) => {
    setSel(ids);
    setSelObj(obj ?? (ids[0] ? ids[0] : 'def'));
  };

  const patchSelected = (patch: Partial<ControlDef>) => {
    if (!sel.length) return;
    commit(mapControls(def, (c) => (sel.includes(c.id) ? { ...c, ...patch } : c)));
  };

  const deleteSelected = () => {
    if (!sel.length) return;
    const ids = new Set(sel);
    // разом з елементом видаляється приєднаний до нього напис
    for (const c of allControls(def)) if (c.parentId && ids.has(c.parentId)) ids.add(c.id);
    commit(mapControls(def, (c) => (ids.has(c.id) ? null : c.parentId && ids.has(c.parentId) ? null : c)));
    select([]);
  };

  const sectionOf = (id: string) => findControl(def, id)?.key;

  const addTitle = () => {
    const key = kind === 'form' ? 'formHeader' : 'reportHeader';
    let next: Def = def;
    if (!def.sections[key]) {
      const footKey = kind === 'form' ? 'formFooter' : 'reportFooter';
      next = { ...def, sections: { ...def.sections, [key]: newSection(1.4 * CM, { backColor: kind === 'form' ? THEME.header : '#ffffff' }), [footKey]: def.sections[footKey] ?? newSection(kind === 'form' ? 0 : 0.8 * CM) } } as Def;
    }
    const existing = next.sections[key].controls.find((c) => c.name === 'Заголовок');
    if (existing) {
      select([existing.id]);
      commit(next);
      return;
    }
    const t = newControl('label', {
      name: uniqueControlName(next, 'Заголовок'),
      caption: def.name,
      left: 0.3 * CM,
      top: 0.25 * CM,
      width: 8 * CM,
      height: 0.9 * CM,
      fontSize: 18,
      foreColor: THEME.title,
    });
    commit(addControls(next, key, [t]));
    select([t.id]);
  };

  const addDateTime = () => {
    const key = kind === 'form' ? 'formHeader' : 'reportHeader';
    let next: Def = def;
    if (!def.sections[key]) {
      const footKey = kind === 'form' ? 'formFooter' : 'reportFooter';
      next = { ...def, sections: { ...def.sections, [key]: newSection(1.4 * CM, { backColor: kind === 'form' ? THEME.header : '#ffffff' }), [footKey]: def.sections[footKey] ?? newSection(0) } } as Def;
    }
    const base = { width: 5 * CM, height: 0.5 * CM, left: Math.max(0, def.width - 5.3 * CM), textAlign: 'right' as const, borderStyle: 'transparent' as const, backStyle: 'transparent' as const };
    const d = newControl('textBox', { ...base, name: uniqueControlName(next, 'Авто_Дата'), controlSource: '=Date()', format: 'longDate', top: 0.1 * CM });
    const t = newControl('textBox', { ...base, name: uniqueControlName(next, 'Авто_Час'), controlSource: '=Time()', format: 'longTime', top: 0.65 * CM });
    const sec = next.sections[key];
    next = { ...next, sections: { ...next.sections, [key]: { ...sec, height: Math.max(sec.height, 1.3 * CM) } } } as Def;
    commit(addControls(next, key, [d, t]));
    select([d.id, t.id]);
  };

  const addPageNumbers = async () => {
    const r = await showDialog({
      title: 'Номери сторінок',
      message: 'Формат: «Сторінка N з M».\n\nДе розташувати номери сторінок?',
      icon: 'question',
      buttons: [
        { label: 'Нижній колонтитул', value: 'bottom', primary: true },
        { label: 'Верхній колонтитул', value: 'top' },
        { label: 'Скасувати', value: 'cancel' },
      ],
    });
    if (r.button === 'cancel') return;
    const key = r.button === 'top' ? 'pageHeader' : 'pageFooter';
    let next: Def = def;
    if (!def.sections.pageHeader || !def.sections.pageFooter) {
      next = { ...def, sections: { ...def.sections, pageHeader: def.sections.pageHeader ?? newSection(0.8 * CM), pageFooter: def.sections.pageFooter ?? newSection(0.8 * CM) } } as Def;
    }
    const c = newControl('textBox', {
      name: uniqueControlName(next, 'Текст_Сторінка'),
      controlSource: '="Сторінка " & [Page] & " з " & [Pages]',
      left: def.width / 2 - 3 * CM,
      top: 0.15 * CM,
      width: 6 * CM,
      height: 0.5 * CM,
      textAlign: 'center',
      borderStyle: 'transparent',
      backStyle: 'transparent',
    });
    commit(addControls(next, key, [c]));
    select([c.id]);
  };

  const togglePair = async (head: string, foot: string, hHeight: number, fHeight: number) => {
    if (def.sections[head] || def.sections[foot]) {
      const n = (def.sections[head]?.controls.length ?? 0) + (def.sections[foot]?.controls.length ?? 0);
      if (n && !(await confirm(`Видалення цих розділів призведе до видалення всіх елементів керування в них (${n}).\n\nПродовжити?`))) return;
      const sections = { ...def.sections };
      delete sections[head];
      delete sections[foot];
      commit({ ...def, sections } as Def);
      select([]);
    } else {
      commit({ ...def, sections: { ...def.sections, [head]: newSection(hHeight, { backColor: head === 'formHeader' ? THEME.header : '#ffffff' }), [foot]: newSection(fHeight) } } as Def);
    }
  };

  const alignSel = (side: 'left' | 'right' | 'top' | 'bottom') => {
    if (selected.length < 2) return;
    const v =
      side === 'left'
        ? Math.min(...selected.map((c) => c.left))
        : side === 'top'
          ? Math.min(...selected.map((c) => c.top))
          : side === 'right'
            ? Math.max(...selected.map((c) => c.left + c.width))
            : Math.max(...selected.map((c) => c.top + c.height));
    commit(
      mapControls(def, (c) => {
        if (!sel.includes(c.id)) return c;
        if (side === 'left') return { ...c, left: v };
        if (side === 'top') return { ...c, top: v };
        if (side === 'right') return { ...c, left: v - c.width };
        return { ...c, top: v - c.height };
      }),
    );
  };
  const sizeSel = (dim: 'height' | 'width') => {
    if (selected.length < 2) return;
    const v = Math.max(...selected.map((c) => c[dim]));
    commit(mapControls(def, (c) => (sel.includes(c.id) ? { ...c, [dim]: v } : c)));
  };
  const reorder = (front: boolean) => {
    const sections: Record<string, SectionDef> = {};
    for (const [k, s] of Object.entries(def.sections)) {
      const a = s.controls.filter((c) => !sel.includes(c.id));
      const b = s.controls.filter((c) => sel.includes(c.id));
      sections[k] = { ...s, controls: front ? [...a, ...b] : [...b, ...a] };
    }
    commit({ ...def, sections } as Def);
  };

  const copySel = () => {
    const ids = new Set(sel);
    clipboard = allControls(def)
      .filter((c) => ids.has(c.id) || (c.parentId && ids.has(c.parentId)))
      .map((c) => structuredClone(c));
  };
  const paste = () => {
    if (!clipboard.length) return;
    const key = (sel[0] && sectionOf(sel[0])) || (selObj.startsWith('section:') ? selObj.slice(8) : 'detail');
    if (!def.sections[key]) return;
    const idMap = new Map<string, string>();
    const names: string[] = [];
    const copies = clipboard.map((c) => {
      const n = newControl(c.type);
      idMap.set(c.id, n.id);
      const name = nextControlName(def, c.type, names);
      names.push(name);
      return { ...c, id: n.id, name, left: c.left + GRID * 3, top: c.top + GRID * 3 };
    });
    for (const c of copies) if (c.parentId) c.parentId = idMap.get(c.parentId);
    commit(addControls(def, key, copies));
    select(copies.filter((c) => !c.parentId || !idMap.has(c.parentId ?? '')).map((c) => c.id));
  };

  /* --- команди стрічки --- */
  useEffect(() => {
    if (!active) return;
    const one = selected.length > 0;
    const allBold = one && selected.every((c) => c.bold);
    setCommands({
      save: { run: () => (kind === 'form' ? saveFormTab(tab.key) : saveReportTab(tab.key)) },
      propertySheet: { run: () => updateTab(tab.key, { showProps: !tab.showProps }), active: !!tab.showProps },
      fieldList: { run: () => updateTab(tab.key, { showFields: !tab.showFields }), active: !!tab.showFields },
      ...(kind === 'report' ? { groupSort: { run: () => updateTab(tab.key, { showGroupPane: !tab.showGroupPane }), active: !!tab.showGroupPane } } : {}),
      addTitle: { run: addTitle },
      addDateTime: { run: addDateTime },
      ...(kind === 'report' ? { addPageNumbers: { run: addPageNumbers } } : {}),
      alignControlsLeft: { run: () => alignSel('left'), enabled: selected.length > 1 },
      alignControlsRight: { run: () => alignSel('right'), enabled: selected.length > 1 },
      alignControlsTop: { run: () => alignSel('top'), enabled: selected.length > 1 },
      alignControlsBottom: { run: () => alignSel('bottom'), enabled: selected.length > 1 },
      sizeToTallest: { run: () => sizeSel('height'), enabled: selected.length > 1 },
      sizeToWidest: { run: () => sizeSel('width'), enabled: selected.length > 1 },
      bringToFront: { run: () => reorder(true), enabled: one },
      sendToBack: { run: () => reorder(false), enabled: one },
      deleteControls: { run: deleteSelected, enabled: one },
      selectAll: { run: () => select(allControls(def).map((c) => c.id)) },
      bold: { run: () => patchSelected({ bold: !allBold }), enabled: one, active: allBold },
      italic: { run: () => patchSelected({ italic: !(one && selected.every((c) => c.italic)) }), enabled: one, active: one && selected.every((c) => c.italic) },
      underline: { run: () => patchSelected({ underline: !(one && selected.every((c) => c.underline)) }), enabled: one, active: one && selected.every((c) => c.underline) },
      alignLeft: { run: () => patchSelected({ textAlign: 'left' }), enabled: one, active: one && selected.every((c) => c.textAlign === 'left') },
      alignCenter: { run: () => patchSelected({ textAlign: 'center' }), enabled: one, active: one && selected.every((c) => c.textAlign === 'center') },
      alignRight: { run: () => patchSelected({ textAlign: 'right' }), enabled: one, active: one && selected.every((c) => c.textAlign === 'right') },
      ...(kind === 'form'
        ? { formHeaderFooter: { run: () => togglePair('formHeader', 'formFooter', 1.4 * CM, 0.8 * CM), active: !!def.sections.formHeader } }
        : {
            pageHeaderFooter: { run: () => togglePair('pageHeader', 'pageFooter', 0.8 * CM, 0.8 * CM), active: !!def.sections.pageHeader },
            reportHeaderFooter: { run: () => togglePair('reportHeader', 'reportFooter', 1.4 * CM, 0.8 * CM), active: !!def.sections.reportHeader },
          }),
    });
    setDesignerBus({ selection: selected, apply: patchSelected });
  });
  useEffect(() => {
    if (!active) setDesignerBus(null);
  }, [active]);
  useEffect(
    () => () => {
      setCommands({});
      setDesignerBus(null);
    },
    [],
  );

  /* --- перетягування елементів --- */

  const startMove = (e: RPointerEvent, c: ControlDef, handle?: Handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    rootRef.current?.focus({ preventScroll: true });
    let ids = sel;
    if (e.shiftKey || e.ctrlKey) {
      ids = sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id];
      select(ids);
      return;
    }
    if (!sel.includes(c.id)) {
      ids = [c.id];
      select(ids);
    } else setSelObj(c.id);
    // приєднаний напис рухається разом з елементом
    let moving = ids;
    if (!handle) {
      const extra = allControls(def).filter((x) => x.parentId && ids.includes(x.parentId) && !ids.includes(x.id)).map((x) => x.id);
      moving = [...ids, ...extra];
    }
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      moved = true;
      const on = !ev.ctrlKey;
      const sdx = snap(dx, on);
      const sdy = snap(dy, on);
      if (!handle) setDrag({ dx: sdx, dy: sdy, dw: 0, dh: 0, ids: moving });
      else {
        const h = handle;
        setDrag({
          dx: h.includes('w') ? sdx : 0,
          dy: h.startsWith('n') ? sdy : 0,
          dw: h.includes('e') ? sdx : h.includes('w') ? -sdx : 0,
          dh: h.startsWith('s') ? sdy : h.startsWith('n') ? -sdy : 0,
          handle: h,
          ids: moving,
        });
      }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!moved) return;
      const on = !ev.ctrlKey;
      const dx = snap(ev.clientX - sx, on);
      const dy = snap(ev.clientY - sy, on);
      const cur = defRef.current;
      // перенесення в інший розділ
      const target = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest('[data-sec]') as HTMLElement | null;
      const fromKey = findControl(cur, c.id)?.key;
      const toKey = target?.dataset.sec;
      if (!handle && toKey && fromKey && toKey !== fromKey && cur.sections[toKey]) {
        const fromEl = rootRef.current?.querySelector(`[data-sec="${CSS.escape(fromKey)}"]`) as HTMLElement | null;
        const off = fromEl ? fromEl.getBoundingClientRect().top - target!.getBoundingClientRect().top : 0;
        const movingSet = new Set(moving);
        const taken: ControlDef[] = [];
        let next = mapControls(cur, (x) => {
          if (!movingSet.has(x.id)) return x;
          taken.push({ ...x, left: Math.max(0, x.left + dx), top: Math.max(0, x.top + dy + off) });
          return null;
        });
        next = addControls(next, toKey, taken);
        const sec = next.sections[toKey];
        const bottom = Math.max(...taken.map((x) => x.top + x.height));
        if (bottom > sec.height) next = { ...next, sections: { ...next.sections, [toKey]: { ...sec, height: bottom } } } as Def;
        commit(next);
        return;
      }
      let next = mapControls(cur, (x) => {
        if (!moving.includes(x.id)) return x;
        if (!handle) return { ...x, left: Math.max(0, x.left + dx), top: Math.max(0, x.top + dy) };
        const h = handle;
        let { left, top, width, height } = x;
        if (h.includes('e')) width = Math.max(x.type === 'line' ? 0 : 4, width + dx);
        if (h.includes('w')) {
          const w = Math.max(x.type === 'line' ? 0 : 4, width - dx);
          left = left + width - w;
          width = w;
        }
        if (h.startsWith('s')) height = Math.max(x.type === 'line' ? 0 : 4, height + dy);
        if (h.startsWith('n')) {
          const hh = Math.max(x.type === 'line' ? 0 : 4, height - dy);
          top = top + height - hh;
          height = hh;
        }
        return { ...x, left: Math.max(0, left), top: Math.max(0, top), width, height };
      });
      next = growToFit(next);
      commit(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Розділи та ширина збільшуються, щоб уміщати елементи. */
  const growToFit = (d: Def): Def => {
    const sections = { ...d.sections };
    let width = d.width;
    for (const [k, s] of Object.entries(sections)) {
      const bottom = Math.max(0, ...s.controls.map((c) => c.top + c.height));
      if (bottom > s.height) sections[k] = { ...s, height: bottom };
      width = Math.max(width, ...s.controls.map((c) => c.left + c.width));
    }
    return { ...d, sections, width } as Def;
  };

  const sectionPoint = (e: { clientX: number; clientY: number }, key: string) => {
    const el = rootRef.current?.querySelector(`[data-sec="${CSS.escape(key)}"]`) as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  const createControl = (type: ControlType, key: string, box: Box) => {
    const cur = defRef.current;
    const names: string[] = [];
    const name = nextControlName(cur, type);
    names.push(name);
    const patch: Partial<ControlDef> = { name, left: box.left, top: box.top };
    if (box.width > 6) patch.width = box.width;
    if (box.height > 6 || type === 'line') patch.height = type === 'line' ? box.height : box.height;
    if (type === 'line' && box.width <= 6 && box.height <= 6) {
      patch.width = 2.5 * CM;
      patch.height = 0;
    }
    if (type !== 'line' && box.height <= 6) delete patch.height;
    if (type === 'label') patch.caption = '';
    if (type === 'button') patch.caption = name;
    const c = newControl(type, patch);
    const list = [c];
    if (type === 'textBox' || type === 'comboBox' || type === 'checkBox') {
      const lname = nextControlName(cur, 'label', names);
      const lw = 2.4 * CM;
      const l = newControl('label', {
        name: lname,
        caption: name,
        parentId: c.id,
        top: type === 'checkBox' ? c.top - 2 : c.top,
        left: type === 'checkBox' ? c.left + c.width + 0.2 * CM : Math.max(0, c.left - lw - 0.15 * CM),
        width: lw,
        height: 0.6 * CM,
      });
      list.push(l);
    }
    let next = addControls(cur, key, list);
    next = growToFit(next);
    commit(next);
    select([c.id]);
    if (type === 'label') setEditing({ id: c.id, text: '' });
    updateTab(tab.key, { tool: null });
  };

  const addField = (f: FieldDef, key: string, x: number, y: number, srcName?: string) => {
    let cur = defRef.current;
    if (srcName && !cur.recordSource.trim()) cur = { ...cur, recordSource: srcName } as Def;
    const type: ControlType = f.type === 'yesNo' ? 'checkBox' : 'textBox';
    const lw = Math.min(4 * CM, Math.max(2 * CM, (f.caption || f.name).length * 0.22 * CM + 0.3 * CM));
    const name = uniqueControlName(cur, f.name);
    const box = newControl(type, {
      name,
      controlSource: f.name,
      left: type === 'checkBox' ? x : x + lw + 0.2 * CM,
      top: type === 'checkBox' ? y + 3 : y,
      height: f.type === 'longText' ? 1.6 * CM : type === 'checkBox' ? 16 : 0.6 * CM,
      width: type === 'checkBox' ? 16 : f.type === 'longText' ? 6 * CM : 4 * CM,
      textAlign: f.type === 'number' || f.type === 'currency' || f.type === 'autoNumber' || f.type === 'dateTime' ? 'right' : 'general',
    });
    const label = newControl('label', {
      name: nextControlName(cur, 'label', [name]),
      caption: f.caption || f.name,
      parentId: box.id,
      left: type === 'checkBox' ? x + 0.6 * CM : x,
      top: y,
      width: lw,
      height: 0.6 * CM,
    });
    commit(growToFit(addControls(cur, key, [box, label])));
    select([box.id]);
  };

  const startSectionPointer = (e: RPointerEvent, key: string) => {
    if (e.button !== 0) return;
    rootRef.current?.focus({ preventScroll: true });
    const p0 = sectionPoint(e, key);
    const tool = tab.tool;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const p = sectionPoint(ev, key);
      if (!moved && Math.abs(p.x - p0.x) < 3 && Math.abs(p.y - p0.y) < 3) return;
      moved = true;
      setMarquee({ key, x0: p0.x, y0: p0.y, x1: p.x, y1: p.y });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      const p = sectionPoint(ev, key);
      const on = !ev.ctrlKey;
      const box = {
        left: snap(Math.max(0, Math.min(p0.x, p.x)), on),
        top: snap(Math.max(0, Math.min(p0.y, p.y)), on),
        width: moved ? snap(Math.abs(p.x - p0.x), on) : 0,
        height: moved ? snap(Math.abs(p.y - p0.y), on) : 0,
      };
      if (tool) {
        if (tool === 'line' && moved) {
          // лінія від точки натискання до точки відпускання
          box.height = snap(Math.abs(p.y - p0.y), on);
          if (box.height < GRID * 2) box.height = 0;
          if (box.width < GRID * 2) box.width = 0;
        }
        createControl(tool, key, box);
        return;
      }
      if (!moved) {
        if (!e.shiftKey) select([], `section:${key}`);
        return;
      }
      const hit = defRef.current.sections[key].controls
        .filter((c) => c.left < box.left + box.width && c.left + Math.max(c.width, 1) > box.left && c.top < box.top + box.height && c.top + Math.max(c.height, 1) > box.top)
        .map((c) => c.id);
      select(e.shiftKey ? [...new Set([...sel, ...hit])] : hit);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startSectionResize = (e: RPointerEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    const s = def.sections[key];
    const min = Math.max(0, ...s.controls.map((c) => c.top + c.height));
    const sy = e.clientY;
    const h0 = s.height;
    const calc = (ev: PointerEvent) => Math.max(min, snap(h0 + ev.clientY - sy, !ev.ctrlKey));
    const move = (ev: PointerEvent) => setSecDrag({ key, h: calc(ev) });
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setSecDrag(null);
      const h = calc(ev);
      if (h !== h0) commit({ ...defRef.current, sections: { ...defRef.current.sections, [key]: { ...defRef.current.sections[key], height: h } } } as Def);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startWidthResize = (e: RPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const min = Math.max(CM, ...allControls(def).map((c) => c.left + c.width));
    const sx = e.clientX;
    const w0 = def.width;
    const calc = (ev: PointerEvent) => Math.max(min, snap(w0 + ev.clientX - sx, !ev.ctrlKey));
    const move = (ev: PointerEvent) => setWidthDrag(calc(ev));
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setWidthDrag(null);
      const w = calc(ev);
      if (w !== w0) commit({ ...defRef.current, width: w } as Def);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const finishEdit = () => {
    if (!editing) return;
    const found = findControl(def, editing.id);
    setEditing(null);
    if (!found) return;
    const c = found.c;
    if (c.type === 'label' && !editing.text.trim()) {
      // порожній напис видаляється, як в Access
      commit(mapControls(def, (x) => (x.id === c.id ? null : x)));
      select([]);
      return;
    }
    const patch: Partial<ControlDef> = c.type === 'label' || c.type === 'button' ? { caption: editing.text } : { controlSource: editing.text };
    if (c.type === 'label' && !c.parentId && c.width < 1.2 * CM) patch.width = Math.max(c.width, editing.text.length * 0.22 * CM + 0.3 * CM);
    commit(mapControls(def, (x) => (x.id === c.id ? { ...x, ...patch } : x)));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing || (e.target as HTMLElement).closest('input, select, textarea')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelected();
    } else if (ctrl && (e.key === 'z' || e.key === 'Z' || e.key === 'я')) {
      e.preventDefault();
      undo();
    } else if (ctrl && (e.key === 'y' || e.key === 'Y' || e.key === 'н')) {
      e.preventDefault();
      redo();
    } else if (ctrl && (e.key === 'a' || e.key === 'ф')) {
      e.preventDefault();
      select(allControls(def).map((c) => c.id));
    } else if (ctrl && (e.key === 'c' || e.key === 'с')) {
      copySel();
    } else if (ctrl && (e.key === 'x' || e.key === 'ч')) {
      copySel();
      deleteSelected();
    } else if (ctrl && (e.key === 'v' || e.key === 'м')) {
      e.preventDefault();
      paste();
    } else if (e.key === 'Escape') {
      if (tab.tool) updateTab(tab.key, { tool: null });
      else select([]);
    } else if (e.key === 'F4') {
      e.preventDefault();
      updateTab(tab.key, { showProps: !tab.showProps });
    } else if (e.key.startsWith('Arrow') && sel.length) {
      e.preventDefault();
      const step = ctrl ? 1 : GRID;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      if (e.shiftKey) commit(mapControls(def, (c) => (sel.includes(c.id) ? { ...c, width: Math.max(2, c.width + dx), height: Math.max(0, c.height + dy) } : c)));
      else {
        const moving = new Set([...sel, ...allControls(def).filter((c) => c.parentId && sel.includes(c.parentId)).map((c) => c.id)]);
        commit(mapControls(def, (c) => (moving.has(c.id) ? { ...c, left: Math.max(0, c.left + dx), top: Math.max(0, c.top + dy) } : c)));
      }
    } else if (e.key === 'Enter' && sel.length === 1) {
      const c = selected[0];
      if (c && c.type !== 'line' && c.type !== 'rectangle' && c.type !== 'checkBox') {
        e.preventDefault();
        setEditing({ id: c.id, text: c.type === 'label' || c.type === 'button' ? (c.caption ?? '') : (c.controlSource ?? '') });
      }
    }
  };

  const controlMenu = (e: React.MouseEvent, c: ControlDef) => {
    e.preventDefault();
    e.stopPropagation();
    if (!sel.includes(c.id)) select([c.id]);
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: 'Вирізати', icon: 'delete', onClick: () => (copySel(), deleteSelected()) },
        { label: 'Копіювати', icon: 'copy', onClick: copySel },
        { label: 'Вставити', icon: 'copy', onClick: paste, disabled: !clipboard.length },
        { separator: true },
        { label: 'На передній план', icon: 'bringFront', onClick: () => reorder(true) },
        { label: 'На задній план', icon: 'sendBack', onClick: () => reorder(false) },
        { separator: true },
        { label: 'Видалити', icon: 'delete', onClick: deleteSelected },
        { label: 'Властивості', icon: 'properties', onClick: () => updateTab(tab.key, { showProps: true }) },
      ],
    });
  };

  const sectionMenu = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    select([], `section:${key}`);
    const items: MenuState['items'] = [
      { label: 'Вставити', icon: 'copy', onClick: paste, disabled: !clipboard.length },
      { separator: true },
    ];
    if (kind === 'form') items.push({ label: 'Заголовок/примітка форми', icon: 'form', onClick: () => togglePair('formHeader', 'formFooter', 1.4 * CM, 0.8 * CM) });
    else {
      items.push(
        { label: 'Групування й сортування', icon: 'groupSort', onClick: () => updateTab(tab.key, { showGroupPane: true }) },
        { label: 'Колонтитули', icon: 'report', onClick: () => togglePair('pageHeader', 'pageFooter', 0.8 * CM, 0.8 * CM) },
        { label: 'Заголовок/примітка звіту', icon: 'report', onClick: () => togglePair('reportHeader', 'reportFooter', 1.4 * CM, 0.8 * CM) },
      );
    }
    items.push({ separator: true }, { label: 'Властивості', icon: 'properties', onClick: () => updateTab(tab.key, { showProps: true }) });
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  /* --- відображення --- */

  const width = widthDrag ?? def.width;
  const handles: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

  const renderControl = (c: ControlDef) => {
    let box: Box = c;
    if (drag && drag.ids.includes(c.id)) {
      box = {
        left: Math.max(0, c.left + drag.dx),
        top: Math.max(0, c.top + drag.dy),
        width: Math.max(c.type === 'line' ? 0 : 4, c.width + drag.dw),
        height: Math.max(c.type === 'line' ? 0 : 4, c.height + drag.dh),
      };
    }
    const shown = { ...c, ...box };
    const isSel = sel.includes(c.id);
    const isEditing = editing?.id === c.id;
    const style =
      c.type === 'line'
        ? { left: box.left, top: box.top - (c.borderWidth || 1) / 2, width: Math.max(1, box.width), height: Math.max(3, box.height) }
        : c.type === 'checkBox'
          ? { left: box.left, top: box.top, width: box.width, height: box.height }
          : controlStyle(shown, { textAlign: textAlign(c, undefined, undefined) });
    return (
      <div
        key={c.id}
        className={`dz-ctl fc fc-${c.type}${isSel ? ' sel' : ''}${c.visible === false ? ' hidden-ctl' : ''}`}
        style={style}
        data-ctl={c.id}
        onPointerDown={(e) => (tab.tool ? undefined : startMove(e, c))}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (c.type === 'line' || c.type === 'rectangle' || c.type === 'checkBox') {
            updateTab(tab.key, { showProps: true });
            return;
          }
          setEditing({ id: c.id, text: c.type === 'label' || c.type === 'button' ? (c.caption ?? '') : (c.controlSource ?? '') });
        }}
        onContextMenu={(e) => controlMenu(e, c)}
        title={c.name}
      >
        {isEditing ? (
          <input
            className="dz-inline-edit"
            autoFocus
            value={editing.text}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setEditing({ id: c.id, text: e.target.value })}
            onBlur={finishEdit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') finishEdit();
              if (e.key === 'Escape') setEditing(null);
            }}
          />
        ) : (
          controlContent(shown)
        )}
        {isSel &&
          !isEditing &&
          handles.map((h) => (
            <span key={h} className={`dz-handle h-${h}${h === 'nw' ? ' move' : ''}`} onPointerDown={(e) => startMove(e, c, h === 'nw' && !e.altKey ? undefined : h)} />
          ))}
      </div>
    );
  };

  const rulerMarks = (len: number) => {
    const out: ReactNode[] = [];
    for (let i = 0; i * CM / 4 <= len + 1; i++) {
      const at = (i * CM) / 4;
      const major = i % 4 === 0;
      out.push(<span key={i} className={`dz-tick${major ? ' major' : i % 2 === 0 ? ' half' : ''}`} style={{ '--at': `${at}px` } as React.CSSProperties} data-n={major && i > 0 ? i / 4 : undefined} />);
    }
    return out;
  };

  return (
    <div className="dz-wrap">
      <div className="dz">
        <div
          className={`dz-main${tab.tool ? ' tool' : ''}`}
          ref={rootRef}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) select([], 'def');
          }}
        >
          <div className="dz-canvas" style={{ width: width + RULER + 40 }}>
            <div className="dz-ruler-top" style={{ width: width + RULER + 40 }}>
              <div className="dz-corner" title={kind === 'form' ? 'Виділити форму' : 'Виділити звіт'} onClick={() => select([], 'def')}>
                <span className={selObj === 'def' && !sel.length ? 'on' : ''} />
              </div>
              <div className="dz-ruler-h" style={{ width }}>
                {rulerMarks(width)}
              </div>
            </div>
            {order.map((key) => {
              const s = def.sections[key];
              const h = secDrag?.key === key ? secDrag.h : s.height;
              const secSel = selObj === `section:${key}` && !sel.length;
              return (
                <div key={key} className="dz-section">
                  <div className={`dz-bar${secSel ? ' sel' : ''}`} onClick={() => select([], `section:${key}`)} onContextMenu={(e) => sectionMenu(e, key)}>
                    <span className="dz-bar-sel" />
                    <span className="dz-bar-arrow">▼</span> {sectionLabel(key, groups)}
                  </div>
                  <div className="dz-sec-row">
                    <div className="dz-ruler-v" style={{ height: h }}>
                      {rulerMarks(h)}
                    </div>
                    <div
                      className="dz-sec"
                      data-sec={key}
                      style={{ width, height: h, backgroundColor: s.backColor }}
                      onPointerDown={(e) => startSectionPointer(e, key)}
                      onContextMenu={(e) => sectionMenu(e, key)}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('application/x-webaccess-field')) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'copy';
                        }
                      }}
                      onDrop={(e) => {
                        const raw = e.dataTransfer.getData('application/x-webaccess-field');
                        if (!raw) return;
                        e.preventDefault();
                        const { source, field } = JSON.parse(raw) as { source: string; field: string };
                        const f = sourceFields(db, source).find((x) => x.name === field);
                        if (!f) return;
                        const p = sectionPoint(e, key);
                        addField(f, key, snap(p.x, true), snap(p.y, true), source);
                      }}
                    >
                      {s.controls.map(renderControl)}
                      {marquee?.key === key && (
                        <div
                          className={tab.tool ? 'dz-create' : 'dz-marquee'}
                          style={{
                            left: Math.min(marquee.x0, marquee.x1),
                            top: Math.min(marquee.y0, marquee.y1),
                            width: Math.abs(marquee.x1 - marquee.x0),
                            height: Math.abs(marquee.y1 - marquee.y0),
                          }}
                        />
                      )}
                      <div className="dz-width-grip" onPointerDown={startWidthResize} title="Змінити ширину" />
                    </div>
                  </div>
                  <div className="dz-sec-resize" style={{ width: width + RULER }} onPointerDown={(e) => startSectionResize(e, key)} title="Змінити висоту розділу" />
                </div>
              );
            })}
          </div>
          <ContextMenu menu={menu} onClose={() => setMenu(null)} />
        </div>
        {tab.showFields && (
          <FieldList
            def={def}
            fields={fields}
            onClose={() => updateTab(tab.key, { showFields: false })}
            onAdd={(f, source) => {
              const s = defRef.current.sections.detail;
              const y = Math.max(0.3 * CM, ...s.controls.map((c) => c.top + c.height + 0.15 * CM));
              addField(f, 'detail', 0.4 * CM, snap(y, true), source);
            }}
          />
        )}
        {tab.showProps && (
          <PropertySheet
            kind={kind}
            def={def}
            fields={fields}
            target={sel.length > 1 ? 'multi' : sel[0] ?? selObj}
            selCount={sel.length}
            onSelect={(t) => (findControl(def, t) ? select([t]) : select([], t))}
            onChange={(next) => commit(next)}
            onClose={() => updateTab(tab.key, { showProps: false })}
          />
        )}
      </div>
      {kind === 'report' && tab.showGroupPane && (
        <GroupPane report={def as ReportDef} fields={fields} onChange={(r) => commit(r)} onClose={() => updateTab(tab.key, { showGroupPane: false })} />
      )}
    </div>
  );
}
