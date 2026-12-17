import { useRef, useState } from 'react';
import {
  copyObjectInteractive,
  createAutoForm,
  createAutoReport,
  deleteObjectInteractive,
  newFormDesign,
  newQueryDesign,
  newReportDesign,
  newTable,
  newTableDesign,
  printReportById,
  renameObjectInteractive,
} from '../actions';
import type { ObjectKind } from '../data/types';
import { openObject, setState, useAppState } from '../store';
import { ContextMenu, type MenuState } from './ContextMenu';
import { Icon } from './icons';

interface Group {
  kind: ObjectKind;
  label: string;
  icon: string;
  items: { id: string; name: string; description?: string }[];
}

export function NavPane() {
  const tables = useAppState((s) => s.db.tables);
  const queries = useAppState((s) => s.db.queries);
  const forms = useAppState((s) => s.db.forms);
  const reports = useAppState((s) => s.db.reports);
  const selected = useAppState((s) => s.selectedObjectId);
  const collapsed = useAppState((s) => s.navCollapsed);
  const [search, setSearch] = useState('');
  const [closedGroups, setClosedGroups] = useState<ObjectKind[]>([]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const lastPointer = useRef('mouse');

  if (collapsed) {
    return (
      <div className="nav-pane collapsed" onClick={() => setState({ navCollapsed: false })} title="Відкрити область навігації">
        <button className="nav-toggle">»</button>
        <div className="nav-vertical">Область навігації</div>
      </div>
    );
  }

  const q = search.trim().toLocaleLowerCase('uk');
  const prep = <T extends { id: string; name: string }>(list: T[]) =>
    [...list].filter((t) => !q || t.name.toLocaleLowerCase('uk').includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'uk'));

  const groups: Group[] = [
    { kind: 'table', label: 'Таблиці', icon: 'table', items: prep(tables) },
    { kind: 'query', label: 'Запити', icon: 'query', items: prep(queries) },
    { kind: 'form', label: 'Форми', icon: 'form', items: prep(forms) },
    { kind: 'report', label: 'Звіти', icon: 'report', items: prep(reports) },
  ];

  const open = (kind: ObjectKind, id: string, design = false) => openObject(kind, id, design ? 'design' : 'datasheet');
  const openSql = (id: string) => openObject('query', id, 'sql');

  const itemMenu = (kind: ObjectKind, id: string, x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { label: 'Відкрити', icon: kind === 'form' ? 'form' : kind === 'report' ? 'report' : 'datasheetView', onClick: () => open(kind, id) },
        ...(kind === 'query' ? [{ label: 'Режим SQL', icon: 'sql', onClick: () => openSql(id) }] : []),
        ...(kind === 'report'
          ? [
              { label: 'Попередній перегляд', icon: 'preview', onClick: () => openObject('report', id, 'preview') },
              { label: 'Друк…', icon: 'print', onClick: () => printReportById(id) },
            ]
          : []),
        { label: 'Конструктор', icon: 'designView', onClick: () => open(kind, id, true) },
        { separator: true },
        { label: 'Перейменувати', icon: 'rename', onClick: () => renameObjectInteractive(id, kind) },
        { label: 'Копіювати', icon: 'copy', onClick: () => copyObjectInteractive(id, kind) },
        { label: 'Видалити', icon: 'delete', onClick: () => deleteObjectInteractive(id, kind) },
      ],
    });

  return (
    <>
      <div className="nav-backdrop" onClick={() => setState({ navCollapsed: true })} />
      <div className="nav-pane">
        <div className="nav-header">
          <span>Усі об’єкти Access</span>
          <button className="nav-toggle" title="Закрити область навігації" onClick={() => setState({ navCollapsed: true })}>
            «
          </button>
        </div>
        <div className="nav-search">
          <input placeholder="Пошук..." value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Пошук об’єктів" />
          <Icon name="find" size={14} />
        </div>
        <div
          className="nav-body"
          onContextMenu={(e) => {
            if (e.target !== e.currentTarget) return;
            e.preventDefault();
            setMenu({
              x: e.clientX,
              y: e.clientY,
              items: [
                { label: 'Створити таблицю', icon: 'table', onClick: newTable },
                { label: 'Конструктор таблиць', icon: 'tableDesign', onClick: newTableDesign },
                { label: 'Макет запиту', icon: 'query', onClick: newQueryDesign },
                { separator: true },
                { label: 'Форма', icon: 'form', onClick: () => createAutoForm() },
                { label: 'Конструктор форм', icon: 'formDesign', onClick: () => newFormDesign() },
                { label: 'Звіт', icon: 'report', onClick: () => createAutoReport() },
                { label: 'Конструктор звітів', icon: 'reportDesign', onClick: () => newReportDesign() },
              ],
            });
          }}
        >
          {groups.map((g) => {
            const isOpen = !closedGroups.includes(g.kind);
            return (
              <div key={g.kind}>
                <button
                  className="nav-group"
                  onClick={() => setClosedGroups(isOpen ? [...closedGroups, g.kind] : closedGroups.filter((k) => k !== g.kind))}
                  aria-expanded={isOpen}
                >
                  <span>{g.label}</span>
                  <span className="chev">{isOpen ? '⌃' : '⌄'}</span>
                </button>
                {isOpen &&
                  g.items.map((t) => (
                    <div
                      key={t.id}
                      tabIndex={0}
                      draggable={g.kind === 'table' || g.kind === 'query'}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(g.kind === 'table' ? 'application/x-webaccess-table' : 'application/x-webaccess-query', t.id);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      className={`nav-item${selected === t.id ? ' selected' : ''}`}
                      onPointerDown={(e) => (lastPointer.current = e.pointerType)}
                      onClick={() => {
                        setState({ selectedObjectId: t.id });
                        // на сенсорному екрані об'єкт відкривається одним дотиком
                        if (lastPointer.current === 'touch') open(g.kind, t.id);
                      }}
                      onDoubleClick={() => open(g.kind, t.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') open(g.kind, t.id, e.ctrlKey);
                        if (e.key === 'Delete') deleteObjectInteractive(t.id, g.kind);
                        if (e.key === 'F2') renameObjectInteractive(t.id, g.kind);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setState({ selectedObjectId: t.id });
                        itemMenu(g.kind, t.id, e.clientX, e.clientY);
                      }}
                      title={t.description || t.name}
                    >
                      <Icon name={g.icon} />
                      <span>{t.name}</span>
                    </div>
                  ))}
                {isOpen && g.kind === 'table' && tables.length === 0 && (
                  <div className="nav-empty">Таблиць ще немає. Створіть таблицю на вкладці «Створення».</div>
                )}
                {isOpen && g.kind === 'form' && forms.length === 0 && (
                  <div className="nav-empty">Форм ще немає. Виберіть таблицю й натисніть «Створення» → «Форма».</div>
                )}
                {isOpen && g.kind === 'report' && reports.length === 0 && (
                  <div className="nav-empty">Звітів ще немає. Виберіть таблицю й натисніть «Створення» → «Звіт».</div>
                )}
                {isOpen && g.kind === 'query' && queries.length === 0 && (
                  <div className="nav-empty">Збережених запитів ще немає. Створіть запит: «Створення» → «Макет запиту», потім «Зберегти».</div>
                )}
              </div>
            );
          })}
        </div>
        <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      </div>
    </>
  );
}
