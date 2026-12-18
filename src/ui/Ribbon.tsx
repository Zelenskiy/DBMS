import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  createAutoForm,
  createAutoReport,
  exportDatabase,
  newFormDesign,
  newQueryDesign,
  newReportDesign,
  newTable,
  newTableDesign,
  renameDatabase,
  switchView,
} from '../actions';
import { PAPER } from '../data/forms';
import type { ControlType } from '../data/types';
import { useDesignerBus } from '../views/forms/bus';
import type { ViewMode } from '../store';
import { activeTab, openRelationships, runCommand, setState, updateTab, useAppState, useCommands, type CommandId } from '../store';
import { prepareRelationshipsLayout } from '../views/Relationships';
import { Icon } from './icons';

const SOON = 'Буде доступно на наступних етапах розробки';

type TabId = 'home' | 'create' | 'external' | 'tools' | 'design' | 'relDesign' | 'queryDesign' | 'fdDesign' | 'fdArrange' | 'fdFormat' | 'preview';

export function showRelationships() {
  prepareRelationshipsLayout();
  openRelationships();
}

export function Ribbon({ onImport }: { onImport: () => void }) {
  const tab = useAppState((s) => activeTab(s));
  const isDesign = tab?.kind === 'table' && tab.view === 'design';
  const isRel = tab?.kind === 'relationships';
  const isQuery = tab?.kind === 'query' && tab.view !== 'datasheet';
  const isFd = (tab?.kind === 'form' || tab?.kind === 'report') && tab.view === 'design';
  const isPreview = tab?.kind === 'report' && tab.view === 'preview';
  const prevQuery = useRef(isQuery);
  const prevFd = useRef(isFd);
  const prevPreview = useRef(isPreview);
  const [current, setCurrent] = useState<TabId>('home');
  const prevDesign = useRef(isDesign);
  const prevRel = useRef(isRel);

  // Контекстні вкладки з'являються й активуються, як в Access.
  useEffect(() => {
    if (isDesign && !prevDesign.current) setCurrent('design');
    if (!isDesign && current === 'design') setCurrent('home');
    if (isRel && !prevRel.current) setCurrent('relDesign');
    if (isQuery && !prevQuery.current) setCurrent('queryDesign');
    if (!isQuery && current === 'queryDesign') setCurrent('home');
    prevQuery.current = isQuery;
    if (!isRel && current === 'relDesign') setCurrent('home');
    if (isFd && !prevFd.current) setCurrent('fdDesign');
    if (!isFd && (current === 'fdDesign' || current === 'fdArrange' || current === 'fdFormat')) setCurrent('home');
    if (isPreview && !prevPreview.current) setCurrent('preview');
    if (!isPreview && current === 'preview') setCurrent('home');
    prevFd.current = isFd;
    prevPreview.current = isPreview;
    prevDesign.current = isDesign;
    prevRel.current = isRel;
  }, [isDesign, isRel, isQuery, isFd, isPreview, current]);

  let tabs: { id: TabId; label: string; contextual?: string }[] = [
    { id: 'home', label: 'Основне' },
    { id: 'create', label: 'Створення' },
    { id: 'external', label: 'Зовнішні дані' },
    { id: 'tools', label: 'Знаряддя бази даних' },
  ];
  if (isFd) {
    const ctx = tab?.kind === 'form' ? 'Знаряддя конструктора форм' : 'Знаряддя конструктора звітів';
    tabs.push(
      { id: 'fdDesign', label: tab?.kind === 'form' ? 'Конструктор форм' : 'Конструктор звітів', contextual: ctx },
      { id: 'fdArrange', label: 'Упорядкування', contextual: ctx },
      { id: 'fdFormat', label: 'Формат', contextual: ctx },
    );
  }
  // попередній перегляд, як в Access, приховує інші вкладки стрічки
  if (isPreview) tabs = [{ id: 'preview', label: 'Попередній перегляд' }];
  if (isDesign) tabs.push({ id: 'design', label: 'Конструктор таблиць', contextual: 'Знаряддя таблиць' });
  if (isQuery) tabs.push({ id: 'queryDesign', label: 'Конструктор запитів', contextual: 'Знаряддя запитів' });
  if (isRel) tabs.push({ id: 'relDesign', label: 'Конструктор зв’язків', contextual: 'Знаряддя зв’язків' });

  return (
    <div className="ribbon">
      <div className="ribbon-tabs" role="tablist">
        <button className="ribbon-tab file-tab" onClick={() => setState({ backstage: true })}>
          Файл
        </button>
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={current === t.id}
            className={`ribbon-tab${current === t.id ? ' active' : ''}${t.contextual ? ' contextual' : ''}`}
            onClick={() => setCurrent(t.id)}
            title={t.contextual}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="ribbon-body">
        {current === 'home' && <HomeTab />}
        {current === 'create' && <CreateTab />}
        {current === 'external' && <ExternalTab onImport={onImport} />}
        {current === 'tools' && <ToolsTab />}
        {current === 'design' && <DesignTab />}
        {current === 'relDesign' && <RelDesignTab />}
        {current === 'queryDesign' && <QueryDesignTab />}
        {current === 'fdDesign' && <FdDesignTab />}
        {current === 'fdArrange' && <FdArrangeTab />}
        {current === 'fdFormat' && <FdFormatTab />}
        {current === 'preview' && <PreviewTab />}
      </div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ribbon-group">
      <div className="ribbon-group-content">{children}</div>
      <div className="ribbon-group-label">{label}</div>
    </div>
  );
}

interface BtnProps {
  icon: string;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  title?: string;
}

function Big({ icon, label, onClick, disabled, active, title }: BtnProps) {
  return (
    <button className={`rb-big${active ? ' pressed' : ''}`} onClick={onClick} disabled={disabled} title={title ?? label}>
      <Icon name={icon} size={32} />
      <span>{label}</span>
    </button>
  );
}

function Small({ icon, label, onClick, disabled, active, title }: BtnProps) {
  return (
    <button className={`rb-small${active ? ' pressed' : ''}`} onClick={onClick} disabled={disabled} title={title ?? label}>
      <Icon name={icon} size={16} />
      <span>{label}</span>
    </button>
  );
}

function Stack({ children }: { children: ReactNode }) {
  return <div className="rb-stack">{children}</div>;
}

/** Кнопка, прив'язана до команди активного подання. */
function useCmd() {
  const cmds = useCommands();
  return (id: CommandId) => ({
    onClick: () => runCommand(id),
    disabled: !cmds[id] || cmds[id]?.enabled === false,
    active: cmds[id]?.active,
  });
}

const VIEW_INFO: Record<ViewMode, { label: string; icon: string }> = {
  datasheet: { label: 'Режим таблиці', icon: 'datasheetView' },
  design: { label: 'Конструктор', icon: 'designView' },
  sql: { label: 'Режим SQL', icon: 'sql' },
  form: { label: 'Режим форми', icon: 'form' },
  report: { label: 'Режим звіту', icon: 'report' },
  preview: { label: 'Попередній перегляд', icon: 'preview' },
};

/**
 * Стрічка прокручується горизонтально (overflow), тож меню з position: absolute обрізалося б.
 * Тому випадне меню позиціонується відносно вікна під кнопкою.
 */
function menuPos(anchor: HTMLElement | null): CSSProperties | undefined {
  if (!anchor) return undefined;
  const r = anchor.getBoundingClientRect();
  return { position: 'fixed', top: r.bottom, left: Math.max(0, Math.min(r.left, window.innerWidth - 200)) };
}

function ViewGroup() {
  const tab = useAppState((s) => activeTab(s));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const enabled = tab?.kind === 'table' || tab?.kind === 'query' || tab?.kind === 'form' || tab?.kind === 'report';
  const views: ViewMode[] =
    tab?.kind === 'query'
      ? ['datasheet', 'sql', 'design']
      : tab?.kind === 'form'
        ? ['form', 'datasheet', 'design']
        : tab?.kind === 'report'
          ? ['report', 'preview', 'design']
          : ['datasheet', 'design'];
  const other: ViewMode = tab?.view === 'design' ? (tab.kind === 'form' ? 'form' : tab.kind === 'report' ? 'report' : 'datasheet') : 'design';
  return (
    <Group label="Подання">
      <div className="rb-split" ref={ref}>
        <button className="rb-big rb-split-main" disabled={!enabled} onClick={() => switchView(other)} title={VIEW_INFO[other].label}>
          <Icon name={VIEW_INFO[other].icon} size={32} />
        </button>
        <button className="rb-split-arrow" disabled={!enabled} onClick={() => setOpen(!open)}>
          Подання ▾
        </button>
        {open && (
          <div className="dropdown-menu" style={menuPos(ref.current)}>
            {views.map((v) => (
              <button
                key={v}
                onClick={() => {
                  setOpen(false);
                  switchView(v);
                }}
              >
                <Icon name={VIEW_INFO[v].icon} /> {VIEW_INFO[v].label}
              </button>
            ))}
          </div>
        )}
      </div>
    </Group>
  );
}

/** Кнопка «Додатково» з меню розширеного фільтра. */
function AdvancedMenu() {
  const cmds = useCommands();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const can = (id: CommandId) => !!cmds[id] && cmds[id]?.enabled !== false;
  return (
    <div className="rb-dd" ref={ref}>
      <Small icon="filter" label="Додатково ▾" onClick={() => setOpen(!open)} disabled={!can('advancedFilter') && !can('clearFilters')} />
      {open && (
        <div className="dropdown-menu" style={menuPos(ref.current)}>
          <button disabled={!can('clearFilters')} onClick={() => (setOpen(false), runCommand('clearFilters'))}>
            <Icon name="clearFilter" /> Очистити всі фільтри
          </button>
          <button disabled={!can('advancedFilter')} onClick={() => (setOpen(false), runCommand('advancedFilter'))}>
            <Icon name="filter" /> Розширений фільтр/сортування…
          </button>
        </div>
      )}
    </div>
  );
}

function HomeTab() {
  const cmd = useCmd();
  return (
    <>
      <ViewGroup />
      <Group label="Сортування й фільтр">
        <Big icon="filter" label="Фільтр" {...cmd('filter')} />
        <Stack>
          <Small icon="sortAsc" label="За зростанням" {...cmd('sortAsc')} active={false} />
          <Small icon="sortDesc" label="За спаданням" {...cmd('sortDesc')} active={false} />
          <Small icon="clearSort" label="Скасувати сортування" {...cmd('clearSort')} active={false} />
        </Stack>
        <Stack>
          <Small icon="filterSelection" label="Виділення" {...cmd('filterBySelection')} active={false} />
          <AdvancedMenu />
          <Small icon="toggleFilter" label="Застосувати фільтр" {...cmd('toggleFilter')} />
        </Stack>
      </Group>
      <Group label="Записи">
        <Big icon="refresh" label="Оновити все" {...cmd('refresh')} />
        <Stack>
          <Small icon="newRecord" label="Створити" {...cmd('newRecord')} />
          <Small icon="saveRecord" label="Зберегти" {...cmd('save')} />
          <Small icon="deleteRecord" label="Видалити" {...cmd('deleteRecord')} />
        </Stack>
      </Group>
      <Group label="Знайти">
        <Big icon="find" label="Знайти" {...cmd('find')} />
      </Group>
    </>
  );
}

function CreateTab() {
  return (
    <>
      <Group label="Таблиці">
        <Big icon="table" label="Таблиця" onClick={newTable} title="Створити нову порожню таблицю" />
        <Big icon="tableDesign" label="Конструктор таблиць" onClick={newTableDesign} title="Створити таблицю в режимі конструктора" />
      </Group>
      <Group label="Запити">
        <Big icon="query" label="Майстер запитів" disabled title={SOON} />
        <Big icon="query" label="Макет запиту" onClick={newQueryDesign} title="Конструктор запитів: створити запит" />
      </Group>
      <Group label="Форми">
        <Big icon="form" label="Форма" onClick={() => createAutoForm()} title="Створити форму для таблиці чи запиту, вибраних в області навігації" />
        <Big icon="formDesign" label="Конструктор форм" onClick={() => newFormDesign()} title="Створити нову порожню форму в режимі конструктора" />
        <Stack>
          <Small icon="blankForm" label="Пуста форма" onClick={() => newFormDesign(true)} title="Створити порожню форму зі списком полів" />
          <MoreForms />
        </Stack>
      </Group>
      <Group label="Звіти">
        <Big icon="report" label="Звіт" onClick={() => createAutoReport()} title="Створити звіт для таблиці чи запиту, вибраних в області навігації" />
        <Big icon="reportDesign" label="Конструктор звітів" onClick={() => newReportDesign()} title="Створити новий порожній звіт у режимі конструктора" />
        <Stack>
          <Small icon="blankReport" label="Пустий звіт" onClick={() => newReportDesign(true)} title="Створити порожній звіт зі списком полів" />
        </Stack>
      </Group>
    </>
  );
}

function ExternalTab({ onImport }: { onImport: () => void }) {
  return (
    <>
      <Group label="Імпорт і зв’язування">
        <Big icon="importFile" label="Відкрити файл бази" onClick={onImport} title="Відкрити базу даних з файлу .waccdb на комп’ютері" />
      </Group>
      <Group label="Експорт">
        <Big icon="exportFile" label="Зберегти базу у файл" onClick={exportDatabase} title="Завантажити всю базу даних на комп’ютер" />
      </Group>
    </>
  );
}

function ToolsTab() {
  return (
    <>
      <Group label="Зв’язки">
        <Big icon="relationships" label="Зв’язки" onClick={showRelationships} title="Відкрити вікно «Зв’язки» (схема даних)" />
      </Group>
      <Group label="База даних">
        <Big icon="properties" label="Властивості бази" onClick={renameDatabase} />
      </Group>
    </>
  );
}

function DesignTab() {
  const cmd = useCmd();
  return (
    <>
      <ViewGroup />
      <Group label="Знаряддя">
        <Big icon="key" label="Ключове поле" {...cmd('primaryKey')} />
        <Stack>
          <Small icon="insertRows" label="Вставити рядки" {...cmd('insertRows')} />
          <Small icon="deleteRows" label="Видалити рядки" {...cmd('deleteRows')} />
        </Stack>
      </Group>
      <Group label="Зберегти">
        <Big icon="save" label="Зберегти" {...cmd('save')} />
      </Group>
    </>
  );
}

function RelDesignTab() {
  const cmd = useCmd();
  return (
    <>
      <Group label="Знаряддя">
        <Big icon="relationships" label="Змінити зв’язки" {...cmd('editRelationship')} active={false} />
        <Stack>
          <Small icon="clearFilter" label="Очистити макет" {...cmd('clearLayout')} />
        </Stack>
      </Group>
      <Group label="Зв’язки">
        <Big icon="table" label="Додати таблиці" {...cmd('showTables')} />
        <Stack>
          <Small icon="delete" label="Приховати таблицю" {...cmd('hideTable')} />
          <Small icon="relationships" label="Прямі зв’язки" {...cmd('directRelationships')} />
          <Small icon="relationships" label="Усі зв’язки" {...cmd('allRelationships')} />
        </Stack>
      </Group>
      <Group label="Зв’язки">
        <Big icon="close" label="Закрити" {...cmd('closeTab')} />
      </Group>
    </>
  );
}

function QueryDesignTab() {
  const cmd = useCmd();
  return (
    <>
      <ViewGroup />
      <Group label="Результати">
        <Big icon="run" label="Запуск" {...cmd('run')} title="Виконати запит" />
      </Group>
      <Group label="Налаштування запиту">
        <Big icon="table" label="Додати таблиці" {...cmd('showTables')} />
        <Stack>
          <Small icon="insertCols" label="Вставити стовпці" {...cmd('insertColumns')} />
          <Small icon="deleteCols" label="Видалити стовпці" {...cmd('deleteColumns')} />
        </Stack>
      </Group>
      <Group label="Зберегти">
        <Big icon="save" label="Зберегти" {...cmd('save')} />
      </Group>
    </>
  );
}

/** «Інші форми»: кілька елементів і таблиця. */
function MoreForms() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div className="rb-dd" ref={ref}>
      <Small icon="moreForms" label="Інші форми ▾" onClick={() => setOpen(!open)} />
      {open && (
        <div className="dropdown-menu" style={menuPos(ref.current)}>
          <button onClick={() => (setOpen(false), createAutoForm('tabular'))}>
            <Icon name="moreForms" /> Кілька елементів
          </button>
          <button onClick={() => (setOpen(false), createAutoForm('datasheet'))}>
            <Icon name="datasheetView" /> Таблиця
          </button>
        </div>
      )}
    </div>
  );
}

const TOOLS: { type: ControlType | null; icon: string; label: string }[] = [
  { type: null, icon: 'pointer', label: 'Вибрати' },
  { type: 'textBox', icon: 'ctlTextBox', label: 'Текстове поле' },
  { type: 'label', icon: 'ctlLabel', label: 'Напис' },
  { type: 'button', icon: 'ctlButton', label: 'Кнопка' },
  { type: 'comboBox', icon: 'ctlCombo', label: 'Поле зі списком' },
  { type: 'checkBox', icon: 'ctlCheck', label: 'Прапорець' },
  { type: 'line', icon: 'ctlLine', label: 'Лінія' },
  { type: 'rectangle', icon: 'ctlRect', label: 'Прямокутник' },
];

function ControlsGallery() {
  const tab = useAppState((s) => activeTab(s));
  return (
    <Group label="Елементи керування">
      <div className="rb-gallery">
        {TOOLS.map((t) => (
          <button
            key={t.label}
            className={`rb-tool${(tab?.tool ?? null) === t.type ? ' pressed' : ''}`}
            title={t.label}
            aria-label={t.label}
            onClick={() => tab && updateTab(tab.key, { tool: t.type })}
          >
            <Icon name={t.icon} size={20} />
          </button>
        ))}
      </div>
    </Group>
  );
}

function FdDesignTab() {
  const cmd = useCmd();
  const tab = useAppState((s) => activeTab(s));
  const isReport = tab?.kind === 'report';
  return (
    <>
      <ViewGroup />
      <ControlsGallery />
      <Group label="Заголовок і примітка">
        <Stack>
          <Small icon="title" label="Назва" {...cmd('addTitle')} />
          <Small icon="dateTime" label="Дата й час" {...cmd('addDateTime')} />
          {isReport && <Small icon="pageNumbers" label="Номери сторінок" {...cmd('addPageNumbers')} />}
        </Stack>
      </Group>
      <Group label="Знаряддя">
        <Big icon="fieldList" label="Додати наявні поля" {...cmd('fieldList')} />
        <Big icon="properties" label="Аркуш властивостей" {...cmd('propertySheet')} title="Аркуш властивостей (F4)" />
        {isReport && <Big icon="groupSort" label="Групування й сортування" {...cmd('groupSort')} />}
      </Group>
      <Group label="Зберегти">
        <Big icon="save" label="Зберегти" {...cmd('save')} />
      </Group>
    </>
  );
}

function FdArrangeTab() {
  const cmd = useCmd();
  const tab = useAppState((s) => activeTab(s));
  return (
    <>
      <Group label="Вирівнювання">
        <Stack>
          <Small icon="alignLeft" label="Ліворуч" {...cmd('alignControlsLeft')} />
          <Small icon="alignRight" label="Праворуч" {...cmd('alignControlsRight')} />
        </Stack>
        <Stack>
          <Small icon="alignTop" label="Угору" {...cmd('alignControlsTop')} />
          <Small icon="alignBottom" label="Донизу" {...cmd('alignControlsBottom')} />
        </Stack>
      </Group>
      <Group label="Розмір">
        <Stack>
          <Small icon="sizeTallest" label="За найвищим" {...cmd('sizeToTallest')} />
          <Small icon="sizeWidest" label="За найширшим" {...cmd('sizeToWidest')} />
        </Stack>
      </Group>
      <Group label="Порядок">
        <Big icon="bringFront" label="На передній план" {...cmd('bringToFront')} />
        <Big icon="sendBack" label="На задній план" {...cmd('sendToBack')} />
      </Group>
      <Group label="Виділення">
        <Stack>
          <Small icon="pointer" label="Виділити все" {...cmd('selectAll')} active={false} />
          <Small icon="delete" label="Видалити" {...cmd('deleteControls')} />
        </Stack>
      </Group>
      <Group label="Розділи">
        {tab?.kind === 'form' ? (
          <Big icon="headerFooter" label="Заголовок і примітка форми" {...cmd('formHeaderFooter')} />
        ) : (
          <>
            <Big icon="headerFooter" label="Колонтитули" {...cmd('pageHeaderFooter')} />
            <Big icon="headerFooter" label="Заголовок і примітка звіту" {...cmd('reportHeaderFooter')} />
          </>
        )}
      </Group>
    </>
  );
}

const FONT_NAMES = ['Calibri', 'Arial', 'Times New Roman', 'Segoe UI', 'Verdana', 'Courier New', 'Georgia', 'Tahoma'];
const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

function FdFormatTab() {
  const cmd = useCmd();
  const bus = useDesignerBus();
  const first = bus?.selection[0];
  const none = !first;
  const apply = (p: Parameters<NonNullable<typeof bus>['apply']>[0]) => bus?.apply(p);
  return (
    <>
      <Group label="Шрифт">
        <div className="rb-font">
          <div className="rb-font-row">
            <select disabled={none} value={first?.fontName ?? 'Calibri'} onChange={(e) => apply({ fontName: e.target.value })} aria-label="Шрифт" className="rb-font-name">
              {FONT_NAMES.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <select disabled={none} value={first?.fontSize ?? 11} onChange={(e) => apply({ fontSize: Number(e.target.value) })} aria-label="Розмір шрифту">
              {FONT_SIZES.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </div>
          <div className="rb-font-row">
            <button className={`rb-icon${cmd('bold').active ? ' pressed' : ''}`} title="Напівжирний" onClick={cmd('bold').onClick} disabled={cmd('bold').disabled}>
              <Icon name="bold" />
            </button>
            <button className={`rb-icon${cmd('italic').active ? ' pressed' : ''}`} title="Курсив" onClick={cmd('italic').onClick} disabled={cmd('italic').disabled}>
              <Icon name="italic" />
            </button>
            <button className={`rb-icon${cmd('underline').active ? ' pressed' : ''}`} title="Підкреслення" onClick={cmd('underline').onClick} disabled={cmd('underline').disabled}>
              <Icon name="underline" />
            </button>
            <label className="rb-color" title="Колір шрифту">
              <span style={{ borderBottomColor: first?.foreColor ?? '#000' }}>А</span>
              <input type="color" disabled={none} value={/^#[0-9a-f]{6}$/i.test(first?.foreColor ?? '') ? first!.foreColor : '#000000'} onChange={(e) => apply({ foreColor: e.target.value })} />
            </label>
            <button className={`rb-icon${cmd('alignLeft').active ? ' pressed' : ''}`} title="Вирівняти текст ліворуч" onClick={cmd('alignLeft').onClick} disabled={cmd('alignLeft').disabled}>
              <Icon name="textLeft" />
            </button>
            <button className={`rb-icon${cmd('alignCenter').active ? ' pressed' : ''}`} title="По центру" onClick={cmd('alignCenter').onClick} disabled={cmd('alignCenter').disabled}>
              <Icon name="textCenter" />
            </button>
            <button className={`rb-icon${cmd('alignRight').active ? ' pressed' : ''}`} title="Вирівняти текст праворуч" onClick={cmd('alignRight').onClick} disabled={cmd('alignRight').disabled}>
              <Icon name="textRight" />
            </button>
          </div>
        </div>
      </Group>
      <Group label="Фон і межі">
        <div className="rb-font">
          <label className="rb-color wide" title="Колір фону">
            <span style={{ borderBottomColor: first?.backColor ?? '#fff' }}>Колір фону</span>
            <input
              type="color"
              disabled={none}
              value={/^#[0-9a-f]{6}$/i.test(first?.backColor ?? '') ? first!.backColor : '#ffffff'}
              onChange={(e) => apply({ backColor: e.target.value, backStyle: 'normal' })}
            />
          </label>
          <label className="rb-color wide" title="Колір контуру">
            <span style={{ borderBottomColor: first?.borderColor ?? '#000' }}>Колір контуру</span>
            <input
              type="color"
              disabled={none}
              value={/^#[0-9a-f]{6}$/i.test(first?.borderColor ?? '') ? first!.borderColor : '#000000'}
              onChange={(e) => apply({ borderColor: e.target.value, borderStyle: first?.borderStyle === 'transparent' || !first?.borderStyle ? 'solid' : first.borderStyle })}
            />
          </label>
        </div>
      </Group>
    </>
  );
}

function PreviewTab() {
  const cmd = useCmd();
  const tab = useAppState((s) => activeTab(s));
  const r = tab?.reportDraft;
  const set = (patch: Parameters<typeof updateTab>[1]) => tab && updateTab(tab.key, patch);
  const setReport = (p: Partial<NonNullable<typeof r>>) => tab && r && updateTab(tab.key, { reportDraft: { ...r, ...p }, dirty: true });
  return (
    <>
      <Group label="Друк">
        <Big icon="print" label="Друк" {...cmd('print')} title="Друкувати звіт (Ctrl+P)" />
      </Group>
      <Group label="Розмір сторінки">
        <Stack>
          {(Object.keys(PAPER) as (keyof typeof PAPER)[]).map((k) => (
            <Small key={k} icon="pageSetup" label={k} active={r?.paperSize === k} onClick={() => setReport({ paperSize: k })} />
          ))}
        </Stack>
      </Group>
      <Group label="Макет сторінки">
        <Big icon="portrait" label="Книжкова" active={r?.orientation === 'portrait'} onClick={() => setReport({ orientation: 'portrait' })} />
        <Big icon="landscape" label="Альбомна" active={r?.orientation === 'landscape'} onClick={() => setReport({ orientation: 'landscape' })} />
      </Group>
      <Group label="Масштаб">
        <Big icon="zoom" label="Масштаб" onClick={() => set({ zoom: (tab?.zoom ?? 0) > 0 ? 0 : 1 })} title="Перемкнути між «По розміру сторінки» і 100 %" />
        <Big icon="onePage" label="Одна сторінка" active={(tab?.pagesPerView ?? 1) === 1} onClick={() => set({ pagesPerView: 1, zoom: 0 })} />
        <Big icon="twoPages" label="Дві сторінки" active={tab?.pagesPerView === 2} onClick={() => set({ pagesPerView: 2, zoom: 0 })} />
        <Big icon="morePages" label="Чотири сторінки" active={tab?.pagesPerView === 4} onClick={() => set({ pagesPerView: 4, zoom: 0 })} />
      </Group>
      <Group label="Дані">
        <Big icon="refresh" label="Оновити все" {...cmd('refresh')} />
      </Group>
      <Group label="Закрити">
        <Big icon="closePreview" label="Закрити попередній перегляд" {...cmd('closeTab')} active={false} />
      </Group>
    </>
  );
}
