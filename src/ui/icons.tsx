import type { ReactElement } from 'react';

const RED = '#a4373a';
const BLUE = '#2b579a';
const GRAY = '#605e5c';
const GREEN = '#217346';
const GOLD = '#c19c00';

const grid = (x: number, y: number, w: number, h: number, head = RED) => (
  <g>
    <rect x={x} y={y} width={w} height={h} fill="#fff" stroke={GRAY} />
    <rect x={x} y={y} width={w} height={h / 4} fill={head} />
    <path d={`M${x} ${y + h / 2}h${w}M${x} ${y + (3 * h) / 4}h${w}M${x + w / 3} ${y + h / 4}v${(3 * h) / 4}M${x + (2 * w) / 3} ${y + h / 4}v${(3 * h) / 4}`} stroke={GRAY} strokeWidth=".6" />
  </g>
);

const ICONS: Record<string, ReactElement> = {
  table: grid(2.5, 3.5, 19, 17),
  tableDesign: (
    <g>
      {grid(2.5, 3.5, 15, 15)}
      <path d="M13 21l1-4 7-7 3 3-7 7z" fill={GOLD} stroke={GRAY} strokeWidth=".7" />
    </g>
  ),
  query: (
    <g>
      {grid(2.5, 3.5, 15, 15, '#7a5a9a')}
      <circle cx="17" cy="16" r="4" fill="#fff" stroke={GRAY} strokeWidth="1.5" />
      <path d="M20 19l3 3" stroke={GRAY} strokeWidth="2" />
    </g>
  ),
  form: (
    <g>
      <rect x="3.5" y="2.5" width="17" height="19" fill="#fff" stroke={GRAY} />
      <rect x="3.5" y="2.5" width="17" height="4" fill={RED} />
      <path d="M6 10h4M6 14h4M6 18h4" stroke={GRAY} />
      <rect x="11" y="8.5" width="7" height="3" fill="#fff" stroke={BLUE} strokeWidth=".8" />
      <rect x="11" y="12.5" width="7" height="3" fill="#fff" stroke={BLUE} strokeWidth=".8" />
      <rect x="11" y="16.5" width="7" height="3" fill="#fff" stroke={BLUE} strokeWidth=".8" />
    </g>
  ),
  report: (
    <g>
      <path d="M4.5 2.5h11l4 4v15h-15z" fill="#fff" stroke={GRAY} />
      <path d="M7 8h7M7 11h9M7 14h9M7 17h6" stroke={GREEN} strokeWidth="1.2" />
    </g>
  ),
  relationships: (
    <g>
      <rect x="2.5" y="3.5" width="8" height="10" fill="#fff" stroke={GRAY} />
      <rect x="2.5" y="3.5" width="8" height="2.5" fill={RED} />
      <rect x="13.5" y="10.5" width="8" height="10" fill="#fff" stroke={GRAY} />
      <rect x="13.5" y="10.5" width="8" height="2.5" fill={RED} />
      <path d="M10.5 9h3v7h0" stroke="#000" fill="none" />
    </g>
  ),
  save: (
    <g>
      <path d="M3.5 3.5h14l3 3v14h-17z" fill={BLUE} />
      <rect x="7" y="4" width="9" height="6" fill="#fff" />
      <rect x="6" y="13" width="12" height="7" fill="#e8eef7" />
    </g>
  ),
  undo: <path d="M8 6L4 10l4 4M4 10h10a5 5 0 010 10h-3" stroke={BLUE} strokeWidth="2" fill="none" />,
  redo: <path d="M16 6l4 4-4 4M20 10H10a5 5 0 000 10h3" stroke={BLUE} strokeWidth="2" fill="none" />,
  key: (
    <g>
      <circle cx="8" cy="9" r="4.5" fill={GOLD} stroke="#8a6d00" />
      <circle cx="7" cy="8" r="1.3" fill="#fff" />
      <path d="M11 12l8 8M16 17l2-2M18 19l2-2" stroke="#8a6d00" strokeWidth="2" />
    </g>
  ),
  insertRows: (
    <g>
      <path d="M8.5 4.5h12v4h-12zM8.5 15.5h12v4h-12z" fill="#fff" stroke={GRAY} />
      <path d="M8.5 10.5h12v3h-12z" fill="#cfe3f7" stroke={BLUE} />
      <path d="M2 12h5M4.5 9.5v5" stroke={GREEN} strokeWidth="2" />
    </g>
  ),
  deleteRows: (
    <g>
      <path d="M8.5 4.5h12v4h-12zM8.5 15.5h12v4h-12z" fill="#fff" stroke={GRAY} />
      <path d="M8.5 10.5h12v3h-12z" fill="#fadbd8" stroke={RED} />
      <path d="M2 9.5l5 5M7 9.5l-5 5" stroke={RED} strokeWidth="1.8" />
    </g>
  ),
  sortAsc: (
    <g>
      <text x="2" y="10" fontSize="9" fontWeight="bold" fill={BLUE}>А</text>
      <text x="2" y="21" fontSize="9" fontWeight="bold" fill={BLUE}>Я</text>
      <path d="M17 3v17M13 16l4 4 4-4" stroke={GRAY} strokeWidth="1.6" fill="none" />
    </g>
  ),
  sortDesc: (
    <g>
      <text x="2" y="10" fontSize="9" fontWeight="bold" fill={BLUE}>Я</text>
      <text x="2" y="21" fontSize="9" fontWeight="bold" fill={BLUE}>А</text>
      <path d="M17 3v17M13 16l4 4 4-4" stroke={GRAY} strokeWidth="1.6" fill="none" />
    </g>
  ),
  clearSort: (
    <g>
      <text x="2" y="10" fontSize="9" fontWeight="bold" fill={BLUE}>А</text>
      <text x="2" y="21" fontSize="9" fontWeight="bold" fill={BLUE}>Я</text>
      <path d="M13 8l8 8M21 8l-8 8" stroke={RED} strokeWidth="1.8" />
    </g>
  ),
  filter: <path d="M3 4h18l-7 8v7l-4 2v-9z" fill="#fff" stroke={GRAY} strokeWidth="1.3" />,
  toggleFilter: (
    <g>
      <path d="M3 4h18l-7 8v7l-4 2v-9z" fill="#ffe08a" stroke={GRAY} strokeWidth="1.3" />
    </g>
  ),
  filterSelection: (
    <g>
      <path d="M3 4h12l-5 6v6l-2 1v-7z" fill="#fff" stroke={GRAY} strokeWidth="1.2" />
      <rect x="12.5" y="12.5" width="9" height="8" fill="#cfe3f7" stroke={BLUE} />
    </g>
  ),
  clearFilter: (
    <g>
      <path d="M3 4h14l-5 6v7l-4 2v-9z" fill="#fff" stroke={GRAY} strokeWidth="1.2" />
      <path d="M14 14l7 7M21 14l-7 7" stroke={RED} strokeWidth="1.8" />
    </g>
  ),
  newRecord: (
    <g>
      {grid(2.5, 3.5, 15, 15)}
      <path d="M19 13v9M14.5 17.5h9" stroke={GREEN} strokeWidth="2.4" />
    </g>
  ),
  deleteRecord: (
    <g>
      {grid(2.5, 3.5, 15, 15)}
      <path d="M15 14l7 7M22 14l-7 7" stroke={RED} strokeWidth="2.2" />
    </g>
  ),
  saveRecord: (
    <g>
      {grid(2.5, 3.5, 15, 15)}
      <path d="M13.5 13.5h7l2 2v7h-9z" fill={BLUE} />
      <rect x="15" y="14" width="4" height="3" fill="#fff" />
    </g>
  ),
  find: (
    <g>
      <circle cx="10" cy="10" r="6" fill="#fff" stroke={GRAY} strokeWidth="2" />
      <path d="M14.5 14.5l6 6" stroke={GRAY} strokeWidth="3" />
    </g>
  ),
  refresh: <path d="M19 8a8 8 0 10 1 6M20 3v5h-5" stroke={GREEN} strokeWidth="2" fill="none" />,
  datasheetView: grid(2.5, 3.5, 19, 17),
  designView: (
    <g>
      <path d="M3 21l1.5-5L16 4.5 19.5 8 8 19.5z" fill={GOLD} stroke={GRAY} />
      <path d="M3 21l1.5-5 3.5 3.5z" fill="#333" />
      <path d="M2 3h9v6H2z" fill="#fff" stroke={BLUE} strokeWidth=".8" />
    </g>
  ),
  cut: (
    <g>
      <circle cx="7" cy="18" r="3" fill="none" stroke={GRAY} strokeWidth="1.5" />
      <circle cx="17" cy="18" r="3" fill="none" stroke={GRAY} strokeWidth="1.5" />
      <path d="M9 16l8-13M15 16L7 3" stroke={GRAY} strokeWidth="1.5" />
    </g>
  ),
  copy: (
    <g>
      <rect x="3.5" y="3.5" width="11" height="13" fill="#fff" stroke={GRAY} />
      <rect x="9.5" y="7.5" width="11" height="13" fill="#fff" stroke={GRAY} />
    </g>
  ),
  paste: (
    <g>
      <rect x="3.5" y="4.5" width="14" height="17" rx="1" fill="#c8a46e" stroke="#8a6d3b" />
      <rect x="7" y="2.5" width="7" height="4" rx="1" fill="#fff" stroke={GRAY} />
      <rect x="10.5" y="10.5" width="10" height="11" fill="#fff" stroke={GRAY} />
    </g>
  ),
  exportFile: (
    <g>
      <path d="M4.5 2.5h10l4 4v15h-14z" fill="#fff" stroke={GRAY} />
      <path d="M12 16h10M18 12l4 4-4 4" stroke={GREEN} strokeWidth="2" fill="none" />
    </g>
  ),
  importFile: (
    <g>
      <path d="M8.5 2.5h10l4 4v15h-14z" fill="#fff" stroke={GRAY} />
      <path d="M2 14h10M8 10l4 4-4 4" stroke={BLUE} strokeWidth="2" fill="none" />
    </g>
  ),
  newDb: (
    <g>
      <path d="M5.5 2.5h9l4 4v15h-13z" fill="#fff" stroke={GRAY} />
      <rect x="8" y="9" width="8" height="8" rx="1" fill={RED} />
      <text x="12" y="15.5" fontSize="6.5" textAnchor="middle" fill="#fff" fontWeight="bold">A</text>
    </g>
  ),
  open: <path d="M2.5 6.5h7l2 2h10v12h-19z" fill="#f2c94c" stroke="#b78f1a" />,
  info: (
    <g>
      <circle cx="12" cy="12" r="9" fill={BLUE} />
      <path d="M12 10v7" stroke="#fff" strokeWidth="2.2" />
      <circle cx="12" cy="7" r="1.3" fill="#fff" />
    </g>
  ),
  rename: (
    <g>
      <rect x="2.5" y="7.5" width="19" height="9" fill="#fff" stroke={GRAY} />
      <path d="M6 10v4M14 5v14M12 5h4M12 19h4" stroke="#000" strokeWidth="1.2" />
    </g>
  ),
  delete: <path d="M5 5l14 14M19 5L5 19" stroke={RED} strokeWidth="2.6" />,
  properties: (
    <g>
      <rect x="3.5" y="3.5" width="17" height="17" fill="#fff" stroke={GRAY} />
      <path d="M6 8h4M6 12h4M6 16h4" stroke={GRAY} />
      <path d="M12 8h6M12 12h6M12 16h6" stroke={BLUE} />
    </g>
  ),
  run: (
    <g>
      <path d="M10 2h4l-1 14h-2z" fill="#c50f1f" />
      <circle cx="12" cy="20" r="2" fill="#c50f1f" />
    </g>
  ),
  sql: (
    <g>
      <rect x="2.5" y="4.5" width="19" height="15" fill="#fff" stroke={GRAY} />
      <text x="12" y="15.5" fontSize="7.5" textAnchor="middle" fontWeight="bold" fill={BLUE}>SQL</text>
    </g>
  ),
  insertCols: (
    <g>
      <path d="M4.5 3.5h4v17h-4zM15.5 3.5h4v17h-4z" fill="#fff" stroke={GRAY} />
      <path d="M10.5 3.5h3v17h-3z" fill="#cfe3f7" stroke={BLUE} />
    </g>
  ),
  deleteCols: (
    <g>
      <path d="M4.5 3.5h4v17h-4zM15.5 3.5h4v17h-4z" fill="#fff" stroke={GRAY} />
      <path d="M10.5 3.5h3v17h-3z" fill="#fadbd8" stroke={RED} />
    </g>
  ),
  formDesign: (
    <g>
      <rect x="3.5" y="2.5" width="15" height="17" fill="#fff" stroke={GRAY} />
      <rect x="3.5" y="2.5" width="15" height="3.5" fill={RED} />
      <path d="M6 9h3M6 12.5h3M6 16h3" stroke={GRAY} />
      <rect x="10" y="7.8" width="6" height="2.5" fill="#fff" stroke={BLUE} strokeWidth=".8" />
      <path d="M13 22l1-4 7-7 3 3-7 7z" fill={GOLD} stroke={GRAY} strokeWidth=".7" />
    </g>
  ),
  blankForm: (
    <g>
      <rect x="3.5" y="2.5" width="17" height="19" fill="#fff" stroke={GRAY} />
      <rect x="3.5" y="2.5" width="17" height="4" fill={RED} />
    </g>
  ),
  moreForms: (
    <g>
      <rect x="5.5" y="1.5" width="15" height="15" fill="#fff" stroke={GRAY} />
      <rect x="2.5" y="5.5" width="15" height="15" fill="#fff" stroke={GRAY} />
      <rect x="2.5" y="5.5" width="15" height="3.5" fill={RED} />
      <path d="M5 12h10M5 15h10M5 18h10" stroke={GRAY} strokeWidth=".8" />
    </g>
  ),
  reportDesign: (
    <g>
      <path d="M3.5 2.5h10l4 4v12h-14z" fill="#fff" stroke={GRAY} />
      <path d="M6 7h6M6 10h8M6 13h8" stroke={GREEN} strokeWidth="1.2" />
      <path d="M13 22l1-4 7-7 3 3-7 7z" fill={GOLD} stroke={GRAY} strokeWidth=".7" />
    </g>
  ),
  blankReport: <path d="M4.5 2.5h11l4 4v15h-15z" fill="#fff" stroke={GRAY} />,
  preview: (
    <g>
      <path d="M3.5 2.5h10l4 4v14h-14z" fill="#fff" stroke={GRAY} />
      <path d="M6 7h6M6 10h7" stroke={GREEN} />
      <circle cx="14" cy="15" r="4" fill="#e8f1fb" stroke={BLUE} strokeWidth="1.5" />
      <path d="M17 18l4 4" stroke={BLUE} strokeWidth="2" />
    </g>
  ),
  print: (
    <g>
      <rect x="6.5" y="2.5" width="11" height="6" fill="#fff" stroke={GRAY} />
      <rect x="2.5" y="8.5" width="19" height="9" rx="1" fill="#c8c6c4" stroke={GRAY} />
      <rect x="6.5" y="14.5" width="11" height="7" fill="#fff" stroke={GRAY} />
      <path d="M8 17h8M8 19.5h6" stroke={GRAY} strokeWidth=".8" />
    </g>
  ),
  pointer: <path d="M7 3l11 10-5 .5 3 6.5-2 1-3-6.5-4 3.5z" fill="#fff" stroke="#000" strokeWidth="1.1" strokeLinejoin="round" />,
  ctlTextBox: (
    <g>
      <rect x="2.5" y="6.5" width="19" height="11" fill="#fff" stroke={GRAY} />
      <text x="5" y="15.5" fontSize="8" fill="#000" fontFamily="Segoe UI, Arial">ab</text>
      <path d="M17 9v6" stroke="#000" />
    </g>
  ),
  ctlLabel: <text x="12" y="17" fontSize="13" textAnchor="middle" fill="#000" fontFamily="Segoe UI, Arial">Aa</text>,
  ctlButton: (
    <g>
      <rect x="2.5" y="6.5" width="19" height="11" rx="2" fill="#f3f2f1" stroke={GRAY} />
      <path d="M6 12h12" stroke={GRAY} strokeWidth="2" strokeDasharray="2 1" />
    </g>
  ),
  ctlCombo: (
    <g>
      <rect x="2.5" y="6.5" width="19" height="11" fill="#fff" stroke={GRAY} />
      <rect x="15.5" y="6.5" width="6" height="11" fill="#e1dfdd" stroke={GRAY} />
      <path d="M16.5 11l2 2 2-2" stroke="#000" fill="none" />
      <path d="M5 12h8" stroke={GRAY} />
    </g>
  ),
  ctlCheck: (
    <g>
      <rect x="4.5" y="4.5" width="15" height="15" fill="#fff" stroke={GRAY} />
      <path d="M7.5 12l3 3 6-7" stroke={GREEN} strokeWidth="2.2" fill="none" />
    </g>
  ),
  ctlLine: <path d="M4 20L20 4" stroke="#000" strokeWidth="1.5" />,
  ctlRect: <rect x="3.5" y="5.5" width="17" height="13" fill="#fff" stroke="#000" />,
  title: (
    <g>
      <rect x="2.5" y="4.5" width="19" height="15" fill="#fff" stroke={GRAY} />
      <path d="M5 9h14" stroke={BLUE} strokeWidth="3" />
      <path d="M5 14h10M5 17h8" stroke={GRAY} />
    </g>
  ),
  dateTime: (
    <g>
      <rect x="2.5" y="4.5" width="14" height="14" fill="#fff" stroke={GRAY} />
      <rect x="2.5" y="4.5" width="14" height="4" fill={RED} />
      <circle cx="16" cy="16" r="5.5" fill="#fff" stroke={BLUE} strokeWidth="1.3" />
      <path d="M16 13v3h2.5" stroke={BLUE} strokeWidth="1.3" fill="none" />
    </g>
  ),
  pageNumbers: (
    <g>
      <path d="M4.5 2.5h11l4 4v15h-15z" fill="#fff" stroke={GRAY} />
      <text x="12" y="18" fontSize="9" textAnchor="middle" fontWeight="bold" fill={BLUE}>#</text>
    </g>
  ),
  fieldList: (
    <g>
      <rect x="4.5" y="2.5" width="15" height="19" fill="#fff" stroke={GRAY} />
      <rect x="4.5" y="2.5" width="15" height="4" fill={RED} />
      <path d="M7 10h10M7 13.5h10M7 17h10" stroke={GRAY} />
    </g>
  ),
  groupSort: (
    <g>
      <rect x="2.5" y="3.5" width="12" height="4" fill="#cfe3f7" stroke={BLUE} />
      <rect x="6.5" y="10.5" width="12" height="4" fill="#fff" stroke={GRAY} />
      <rect x="6.5" y="16.5" width="12" height="4" fill="#fff" stroke={GRAY} />
      <path d="M21 4v15M19 17l2 2.5 2-2.5" stroke={BLUE} fill="none" />
    </g>
  ),
  headerFooter: (
    <g>
      <rect x="3.5" y="2.5" width="17" height="19" fill="#fff" stroke={GRAY} />
      <rect x="3.5" y="2.5" width="17" height="4" fill="#cfe3f7" />
      <rect x="3.5" y="17.5" width="17" height="4" fill="#cfe3f7" />
    </g>
  ),
  alignLeft: <path d="M4 3v18M6 7h12M6 12h8M6 17h11" stroke="#000" strokeWidth="2" />,
  alignRight: <path d="M20 3v18M6 7h12M10 12h8M7 17h11" stroke="#000" strokeWidth="2" />,
  alignTop: <path d="M3 4h18M7 6v12M12 6v8M17 6v11" stroke="#000" strokeWidth="2" />,
  alignBottom: <path d="M3 20h18M7 6v12M12 10v8M17 7v11" stroke="#000" strokeWidth="2" />,
  sizeTallest: (
    <g>
      <rect x="4.5" y="3.5" width="6" height="17" fill="#cfe3f7" stroke={BLUE} />
      <rect x="13.5" y="7.5" width="6" height="9" fill="#fff" stroke={GRAY} />
      <path d="M16.5 4v3M16.5 17v3" stroke={BLUE} />
    </g>
  ),
  sizeWidest: (
    <g>
      <rect x="3.5" y="4.5" width="17" height="6" fill="#cfe3f7" stroke={BLUE} />
      <rect x="7.5" y="13.5" width="9" height="6" fill="#fff" stroke={GRAY} />
      <path d="M4 16.5h3M17 16.5h3" stroke={BLUE} />
    </g>
  ),
  bringFront: (
    <g>
      <rect x="2.5" y="2.5" width="11" height="11" fill="#fff" stroke={GRAY} />
      <rect x="8.5" y="8.5" width="13" height="13" fill="#cfe3f7" stroke={BLUE} />
    </g>
  ),
  sendBack: (
    <g>
      <rect x="8.5" y="8.5" width="13" height="13" fill="#fff" stroke={GRAY} />
      <rect x="2.5" y="2.5" width="11" height="11" fill="#cfe3f7" stroke={BLUE} />
    </g>
  ),
  bold: <text x="12" y="18" fontSize="15" fontWeight="bold" textAnchor="middle" fill="#000" fontFamily="Georgia, serif">Ж</text>,
  italic: <text x="12" y="18" fontSize="15" fontStyle="italic" textAnchor="middle" fill="#000" fontFamily="Georgia, serif">К</text>,
  underline: (
    <g>
      <text x="12" y="16" fontSize="14" textAnchor="middle" fill="#000" fontFamily="Georgia, serif">Ч</text>
      <path d="M6 20h12" stroke="#000" strokeWidth="1.5" />
    </g>
  ),
  textLeft: <path d="M3 5h18M3 9h12M3 13h18M3 17h12" stroke="#000" strokeWidth="1.6" />,
  textCenter: <path d="M3 5h18M6 9h12M3 13h18M6 17h12" stroke="#000" strokeWidth="1.6" />,
  textRight: <path d="M3 5h18M9 9h12M3 13h18M9 17h12" stroke="#000" strokeWidth="1.6" />,
  zoom: (
    <g>
      <circle cx="10" cy="10" r="6.5" fill="#e8f1fb" stroke={BLUE} strokeWidth="1.5" />
      <path d="M15 15l6 6" stroke={BLUE} strokeWidth="2.4" />
      <path d="M7 10h6M10 7v6" stroke={BLUE} strokeWidth="1.3" />
    </g>
  ),
  onePage: <path d="M6.5 2.5h8l4 4v15h-12z" fill="#fff" stroke={GRAY} />,
  twoPages: (
    <g>
      <path d="M1.5 4.5h8v15h-8zM13.5 4.5h8v15h-8z" fill="#fff" stroke={GRAY} />
    </g>
  ),
  morePages: (
    <g>
      <path d="M2.5 2.5h8v8h-8zM13.5 2.5h8v8h-8zM2.5 13.5h8v8h-8zM13.5 13.5h8v8h-8z" fill="#fff" stroke={GRAY} />
    </g>
  ),
  portrait: (
    <g>
      <path d="M6.5 2.5h11v19h-11z" fill="#fff" stroke={GRAY} />
      <path d="M9 7h6M9 10h6M9 13h6" stroke={GRAY} strokeWidth=".8" />
    </g>
  ),
  landscape: (
    <g>
      <path d="M2.5 6.5h19v11h-19z" fill="#fff" stroke={GRAY} />
      <path d="M5 10h14M5 13h14" stroke={GRAY} strokeWidth=".8" />
    </g>
  ),
  closePreview: (
    <g>
      <path d="M4.5 2.5h11l4 4v15h-15z" fill="#fff" stroke={GRAY} />
      <circle cx="12" cy="14" r="6" fill={RED} />
      <path d="M9.5 11.5l5 5M14.5 11.5l-5 5" stroke="#fff" strokeWidth="1.6" />
    </g>
  ),
  pageSetup: (
    <g>
      <path d="M4.5 2.5h11l4 4v15h-15z" fill="#fff" stroke={GRAY} />
      <path d="M4.5 6.5h15M8.5 2.5v19" stroke={BLUE} strokeDasharray="2 1" />
    </g>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" stroke={GRAY} strokeWidth="1.6" />,
};

export function Icon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      {ICONS[name] ?? <rect x="4" y="4" width="16" height="16" fill="#ddd" />}
    </svg>
  );
}

export function AccessLogo({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="3" fill="#fff" opacity=".0" />
      <ellipse cx="14" cy="6" rx="8" ry="3.5" fill="#c74c4f" />
      <path d="M6 6v12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V6c0 2-3.6 3.5-8 3.5S6 8 6 6z" fill="#a4373a" />
      <rect x="1" y="6" width="12" height="12" rx="1.5" fill="#7b1f22" />
      <text x="7" y="15.3" fontSize="9" fontWeight="bold" textAnchor="middle" fill="#fff" fontFamily="Segoe UI, Arial">A</text>
    </svg>
  );
}
