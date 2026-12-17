import { useEffect, useRef, useState } from 'react';
import { Splash } from './ui/Splash';
import { importDatabaseFile, newTable, newTableDesign, requestCloseTab, saveActive } from './actions';
import { getState, useAppState } from './store';
import { NavPane } from './ui/NavPane';
import { Ribbon } from './ui/Ribbon';
import { Backstage, Dialogs, DocTabs, StatusBar, TitleBar } from './ui/Shell';
import { Icon } from './ui/icons';
import { DatasheetView } from './views/Datasheet';
import { QueryDesignView } from './views/QueryDesign';
import { QueryResultView, QuerySqlView } from './views/QueryResult';
import { RelationshipsView } from './views/Relationships';
import { applyAdvancedFilter } from './actions';
import { TableDesignView } from './views/TableDesign';
import { DesignerView } from './views/forms/Designer';
import { FormQueryGrid, FormRunView } from './views/forms/FormView';
import { ReportRunView } from './views/forms/ReportView';

export default function App() {
  const backstage = useAppState((s) => s.backstage);
  const fileRef = useRef<HTMLInputElement>(null);
  const [splash, setSplash] = useState(true);
  const openImport = () => fileRef.current?.click();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        saveActive();
      } else if (ctrl && (e.key === 'w' || e.key === 'F4')) {
        const k = getState().activeKey;
        if (k) {
          e.preventDefault();
          requestCloseTab(k);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <TitleBar />
      <Ribbon onImport={openImport} />
      <div className="workspace">
        <NavPane />
        <DocArea />
      </div>
      <StatusBar />
      {backstage && <Backstage onImport={openImport} />}
      <Dialogs />
      {splash && <Splash onDone={() => setSplash(false)} />}
      <input
        ref={fileRef}
        type="file"
        accept=".waccdb,.json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) importDatabaseFile(f);
        }}
      />
    </div>
  );
}

function DocArea() {
  const tabs = useAppState((s) => s.tabs);
  const activeKey = useAppState((s) => s.activeKey);
  const db = useAppState((s) => s.db);

  if (tabs.length === 0) {
    return (
      <div className="doc-area empty">
        <div className="empty-hint">
          <p>Відкрийте таблицю в області навігації або створіть нову.</p>
          <div className="empty-actions">
            <button className="btn" onClick={newTable}>
              <Icon name="table" /> Нова таблиця
            </button>
            <button className="btn" onClick={newTableDesign}>
              <Icon name="tableDesign" /> Конструктор таблиць
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="doc-area">
      <DocTabs />
      <div className="doc-content">
        {tabs.map((t) => {
          const active = t.key === activeKey;
          const table = t.objectId ? db.tables.find((x) => x.id === t.objectId) : undefined;
          let view = null;
          if (t.kind === 'table' && t.view === 'design' && t.draft) view = <TableDesignView tab={t} active={active} />;
          else if (t.kind === 'table' && t.view === 'datasheet' && table) view = <DatasheetView tab={t} table={table} active={active} />;
          else if (t.kind === 'relationships') view = <RelationshipsView tab={t} active={active} />;
          else if (t.kind === 'query' && t.queryDraft) {
            if (t.view === 'design') view = <QueryDesignView tab={t} active={active} />;
            else if (t.view === 'sql') view = <QuerySqlView tab={t} active={active} />;
            else view = <QueryResultView tab={t} active={active} />;
          } else if (t.kind === 'form' && t.formDraft) {
            if (t.view === 'design') view = <DesignerView tab={t} active={active} kind="form" />;
            else if (t.view === 'datasheet') {
              const src = db.tables.find((x) => x.name.toLocaleLowerCase('uk') === t.formDraft!.recordSource.trim().toLocaleLowerCase('uk'));
              view = src ? <DatasheetView tab={t} table={src} active={active} /> : <FormQueryGrid form={t.formDraft} />;
            } else view = <FormRunView tab={t} active={active} />;
          } else if (t.kind === 'report' && t.reportDraft) {
            if (t.view === 'design') view = <DesignerView tab={t} active={active} kind="report" />;
            else view = <ReportRunView tab={t} active={active} />;
          } else if (t.kind === 'filter' && t.queryDraft) {
            view = <QueryDesignView tab={t} active={active} mode="filter" onApplyFilter={() => applyAdvancedFilter(t.key)} />;
          }
          return (
            <div key={t.key + t.view} className="doc-pane" hidden={!active}>
              {view}
            </div>
          );
        })}
      </div>
    </div>
  );
}
