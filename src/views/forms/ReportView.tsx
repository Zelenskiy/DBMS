import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { saveReportTab, switchView } from '../../actions';
import { boundField, controlValue, displayValue } from '../../data/formExpr';
import { pageSize, type RecordSet } from '../../data/forms';
import { layoutReport, makeScope, type Band, type ReportLayout } from '../../data/reportLayout';
import type { ReportDef } from '../../data/types';
import { setCommands, updateTab, type DocTab } from '../../store';
import { StaticControl } from './render';
import { useRecordSet } from './useRecordSet';

function BandView({ band, r, rs, page, pages, width }: { band: Band; r: ReportDef; rs: RecordSet; page: number; pages: number; width: number }) {
  const scope = makeScope(band, rs, r, page, pages);
  const alt = band.key === 'detail' && band.section.altBackColor && band.index % 2 === 1;
  return (
    <div
      className="rpt-band"
      style={{ top: band.top, height: band.section.height, width, background: alt ? band.section.altBackColor : band.section.backColor }}
    >
      {band.section.controls.map((c) => {
        if (c.visible === false) return null;
        if (c.type === 'label' || c.type === 'line' || c.type === 'rectangle' || c.type === 'button') return <StaticControl key={c.id} c={c} />;
        const v = controlValue(c, scope);
        if (c.type === 'checkBox') return <StaticControl key={c.id} c={c} checked={v === true || v === -1} />;
        const f = boundField(c, rs.fields);
        return <StaticControl key={c.id} c={c} value={v} field={f} text={displayValue(v, c, f)} />;
      })}
    </div>
  );
}

function PageView({ layout, index, r, rs, scale = 1 }: { layout: ReportLayout; index: number; r: ReportDef; rs: RecordSet; scale?: number }) {
  const p = layout.pages[index];
  return (
    <div className="rpt-page-wrap" style={{ width: layout.width * scale, height: layout.height * scale }}>
      <div className="rpt-page" style={{ width: layout.width, height: layout.height, transform: scale !== 1 ? `scale(${scale})` : undefined }}>
        <div className="rpt-page-body" style={{ left: layout.margin, width: r.width }}>
          {p.bands.map((b, i) => (
            <BandView key={i} band={b} r={r} rs={rs} page={p.number} pages={layout.pages.length} width={r.width} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Режим звіту (безперервний) і попередній перегляд (сторінки, масштаб, друк). */
export function ReportRunView({ tab, active }: { tab: DocTab; active: boolean }) {
  const r = tab.reportDraft!;
  const preview = tab.view === 'preview';
  const state = useRecordSet(r.recordSource, tab.runSeq);
  const [page, setPage] = useState(0);
  const areaRef = useRef<HTMLDivElement>(null);
  const [areaSize, setAreaSize] = useState({ w: 800, h: 600 });

  const layout = useMemo(() => {
    if (state.status !== 'ready') return null;
    try {
      return layoutReport(r, state.rs, preview);
    } catch (e) {
      return e as Error;
    }
  }, [state, r, preview]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAreaSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [preview]);

  const pages = layout && !(layout instanceof Error) ? layout.pages.length : 0;
  useEffect(() => {
    if (page >= pages && pages > 0) setPage(pages - 1);
  }, [page, pages]);

  const size = pageSize(r);
  const per = tab.pagesPerView ?? 1;
  const fit = Math.min((areaSize.h - 32) / size.h, (areaSize.w - 32 - (per > 1 ? 24 : 0)) / (size.w * Math.min(per, 2)), 4);
  const zoom = tab.zoom ?? 0; // 0 — «По розміру сторінки»
  const scale = zoom > 0 ? zoom : Math.max(0.1, per === 4 ? fit / 2 : fit);

  useEffect(() => {
    if (!active) return;
    setCommands({
      save: { run: () => saveReportTab(tab.key) },
      refresh: { run: () => updateTab(tab.key, { runSeq: (tab.runSeq ?? 0) + 1 }) },
      print: { run: () => window.print(), enabled: preview },
      closeTab: { run: () => switchView(tab.returnView && tab.returnView !== 'preview' ? tab.returnView : 'design', tab.key) },
    });
  });
  useEffect(() => () => setCommands({}), []);

  if (state.status === 'cancelled') {
    return (
      <div className="qr-empty">
        Відкриття звіту скасовано.{' '}
        <button className="btn" onClick={() => updateTab(tab.key, { runSeq: (tab.runSeq ?? 0) + 1 })}>
          Повторити
        </button>
      </div>
    );
  }
  if (state.status === 'error') return <div className="qr-empty fv-error">{state.message}</div>;
  if (state.status === 'pending' || !layout) return <div className="qr-empty">Формування звіту…</div>;
  if (layout instanceof Error) return <div className="qr-empty fv-error">{layout.message}</div>;
  const rs = state.rs;

  if (!preview) {
    return (
      <div className="rpt-view">
        <div className="rpt-continuous" style={{ height: layout.height, minWidth: r.width }}>
          <div className="rpt-page-body" style={{ left: 0, width: r.width }}>
            {layout.pages[0].bands.map((b, i) => (
              <BandView key={i} band={b} r={r} rs={rs} page={1} pages={1} width={r.width} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const shown = Array.from({ length: per }, (_, i) => page + i).filter((i) => i < pages);
  const printCss = `@page { size: ${r.paperSize === 'Letter' ? 'letter' : r.paperSize} ${r.orientation}; margin: 0; }`;
  return (
    <div className="rpt-preview">
      <div
        className={`rpt-preview-area${per > 1 ? ' multi' : ''}`}
        ref={areaRef}
        onClick={() => updateTab(tab.key, { zoom: zoom > 0 ? 0 : 1 })}
        style={{ cursor: zoom > 0 ? 'zoom-out' : 'zoom-in' }}
        title="Клацніть, щоб змінити масштаб"
      >
        <div className="rpt-preview-pages" style={{ maxWidth: per === 4 ? (size.w * scale + 24) * 2 : undefined }}>
          {shown.map((i) => (
            <PageView key={i} layout={layout} index={i} r={r} rs={rs} scale={scale} />
          ))}
        </div>
      </div>
      <div className="ds-nav">
        <span>Сторінка:</span>
        <button title="Перша сторінка" disabled={page === 0} onClick={() => setPage(0)}>
          |◀
        </button>
        <button title="Попередня сторінка" disabled={page === 0} onClick={() => setPage(Math.max(0, page - per))}>
          ◀
        </button>
        <input
          className="ds-nav-pos"
          key={page}
          defaultValue={page + 1}
          aria-label="Поточна сторінка"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const n = parseInt(e.currentTarget.value, 10);
              if (n >= 1 && n <= pages) setPage(n - 1);
            }
          }}
        />
        <span>з {pages}</span>
        <button title="Наступна сторінка" disabled={page + per >= pages} onClick={() => setPage(Math.min(pages - 1, page + per))}>
          ▶
        </button>
        <button title="Остання сторінка" disabled={page + per >= pages} onClick={() => setPage(Math.max(0, pages - per))}>
          ▶|
        </button>
        <span className="ds-sep" />
        <span className="rpt-zoom-label">{Math.round(scale * 100)}%</span>
      </div>
      {active &&
        createPortal(
          <div className="print-root">
            <style>{printCss}</style>
            {layout.pages.map((_, i) => (
              <div className="print-page" key={i}>
                <PageView layout={layout} index={i} r={r} rs={rs} />
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
