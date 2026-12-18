import { useSyncExternalStore } from 'react';
import { createEmptyDatabase, type TableDesign } from './data/db';
import { loadDatabase, saveDatabase } from './data/storage';
import type { ControlType, Database, DocKind, FormDef, ObjectKind, QbeColumn, QueryDef, ReportDef } from './data/types';

/** form — режим форми, report — режим звіту, preview — попередній перегляд. */
export type ViewMode = 'datasheet' | 'design' | 'sql' | 'form' | 'report' | 'preview';

export interface SortSpec {
  fieldId: string;
  dir: 'asc' | 'desc';
}

/** Фільтр стовпця: або набір дозволених значень (як у списку з прапорцями), або умова Access. */
export interface ColumnFilter {
  fieldId: string;
  values?: string[];
  criteria?: string;
}

export interface DocTab {
  key: string;
  kind: DocKind;
  /** Відсутній для ще не збереженого об'єкта. */
  objectId?: string;
  view: ViewMode;
  /** Чернетка конструктора таблиці. */
  draft?: TableDesign;
  dirty?: boolean;
  sort?: SortSpec[];
  filters?: ColumnFilter[];
  filterOn?: boolean;
  /** Розширений фільтр режиму таблиці (бланк з умовами й сортуванням). */
  advFilter?: QbeColumn[];
  /** Чернетка конструктора запиту або розширеного фільтра. */
  queryDraft?: QueryDef;
  /** Для вкладки розширеного фільтра — вкладка таблиці, до якої він застосовується. */
  parentKey?: string;
  /** Текст, змінений у режимі SQL, ще не перенесений у бланк запиту. */
  sqlDraft?: string;
  /** Лічильник запусків запиту: збільшується, щоб виконати запит повторно. */
  runSeq?: number;
  /** Чернетка форми чи звіту (конструктор і перегляд незбереженого об'єкта). */
  formDraft?: FormDef;
  reportDraft?: ReportDef;
  /** Конструктор форм і звітів: вибраний інструмент «Елементи керування». */
  tool?: ControlType | null;
  /** Відкриті області конструктора. */
  showProps?: boolean;
  showFields?: boolean;
  showGroupPane?: boolean;
  /** Масштаб попереднього перегляду (1 = 100 %), кількість сторінок на екрані. */
  zoom?: number;
  pagesPerView?: 1 | 2 | 4;
  /** Попередній перегляд відкрито з режиму звіту/конструктора: куди повертатися. */
  returnView?: ViewMode;
}

export interface AppState {
  db: Database;
  tabs: DocTab[];
  activeKey: string | null;
  selectedObjectId: string | null;
  backstage: boolean;
  navCollapsed: boolean;
  statusText: string;
}

type Listener = () => void;

function initialDb(): Database {
  try {
    return loadDatabase() ?? createEmptyDatabase();
  } catch {
    return createEmptyDatabase();
  }
}

let state: AppState = {
  db: initialDb(),
  tabs: [],
  activeKey: null,
  selectedObjectId: null,
  backstage: false,
  navCollapsed: typeof window !== 'undefined' && window.innerWidth < 768,
  statusText: 'Готово',
};

const listeners = new Set<Listener>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persist(db: Database) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      saveDatabase(db);
    } catch (e) {
      console.error(e);
      alertError('Не вдалося зберегти базу в сховищі браузера. Можливо, його переповнено.');
    }
  }, 150);
}

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  const prevDb = state.db;
  state = { ...state, ...p };
  if (state.db !== prevDb) persist(state.db);
  listeners.forEach((l) => l());
}

export function setDb(db: Database) {
  setState({ db });
}

export function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useAppState<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

/* ---------------------- Вкладки документів ---------------------- */

let tabSeq = 0;

const narrow = () => typeof window !== 'undefined' && window.innerWidth < 768;

export function openObject(kind: ObjectKind, objectId: string, view: ViewMode = 'datasheet') {
  if (narrow()) state = { ...state, navCollapsed: true };
  const existing = state.tabs.find((t) => t.kind === kind && t.objectId === objectId);
  if (existing) {
    setState({
      activeKey: existing.key,
      backstage: false,
      tabs:
        existing.view === view || (existing.dirty && existing.kind === 'table') || ((existing.kind === 'form' || existing.kind === 'report') && view === 'datasheet')
          ? state.tabs
          : state.tabs.map((t) => (t === existing ? { ...t, view } : t)),
    });
    return;
  }
  const tab: DocTab = { key: `tab${++tabSeq}`, kind, objectId, view };
  if (kind === 'query') {
    const q = state.db.queries.find((x) => x.id === objectId);
    if (q) tab.queryDraft = structuredClone(q);
  }
  if (kind === 'form') {
    const f = state.db.forms.find((x) => x.id === objectId);
    if (f) tab.formDraft = structuredClone(f);
    if (view === 'datasheet' && f?.defaultView !== 'datasheet') tab.view = 'form';
    if (view === 'design') tab.showProps = true;
  }
  if (kind === 'report') {
    const r = state.db.reports.find((x) => x.id === objectId);
    if (r) tab.reportDraft = structuredClone(r);
    if (view === 'datasheet') tab.view = 'report';
    if (view === 'design') tab.showProps = true;
  }
  setState({ tabs: [...state.tabs, tab], activeKey: tab.key, backstage: false, selectedObjectId: objectId });
}

/** Відкриває вкладку з довільними параметрами (новий запит, розширений фільтр). */
export function openTab(tab: Omit<DocTab, 'key'>) {
  const t: DocTab = { ...tab, key: `tab${++tabSeq}` };
  setState({ tabs: [...state.tabs, t], activeKey: t.key, backstage: false });
  return t.key;
}

/** Відкриває (або активує) вікно «Зв'язки». */
export function openRelationships() {
  const existing = state.tabs.find((t) => t.kind === 'relationships');
  if (existing) {
    setState({ activeKey: existing.key, backstage: false });
    return;
  }
  const tab: DocTab = { key: `tab${++tabSeq}`, kind: 'relationships', view: 'design' };
  setState({ tabs: [...state.tabs, tab], activeKey: tab.key, backstage: false });
}

export function openNewTableDesign(draft: TableDesign) {
  const tab: DocTab = { key: `tab${++tabSeq}`, kind: 'table', view: 'design', draft, dirty: true };
  setState({ tabs: [...state.tabs, tab], activeKey: tab.key, backstage: false });
}

export function updateTab(key: string, patch: Partial<DocTab>) {
  setState((s) => ({ tabs: s.tabs.map((t) => (t.key === key ? { ...t, ...patch } : t)) }));
}

export function closeTab(key: string) {
  setState((s) => {
    const idx = s.tabs.findIndex((t) => t.key === key);
    const tabs = s.tabs.filter((t) => t.key !== key);
    let activeKey = s.activeKey;
    if (activeKey === key) activeKey = tabs[Math.min(idx, tabs.length - 1)]?.key ?? null;
    return { tabs, activeKey };
  });
}

export function closeTabsForObject(objectId: string) {
  setState((s) => {
    const tabs = s.tabs.filter((t) => t.objectId !== objectId);
    return { tabs, activeKey: tabs.some((t) => t.key === s.activeKey) ? s.activeKey : (tabs[tabs.length - 1]?.key ?? null) };
  });
}

export function activeTab(s: AppState = state): DocTab | undefined {
  return s.tabs.find((t) => t.key === s.activeKey);
}

/* ---------------------- Діалоги ---------------------- */

export interface DialogButton {
  label: string;
  value: string;
  primary?: boolean;
}

export interface DialogRequest {
  id: number;
  title: string;
  message: string;
  icon?: 'error' | 'warning' | 'question' | 'info';
  buttons: DialogButton[];
  input?: { label: string; value: string };
  resolve: (r: { button: string; input?: string }) => void;
}

let dialogSeq = 0;
const dialogListeners = new Set<Listener>();
let dialogs: DialogRequest[] = [];

export function useDialogs() {
  return useSyncExternalStore(
    (l) => {
      dialogListeners.add(l);
      return () => dialogListeners.delete(l);
    },
    () => dialogs,
  );
}

export function showDialog(req: Omit<DialogRequest, 'id' | 'resolve'>): Promise<{ button: string; input?: string }> {
  return new Promise((resolve) => {
    const id = ++dialogSeq;
    dialogs = [
      ...dialogs,
      {
        ...req,
        id,
        resolve: (r) => {
          dialogs = dialogs.filter((d) => d.id !== id);
          dialogListeners.forEach((l) => l());
          resolve(r);
        },
      },
    ];
    dialogListeners.forEach((l) => l());
  });
}

export function alertError(message: string, title = 'WebAccess') {
  return showDialog({ title, message, icon: 'error', buttons: [{ label: 'OK', value: 'ok', primary: true }] });
}

export function alertInfo(message: string, title = 'WebAccess') {
  return showDialog({ title, message, icon: 'info', buttons: [{ label: 'OK', value: 'ok', primary: true }] });
}

export async function confirm(message: string, title = 'WebAccess', icon: DialogRequest['icon'] = 'warning') {
  const r = await showDialog({
    title,
    message,
    icon,
    buttons: [
      { label: 'Так', value: 'yes', primary: true },
      { label: 'Ні', value: 'no' },
    ],
  });
  return r.button === 'yes';
}

export async function prompt(title: string, label: string, value: string): Promise<string | null> {
  const r = await showDialog({
    title,
    message: '',
    input: { label, value },
    buttons: [
      { label: 'OK', value: 'ok', primary: true },
      { label: 'Скасувати', value: 'cancel' },
    ],
  });
  return r.button === 'ok' ? (r.input ?? '') : null;
}

/* ---------------------- Команди стрічки ---------------------- */

/** Обробники команд, які реєструє активне подання (режим таблиці, конструктор тощо). */
export type CommandId =
  | 'save'
  | 'sortAsc'
  | 'sortDesc'
  | 'clearSort'
  | 'filter'
  | 'toggleFilter'
  | 'filterBySelection'
  | 'clearFilters'
  | 'newRecord'
  | 'deleteRecord'
  | 'find'
  | 'primaryKey'
  | 'insertRows'
  | 'deleteRows'
  | 'refresh'
  | 'editRelationship'
  | 'clearLayout'
  | 'showTables'
  | 'hideTable'
  | 'directRelationships'
  | 'allRelationships'
  | 'closeTab'
  | 'run'
  | 'advancedFilter'
  | 'insertColumns'
  | 'deleteColumns'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'fontSize'
  | 'propertySheet'
  | 'fieldList'
  | 'groupSort'
  | 'addTitle'
  | 'addDateTime'
  | 'addPageNumbers'
  | 'alignControlsLeft'
  | 'alignControlsRight'
  | 'alignControlsTop'
  | 'alignControlsBottom'
  | 'sizeToTallest'
  | 'sizeToWidest'
  | 'bringToFront'
  | 'sendToBack'
  | 'deleteControls'
  | 'selectAll'
  | 'formHeaderFooter'
  | 'pageHeaderFooter'
  | 'reportHeaderFooter'
  | 'tabOrder'
  | 'print';

export interface CommandInfo {
  run: () => void;
  enabled?: boolean;
  active?: boolean;
}

let commands: Partial<Record<CommandId, CommandInfo>> = {};
const commandListeners = new Set<Listener>();

export function setCommands(c: Partial<Record<CommandId, CommandInfo>>) {
  commands = c;
  commandListeners.forEach((l) => l());
}

export function useCommands() {
  return useSyncExternalStore(
    (l) => {
      commandListeners.add(l);
      return () => commandListeners.delete(l);
    },
    () => commands,
  );
}

export function runCommand(id: CommandId) {
  const c = commands[id];
  if (c && c.enabled !== false) c.run();
}
