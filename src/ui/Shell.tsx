import { useEffect, useRef, useState } from 'react';
import { exportDatabase, newDatabase, newTable, openDemoDatabase, renameDatabase, requestCloseTab, saveActive, switchView } from '../actions';
import { activeTab, setState, useAppState, useDialogs, type DialogRequest } from '../store';
import { AccessLogo, Icon } from './icons';
import { fullscreenSupported, toggleFullscreen, useIsFullscreen } from './Splash';

export function TitleBar() {
  const dbName = useAppState((s) => s.db.name);
  const fs = useIsFullscreen();
  return (
    <div className="title-bar">
      <div className="qat">
        <AccessLogo size={18} />
        <button title="Зберегти (Ctrl+S)" onClick={() => saveActive()}>
          <Icon name="save" size={16} />
        </button>
      </div>
      <div className="title-text">{dbName} : База даних - WebAccess</div>
      <div className="title-user">Вебверсія</div>
      {fullscreenSupported() && (
        <button className="fs-toggle" onClick={toggleFullscreen} title={fs ? 'Вийти з повноекранного режиму' : 'Повноекранний режим'}>
          {fs ? '🗗' : '⛶'}
        </button>
      )}
    </div>
  );
}

const VIEW_LABEL: Record<string, string> = {
  datasheet: 'Режим таблиці',
  design: 'Режим конструктора',
  sql: 'Режим SQL',
  form: 'Режим форми',
  report: 'Режим звіту',
  preview: 'Попередній перегляд',
};

export function StatusBar() {
  const tab = useAppState((s) => activeTab(s));
  const status = useAppState((s) => s.statusText);
  const filtered = tab?.view === 'datasheet' && tab.filterOn && ((tab.filters?.length ?? 0) > 0 || !!tab.advFilter?.length);
  return (
    <div className="status-bar">
      <span className="status-text">
        {tab ? (status !== 'Готово' ? status : tab.kind === 'relationships' || tab.kind === 'filter' ? 'Готово' : VIEW_LABEL[tab.view]) : status}
      </span>
      <span className="status-right">
        {filtered && <span className="status-flag">Відфільтровано</span>}
        {tab?.kind === 'query' && (
          <>
            <button className={`status-view${tab.view === 'datasheet' ? ' on' : ''}`} title="Режим таблиці" onClick={() => switchView('datasheet')}>
              <Icon name="datasheetView" size={14} />
            </button>
            <button className={`status-view sql${tab.view === 'sql' ? ' on' : ''}`} title="Режим SQL" onClick={() => switchView('sql')}>
              SQL
            </button>
            <button className={`status-view${tab.view === 'design' ? ' on' : ''}`} title="Конструктор" onClick={() => switchView('design')}>
              <Icon name="designView" size={14} />
            </button>
          </>
        )}
        {tab?.kind === 'form' && (
          <>
            <button className={`status-view${tab.view === 'form' ? ' on' : ''}`} title="Режим форми" onClick={() => switchView('form')}>
              <Icon name="form" size={14} />
            </button>
            <button className={`status-view${tab.view === 'datasheet' ? ' on' : ''}`} title="Режим таблиці" onClick={() => switchView('datasheet')}>
              <Icon name="datasheetView" size={14} />
            </button>
            <button className={`status-view${tab.view === 'design' ? ' on' : ''}`} title="Конструктор" onClick={() => switchView('design')}>
              <Icon name="designView" size={14} />
            </button>
          </>
        )}
        {tab?.kind === 'report' && (
          <>
            <button className={`status-view${tab.view === 'report' ? ' on' : ''}`} title="Режим звіту" onClick={() => switchView('report')}>
              <Icon name="report" size={14} />
            </button>
            <button className={`status-view${tab.view === 'preview' ? ' on' : ''}`} title="Попередній перегляд" onClick={() => switchView('preview')}>
              <Icon name="preview" size={14} />
            </button>
            <button className={`status-view${tab.view === 'design' ? ' on' : ''}`} title="Конструктор" onClick={() => switchView('design')}>
              <Icon name="designView" size={14} />
            </button>
          </>
        )}
        {tab?.kind === 'table' && (
          <>
            <button
              className={`status-view${tab.view === 'datasheet' ? ' on' : ''}`}
              title="Режим таблиці"
              onClick={() => switchView('datasheet')}
            >
              <Icon name="datasheetView" size={14} />
            </button>
            <button className={`status-view${tab.view === 'design' ? ' on' : ''}`} title="Конструктор" onClick={() => switchView('design')}>
              <Icon name="designView" size={14} />
            </button>
          </>
        )}
      </span>
    </div>
  );
}

export function DocTabs() {
  const tabs = useAppState((s) => s.tabs);
  const activeKey = useAppState((s) => s.activeKey);
  const db = useAppState((s) => s.db);
  return (
    <div className="doc-tabs" role="tablist">
      {tabs.map((t) => {
        const name =
          t.kind === 'relationships'
            ? 'Зв’язки'
            : t.kind === 'form'
              ? (t.view !== 'design' && t.formDraft?.caption) || (t.formDraft?.name ?? 'Форма')
            : t.kind === 'report'
              ? (t.view !== 'design' && t.reportDraft?.caption) || (t.reportDraft?.name ?? 'Звіт')
            : t.kind === 'query' || t.kind === 'filter'
              ? (t.queryDraft?.name ?? 'Запит')
              : t.objectId
                ? (db.tables.find((x) => x.id === t.objectId)?.name ?? '?')
                : (t.draft?.name ?? 'Таблиця');
        const icon =
          t.kind === 'relationships' ? 'relationships' : t.kind === 'form' ? 'form' : t.kind === 'report' ? 'report' : t.kind === 'query' ? 'query' : t.kind === 'filter' ? 'filter' : t.view === 'design' ? 'tableDesign' : 'table';
        return (
          <div
            key={t.key}
            role="tab"
            aria-selected={t.key === activeKey}
            className={`doc-tab${t.key === activeKey ? ' active' : ''}`}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                requestCloseTab(t.key);
              }
            }}
            onClick={() => setState({ activeKey: t.key })}
          >
            <Icon name={icon} size={14} />
            <span>{name}</span>
            <button
              className="doc-tab-close"
              title="Закрити"
              onClick={(e) => {
                e.stopPropagation();
                requestCloseTab(t.key);
              }}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function Backstage({ onImport }: { onImport: () => void }) {
  const db = useAppState((s) => s.db);
  const [page, setPage] = useState<'home' | 'info'>('home');
  const rows = db.tables.reduce((n, t) => n + t.rows.length, 0);
  const size = new Blob([JSON.stringify(db)]).size;
  const close = () => setState({ backstage: false });
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="backstage">
      <div className="backstage-side">
        <button className="backstage-back" onClick={close} title="Назад">
          ←
        </button>
        <button className={page === 'home' ? 'on' : ''} onClick={() => setPage('home')}>
          Основне
        </button>
        <button onClick={newDatabase}>Створити</button>
        <button onClick={onImport}>Відкрити</button>
        <button className={page === 'info' ? 'on' : ''} onClick={() => setPage('info')}>
          Відомості
        </button>
        <button onClick={exportDatabase}>Зберегти як</button>
        <button onClick={close}>Закрити</button>
      </div>
      <div className="backstage-main">
        {page === 'home' ? (
          <>
            <h1>Доброго дня</h1>
            <div className="bs-tiles">
              <button className="bs-tile" onClick={newDatabase}>
                <Icon name="newDb" size={48} />
                <span>Пуста база даних</span>
              </button>
              <button
                className="bs-tile"
                onClick={() => {
                  close();
                  newTable();
                }}
              >
                <Icon name="table" size={48} />
                <span>Нова таблиця в поточній базі</span>
              </button>
              <button className="bs-tile" onClick={onImport}>
                <Icon name="open" size={48} />
                <span>Відкрити файл бази з комп’ютера</span>
              </button>
              <button className="bs-tile" onClick={exportDatabase}>
                <Icon name="exportFile" size={48} />
                <span>Зберегти базу у файл</span>
              </button>
              <button className="bs-tile" onClick={openDemoDatabase}>
                <Icon name="relationships" size={48} />
                <span>Навчальна база «Автобуси та маршрути»</span>
              </button>
            </div>
            <p className="bs-note">
              База даних автоматично зберігається в сховищі цього браузера (localStorage). Щоб перенести її на інший комп’ютер чи
              зробити резервну копію, скористайтеся командою «Зберегти як».
            </p>
          </>
        ) : (
          <>
            <h1>Відомості</h1>
            <h2>{db.name}</h2>
            <table className="bs-info">
              <tbody>
                <tr>
                  <th>Таблиць</th>
                  <td>{db.tables.length}</td>
                </tr>
                <tr>
                  <th>Записів</th>
                  <td>{rows}</td>
                </tr>
                <tr>
                  <th>Розмір</th>
                  <td>{(size / 1024).toFixed(1)} КБ</td>
                </tr>
                <tr>
                  <th>Створено</th>
                  <td>{new Date(db.createdAt).toLocaleString('uk-UA')}</td>
                </tr>
                <tr>
                  <th>Змінено</th>
                  <td>{new Date(db.modifiedAt).toLocaleString('uk-UA')}</td>
                </tr>
              </tbody>
            </table>
            <button className="btn" onClick={renameDatabase}>
              Перейменувати базу даних…
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const ICON_CHAR: Record<string, string> = { error: '✕', warning: '!', question: '?', info: 'i' };

function Dialog({ d }: { d: DialogRequest }) {
  const [input, setInput] = useState(d.input?.value ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  // елемент, який мав фокус до появи діалогу (запам'ятовуємо під час першого рендера)
  const [prev] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const focusOwn = () => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      } else primaryRef.current?.focus();
    };
    focusOwn();
    // повторно після відкладеного повернення фокуса від попереднього діалогу (StrictMode, ланцюжок діалогів)
    const t = setTimeout(focusOwn, 0);
    // після закриття повертаємо фокус туди, де він був (клітинка, сітка тощо)
    return () => {
      clearTimeout(t);
      if (prev && prev.isConnected) setTimeout(() => prev.focus({ preventScroll: true }), 0);
    };
  }, [prev]);
  const cancelValue = d.buttons.find((b) => b.value === 'cancel' || b.value === 'no')?.value ?? d.buttons[0].value;
  const primary = d.buttons.find((b) => b.primary) ?? d.buttons[0];
  return (
    <div className="modal-backdrop">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={d.title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            d.resolve({ button: cancelValue });
          }
          if (e.key === 'Enter' && d.input) {
            e.preventDefault();
            d.resolve({ button: primary.value, input });
          }
        }}
      >
        <div className="dialog-title">
          <span>{d.title}</span>
          <button className="dialog-x" onClick={() => d.resolve({ button: cancelValue })} aria-label="Закрити">
            ×
          </button>
        </div>
        <div className="dialog-body">
          {d.icon && <div className={`dialog-icon ${d.icon}`}>{ICON_CHAR[d.icon]}</div>}
          <div className="dialog-content">
            {d.message && <div className="dialog-message">{d.message}</div>}
            {d.input && (
              <label className="dialog-input">
                {d.input.label}
                <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} />
              </label>
            )}
          </div>
        </div>
        <div className="dialog-buttons">
          {d.buttons.map((b) => (
            <button
              key={b.value}
              ref={b === primary ? primaryRef : undefined}
              className={`btn${b.primary ? ' primary' : ''}`}
              onClick={() => d.resolve({ button: b.value, input })}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Dialogs() {
  const dialogs = useDialogs();
  const d = dialogs[0];
  return d ? <Dialog key={d.id} d={d} /> : null;
}
