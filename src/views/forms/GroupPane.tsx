import { useState } from 'react';
import { CM, newControl, newGroupLevel, syncGroupSections, uniqueControlName } from '../../data/forms';
import type { FieldDef, GroupLevel, ReportDef, TotalFn } from '../../data/types';

const FN_LABEL: Record<Exclude<TotalFn, ''>, { label: string; fn: string }> = {
  sum: { label: 'Сума', fn: 'Sum' },
  avg: { label: 'Середнє', fn: 'Avg' },
  count: { label: 'Кількість значень', fn: 'Count' },
  max: { label: 'Максимум', fn: 'Max' },
  min: { label: 'Мінімум', fn: 'Min' },
};

const isNumeric = (f?: FieldDef) => !!f && (f.type === 'number' || f.type === 'currency' || f.type === 'autoNumber');

/** Область «Групування, сортування й підсумки» конструктора звітів. */
export function GroupPane({ report, fields, onChange, onClose }: { report: ReportDef; fields: FieldDef[]; onChange: (r: ReportDef) => void; onClose: () => void }) {
  const [more, setMore] = useState<string | null>(null);
  const [total, setTotal] = useState<{ field: string; fn: Exclude<TotalFn, ''>; grand: boolean }>({ field: '', fn: 'sum', grand: false });

  const set = (groups: GroupLevel[]) => onChange(syncGroupSections({ ...report, groups }));
  const patch = (id: string, p: Partial<GroupLevel>) => set(report.groups.map((g) => (g.id === id ? { ...g, ...p } : g)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= report.groups.length) return;
    const g = [...report.groups];
    [g[i], g[j]] = [g[j], g[i]];
    set(g);
  };
  const add = (sortOnly: boolean) => {
    const f = fields[0]?.name ?? '';
    set([...report.groups, newGroupLevel(f, sortOnly)]);
    setMore(null);
  };

  /** Додає підсумкове поле в примітку групи (і, за бажанням, у примітку звіту). */
  const addTotal = (g: GroupLevel) => {
    if (!total.field) return;
    const f = fields.find((x) => x.name === total.field);
    const fn = !isNumeric(f) && total.fn !== 'count' ? 'count' : total.fn;
    let r = syncGroupSections({ ...report, groups: report.groups.map((x) => (x.id === g.id ? { ...x, footer: true } : x)) });
    const detailCtl = Object.values(r.sections.detail.controls).find((c) => c.controlSource === total.field);
    const mk = (key: string) => {
      const c = newControl('textBox', {
        name: uniqueControlName(r, `${FN_LABEL[fn].fn}Of${total.field}`.replace(/\s+/g, '')),
        controlSource: `=${FN_LABEL[fn].fn}([${total.field}])`,
        left: detailCtl?.left ?? 0.3 * CM,
        top: 0.1 * CM,
        width: detailCtl?.width ?? 3 * CM,
        height: 0.55 * CM,
        textAlign: 'right',
        bold: true,
        format: fn === 'count' ? '' : (detailCtl?.format ?? ''),
        borderStyle: 'transparent',
        backStyle: 'transparent',
      });
      const s = r.sections[key];
      r = { ...r, sections: { ...r.sections, [key]: { ...s, controls: [...s.controls, c] } } };
    };
    mk(`groupFooter:${g.id}`);
    if (total.grand) {
      if (!r.sections.reportFooter) r = { ...r, sections: { ...r.sections, reportFooter: { height: 0.8 * CM, visible: true, backColor: '#ffffff', controls: [] } } };
      mk('reportFooter');
    }
    onChange(r);
  };

  return (
    <div className="group-pane">
      <div className="side-pane-title">
        <span>Групування, сортування й підсумки</span>
        <button onClick={onClose} title="Закрити">
          ×
        </button>
      </div>
      <div className="gp-body">
        {report.groups.map((g, i) => {
          const f = fields.find((x) => x.name === g.field);
          const textual = !f || f.type === 'shortText' || f.type === 'longText';
          const orders = textual
            ? [
                { v: 'asc', l: 'від А до Я' },
                { v: 'desc', l: 'від Я до А' },
              ]
            : f.type === 'dateTime'
              ? [
                  { v: 'asc', l: 'від найстаріших до найновіших' },
                  { v: 'desc', l: 'від найновіших до найстаріших' },
                ]
              : [
                  { v: 'asc', l: 'від найменшого до найбільшого' },
                  { v: 'desc', l: 'від найбільшого до найменшого' },
                ];
          return (
            <div key={g.id} className="gp-level" style={{ marginLeft: i * 14 }}>
              <div className="gp-line">
                <span>{g.sortOnly ? 'Сортувати за' : 'Групувати за'}</span>
                <select value={g.field} onChange={(e) => patch(g.id, { field: e.target.value })}>
                  {!fields.some((x) => x.name === g.field) && <option value={g.field}>{g.field || '(виберіть поле)'}</option>}
                  {fields.map((x) => (
                    <option key={x.name} value={x.name}>
                      {x.name}
                    </option>
                  ))}
                </select>
                <select value={g.order} onChange={(e) => patch(g.id, { order: e.target.value as GroupLevel['order'] })}>
                  {orders.map((o) => (
                    <option key={o.v} value={o.v}>
                      {o.l}
                    </option>
                  ))}
                </select>
                <button className="linklike" onClick={() => setMore(more === g.id ? null : g.id)}>
                  {more === g.id ? 'Менше ◄' : 'Більше ►'}
                </button>
                <span className="gp-tools">
                  <button title="Перемістити вгору" onClick={() => move(i, -1)} disabled={i === 0}>
                    ▲
                  </button>
                  <button title="Перемістити вниз" onClick={() => move(i, 1)} disabled={i === report.groups.length - 1}>
                    ▼
                  </button>
                  <button title="Видалити" onClick={() => set(report.groups.filter((x) => x.id !== g.id))}>
                    ✕
                  </button>
                </span>
              </div>
              {more === g.id && (
                <div className="gp-line gp-more">
                  {textual && (
                    <select value={g.prefixChars ?? 0} onChange={(e) => patch(g.id, { prefixChars: Number(e.target.value) || undefined })}>
                      <option value={0}>за повним значенням</option>
                      <option value={1}>за першим символом</option>
                      <option value={2}>за двома першими символами</option>
                    </select>
                  )}
                  <select
                    value={g.sortOnly ? 'no' : g.header ? 'yes' : 'no'}
                    onChange={(e) => patch(g.id, { header: e.target.value === 'yes', sortOnly: e.target.value === 'no' && !g.footer })}
                  >
                    <option value="yes">з розділом заголовка</option>
                    <option value="no">без розділу заголовка</option>
                  </select>
                  <select
                    value={g.sortOnly ? 'no' : g.footer ? 'yes' : 'no'}
                    onChange={(e) => patch(g.id, { footer: e.target.value === 'yes', sortOnly: e.target.value === 'no' && !g.header })}
                  >
                    <option value="yes">з розділом примітки</option>
                    <option value="no">без розділу примітки</option>
                  </select>
                  <select value={g.keepTogether} onChange={(e) => patch(g.id, { keepTogether: e.target.value as GroupLevel['keepTogether'] })}>
                    <option value="no">не зберігати групу на одній сторінці</option>
                    <option value="whole">зберігати всю групу на одній сторінці</option>
                    <option value="first">зберігати заголовок і перший запис разом</option>
                  </select>
                  <span className="gp-total">
                    підсумок:
                    <select value={total.field} onChange={(e) => setTotal({ ...total, field: e.target.value })}>
                      <option value="">(поле)</option>
                      {fields.map((x) => (
                        <option key={x.name} value={x.name}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                    <select value={total.fn} onChange={(e) => setTotal({ ...total, fn: e.target.value as Exclude<TotalFn, ''> })}>
                      {Object.entries(FN_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <label>
                      <input type="checkbox" checked={total.grand} onChange={(e) => setTotal({ ...total, grand: e.target.checked })} /> загальний підсумок
                    </label>
                    <button className="btn small" disabled={!total.field} onClick={() => addTotal(g)}>
                      Додати
                    </button>
                  </span>
                </div>
              )}
            </div>
          );
        })}
        <div className="gp-add">
          <button className="btn" onClick={() => add(false)} disabled={!fields.length}>
            <span className="gp-plus">⊞</span> Додати групу
          </button>
          <button className="btn" onClick={() => add(true)} disabled={!fields.length}>
            <span className="gp-plus">↕</span> Додати сортування
          </button>
          {!fields.length && <span className="gp-hint">Спершу задайте джерело записів звіту.</span>}
        </div>
      </div>
    </div>
  );
}
