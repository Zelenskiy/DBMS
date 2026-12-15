import { useRef, useState } from 'react';
import { copyTableInteractive, deleteObjectInteractive, newTable, newTableDesign, renameObjectInteractive } from '../actions';
import { openObject, setState, useAppState } from '../store';
import { ContextMenu, type MenuState } from './ContextMenu';
import { Icon } from './icons';

export function NavPane() {
  const tables = useAppState((s) => s.db.tables);
  const selected = useAppState((s) => s.selectedObjectId);
  const collapsed = useAppState((s) => s.navCollapsed);
  const [search, setSearch] = useState('');
  const [groupOpen, setGroupOpen] = useState(true);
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
  const shown = [...tables]
    .filter((t) => !q || t.name.toLocaleLowerCase('uk').includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'uk'));

  const itemMenu = (id: string, x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { label: 'Відкрити', icon: 'datasheetView', onClick: () => openObject('table', id, 'datasheet') },
        { label: 'Конструктор', icon: 'designView', onClick: () => openObject('table', id, 'design') },
        { separator: true },
        { label: 'Перейменувати', icon: 'rename', onClick: () => renameObjectInteractive(id) },
        { label: 'Копіювати', icon: 'copy', onClick: () => copyTableInteractive(id) },
        { label: 'Видалити', icon: 'delete', onClick: () => deleteObjectInteractive(id) },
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
            ],
          });
        }}
      >
        <button className="nav-group" onClick={() => setGroupOpen(!groupOpen)} aria-expanded={groupOpen}>
          <span>Таблиці</span>
          <span className="chev">{groupOpen ? '⌃' : '⌄'}</span>
        </button>
        {groupOpen &&
          shown.map((t) => (
            <div
              key={t.id}
              tabIndex={0}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-webaccess-table', t.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              className={`nav-item${selected === t.id ? ' selected' : ''}`}
              onPointerDown={(e) => (lastPointer.current = e.pointerType)}
              onClick={() => {
                setState({ selectedObjectId: t.id });
                // на сенсорному екрані таблиця відкривається одним дотиком
                if (lastPointer.current === 'touch') openObject('table', t.id, 'datasheet');
              }}
              onDoubleClick={() => openObject('table', t.id, 'datasheet')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') openObject('table', t.id, e.ctrlKey ? 'design' : 'datasheet');
                if (e.key === 'Delete') deleteObjectInteractive(t.id);
                if (e.key === 'F2') renameObjectInteractive(t.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setState({ selectedObjectId: t.id });
                itemMenu(t.id, e.clientX, e.clientY);
              }}
              title={t.description || t.name}
            >
              <Icon name="table" />
              <span>{t.name}</span>
            </div>
          ))}
        {groupOpen && tables.length === 0 && <div className="nav-empty">Таблиць ще немає. Створіть таблицю на вкладці «Створення».</div>}
      </div>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
    </>
  );
}
