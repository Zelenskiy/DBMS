import { useRef, useState } from 'react';
import { parseCriteria, parseExpression } from '../expr/parser';

/** Елементи побудовника виразів, згруповані як в Access. */
const OPERATORS: Record<string, string[]> = {
  Арифметичні: ['+', '-', '*', '/', '\\', '^', 'Mod'],
  Порівняння: ['<', '<=', '<>', '=', '>', '>=', 'Between', 'In', 'Is', 'Like', 'Схоже'],
  Логічні: ['And', 'Or', 'Not', 'Xor'],
  Рядкові: ['&'],
};

const FUNCTIONS: Record<string, string[]> = {
  'Дата й час': ['Date()', 'Now()', 'Time()', 'Year()', 'Month()', 'Day()', 'Weekday()', 'Hour()', 'Minute()', 'Second()', 'DateSerial(, , )'],
  Математичні: ['Abs()', 'Int()', 'Fix()', 'Round(, )'],
  Текстові: ['Len()', 'Left(, )', 'Right(, )', 'Mid(, , )', 'UCase()', 'LCase()', 'Trim()', 'LTrim()', 'RTrim()', 'InStr(, )'],
  'Перетворення': ['Val()', 'CStr()', 'CInt()', 'CLng()', 'CDbl()', 'CCur()', 'CDate()', 'CBool()', 'Nz(, )'],
  'Перевірка': ['IsNull()', 'IsNumeric()'],
  'Керування': ['IIf(, , )'],
};

const CONSTANTS = ['""', 'True', 'False', 'Null', 'Yes', 'No', '#01.01.2024#'];

const TEMPLATES: Record<string, string> = {
  Between: 'Between  And ',
  In: 'In (, )',
  Is: 'Is Null',
  Like: 'Like "**"',
  Схоже: 'Схоже "**"',
};

type Element = 'functions' | 'constants' | 'operators' | 'fields';

export function ExpressionBuilder({
  title = 'Побудовник виразів',
  initial,
  mode,
  fields = [],
  onOk,
  onCancel,
}: {
  title?: string;
  initial: string;
  /** criteria — правило перевірки/умова з неявним операндом; expression — звичайний вираз. */
  mode: 'criteria' | 'expression';
  fields?: string[];
  onOk: (value: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const [element, setElement] = useState<Element>('operators');
  const [category, setCategory] = useState<string>('Порівняння');
  const [error, setError] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  const categories =
    element === 'operators' ? ['<Усі>', ...Object.keys(OPERATORS)] : element === 'functions' ? ['<Усі>', ...Object.keys(FUNCTIONS)] : ['<Усі>'];
  const values = (() => {
    if (element === 'operators') return category === '<Усі>' ? Object.values(OPERATORS).flat() : (OPERATORS[category] ?? []);
    if (element === 'functions') return category === '<Усі>' ? Object.values(FUNCTIONS).flat().sort() : (FUNCTIONS[category] ?? []);
    if (element === 'constants') return CONSTANTS;
    return fields.map((f) => `[${f}]`);
  })();

  const insert = (value: string) => {
    const snippet = TEMPLATES[value] ?? value;
    const el = ref.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const pad = before && !before.endsWith(' ') && !before.endsWith('(') ? ' ' : '';
    const next = before + pad + snippet + (after && !after.startsWith(' ') ? ' ' : '') + after;
    setText(next);
    setError('');
    // курсор усередину дужок або лапок, якщо вони є
    const inner = snippet.search(/\(\)|""|\(, |\*\*|  And/);
    const caret = before.length + pad.length + (inner >= 0 ? inner + 1 : snippet.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret, caret);
    });
  };

  const ok = () => {
    if (text.trim()) {
      try {
        if (mode === 'criteria') parseCriteria(text);
        else parseExpression(text.replace(/^=/, ''));
      } catch (e) {
        setError(`Вираз, який ви ввели, містить синтаксичну помилку: ${(e as Error).message}`);
        return;
      }
    }
    onOk(text.trim());
  };

  return (
    <div className="modal-backdrop">
      <div className="dialog expr-builder" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
        <div className="dialog-title">
          <span>{title}</span>
          <button className="dialog-x" onClick={onCancel} aria-label="Закрити">
            ×
          </button>
        </div>
        <div className="eb-body">
          <div className="eb-top">
            <div className="eb-hint">
              Введіть вираз{mode === 'criteria' ? ' для перевірки даних у цьому полі' : ''}:
              <small>(Приклади: {mode === 'criteria' ? '> 0, Between -5 And 5, Like "A*", Is Not Null' : '[Ціна] * [Кількість], Date()'})</small>
            </div>
            <div className="eb-buttons">
              <button className="btn primary" onClick={ok}>
                OK
              </button>
              <button className="btn" onClick={onCancel}>
                Скасувати
              </button>
            </div>
          </div>
          <textarea ref={ref} className="eb-text" value={text} onChange={(e) => (setText(e.target.value), setError(''))} autoFocus aria-label="Вираз" />
          {error && <div className="fp-error">{error}</div>}
          <div className="eb-lists">
            <div className="eb-list">
              <div className="eb-list-title">Елементи виразів</div>
              {(
                [
                  ['functions', 'Функції'],
                  ['constants', 'Константи'],
                  ['operators', 'Оператори'],
                  ...(fields.length ? [['fields', 'Поля таблиці']] : []),
                ] as [Element, string][]
              ).map(([id, label]) => (
                <div
                  key={id}
                  className={`eb-item${element === id ? ' on' : ''}`}
                  onClick={() => {
                    setElement(id);
                    setCategory('<Усі>');
                  }}
                >
                  {label}
                </div>
              ))}
            </div>
            <div className="eb-list">
              <div className="eb-list-title">Категорії виразів</div>
              {categories.map((c) => (
                <div key={c} className={`eb-item${category === c ? ' on' : ''}`} onClick={() => setCategory(c)}>
                  {c}
                </div>
              ))}
            </div>
            <div className="eb-list">
              <div className="eb-list-title">Значення виразів</div>
              {values.map((v) => (
                <div key={v} className="eb-item" onDoubleClick={() => insert(v)} onClick={(e) => e.detail === 0 && insert(v)} title="Двічі клацніть, щоб вставити">
                  {v}
                  <button className="eb-add" onClick={() => insert(v)} aria-label={`Вставити ${v}`}>
                    +
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
