import { useState } from 'react';
import { sourceFields } from '../../data/forms';
import type { FieldDef } from '../../data/types';
import { useAppState } from '../../store';
import { Icon } from '../../ui/icons';
import type { Def } from './Designer';

/** Область «Список полів» (Додати наявні поля). */
export function FieldList({ def, fields, onAdd, onClose }: { def: Def; fields: FieldDef[]; onAdd: (f: FieldDef, source: string) => void; onClose: () => void }) {
  const db = useAppState((s) => s.db);
  const [open, setOpen] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const item = (f: FieldDef, source: string) => (
    <div
      key={source + f.name}
      className="fl-item"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-webaccess-field', JSON.stringify({ source, field: f.name }));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onDoubleClick={() => onAdd(f, source)}
      title="Перетягніть поле у форму або двічі клацніть його"
    >
      {f.name}
    </div>
  );
  const others = [...db.tables.map((t) => ({ name: t.name, icon: 'table' })), ...db.queries.map((q) => ({ name: q.name, icon: 'query' }))].filter(
    (x) => x.name.toLocaleLowerCase('uk') !== def.recordSource.trim().toLocaleLowerCase('uk'),
  );
  return (
    <div className="side-pane field-list">
      <div className="side-pane-title">
        <span>Список полів</span>
        <button onClick={onClose} title="Закрити">
          ×
        </button>
      </div>
      <div className="side-pane-body">
        {def.recordSource.trim() ? (
          <>
            <div className="fl-caption">Поля, доступні для цього подання:</div>
            <div className="fl-group-title">
              <Icon name="table" size={14} /> {def.recordSource}
            </div>
            {fields.length ? fields.map((f) => item(f, def.recordSource)) : <div className="fl-empty">Джерело записів не знайдено.</div>}
          </>
        ) : (
          <div className="fl-caption">У цього об’єкта ще немає джерела записів. Перетягніть поле таблиці — її буде призначено джерелом.</div>
        )}
        {(showAll || !def.recordSource.trim()) && (
          <>
            {def.recordSource.trim() && <div className="fl-caption">Поля, доступні в інших таблицях (лише для перегляду):</div>}
            {others.map((o) => {
              const isOpen = open.includes(o.name);
              return (
                <div key={o.name}>
                  <button className="fl-group-title btnlike" onClick={() => setOpen(isOpen ? open.filter((x) => x !== o.name) : [...open, o.name])}>
                    {isOpen ? '⊟' : '⊞'} <Icon name={o.icon} size={14} /> {o.name}
                  </button>
                  {isOpen &&
                    sourceFields(db, o.name).map((f) =>
                      def.recordSource.trim() ? (
                        <div key={f.name} className="fl-item disabled">
                          {f.name}
                        </div>
                      ) : (
                        item(f, o.name)
                      ),
                    )}
                </div>
              );
            })}
          </>
        )}
      </div>
      {def.recordSource.trim() && (
        <div className="side-pane-foot">
          <button className="linklike" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Показати лише поля поточного джерела записів' : 'Показати всі таблиці'}
          </button>
        </div>
      )}
    </div>
  );
}
