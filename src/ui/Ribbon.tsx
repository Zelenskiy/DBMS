import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { exportDatabase, newQueryDesign, newTable, newTableDesign, renameDatabase, switchView } from '../actions';
import type { ViewMode } from '../store';
import { activeTab, openRelationships, runCommand, setState, useAppState, useCommands, type CommandId } from '../store';
import { prepareRelationshipsLayout } from '../views/Relationships';
import { Icon } from './icons';

const SOON = 'Буде доступно на наступних етапах розробки';

type TabId = 'home' | 'create' | 'external' | 'tools' | 'design' | 'relDesign' | 'queryDesign';

export function showRelationships() {
  prepareRelationshipsLayout();
  openRelationships();
}

export function Ribbon({ onImport }: { onImport: () => void }) {
  const tab = useAppState((s) => activeTab(s));
  const isDesign = tab?.kind === 'table' && tab.view === 'design';
  const isRel = tab?.kind === 'relationships';
  const isQuery = tab?.kind === 'query' && tab.view !== 'datasheet';
  const prevQuery = useRef(isQuery);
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
    prevDesign.current = isDesign;
    prevRel.current = isRel;
  }, [isDesign, isRel, isQuery, current]);

  const tabs: { id: TabId; label: string; contextual?: string }[] = [
    { id: 'home', label: 'Основне' },
    { id: 'create', label: 'Створення' },
    { id: 'external', label: 'Зовнішні дані' },
    { id: 'tools', label: 'Знаряддя бази даних' },
  ];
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
  const enabled = tab?.kind === 'table' || tab?.kind === 'query';
  const views: ViewMode[] = tab?.kind === 'query' ? ['datasheet', 'sql', 'design'] : ['datasheet', 'design'];
  const other: ViewMode = tab?.view === 'design' ? 'datasheet' : 'design';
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
        <Big icon="form" label="Форма" disabled title={SOON} />
        <Big icon="form" label="Конструктор форм" disabled title={SOON} />
      </Group>
      <Group label="Звіти">
        <Big icon="report" label="Звіт" disabled title={SOON} />
        <Big icon="report" label="Конструктор звітів" disabled title={SOON} />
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
