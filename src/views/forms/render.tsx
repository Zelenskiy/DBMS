import type { CSSProperties, ReactNode } from 'react';
import type { ControlDef, FieldDef } from '../../data/types';

const numericTypes = new Set(['number', 'currency', 'autoNumber', 'dateTime']);

export function textAlign(c: ControlDef, field?: FieldDef, value?: unknown): CSSProperties['textAlign'] {
  if (c.textAlign && c.textAlign !== 'general') return c.textAlign;
  if (c.type === 'button') return 'center';
  if (field) return numericTypes.has(field.type) ? 'right' : 'left';
  return typeof value === 'number' || value instanceof Date ? 'right' : 'left';
}

const BORDER: Record<string, string> = { solid: 'solid', dashes: 'dashed', dots: 'dotted' };

/** CSS-стиль елемента керування за його властивостями. */
export function controlStyle(c: ControlDef, extra: CSSProperties = {}): CSSProperties {
  const s: CSSProperties = {
    left: c.left,
    top: c.top,
    width: Math.max(1, c.width),
    height: Math.max(1, c.height),
    fontFamily: `${c.fontName || 'Calibri'}, Carlito, 'Segoe UI', sans-serif`,
    fontSize: `${c.fontSize ?? 11}pt`,
    fontWeight: c.bold ? 700 : 400,
    fontStyle: c.italic ? 'italic' : 'normal',
    textDecoration: c.underline ? 'underline' : 'none',
    color: c.foreColor,
  };
  if (c.type !== 'line') {
    if (c.backStyle === 'transparent') s.background = 'transparent';
    else if (c.backColor) s.background = c.backColor;
    if (c.borderStyle && c.borderStyle !== 'transparent') s.border = `${c.borderWidth || 1}px ${BORDER[c.borderStyle] ?? 'solid'} ${c.borderColor || '#000'}`;
    else s.border = '1px solid transparent';
  }
  return { ...s, ...extra };
}

/** Лінія — від верхнього лівого до нижнього правого кута рамки. */
export function LineShape({ c }: { c: ControlDef }) {
  const w = Math.max(1, c.width);
  const h = Math.max(1, c.height);
  const bw = c.borderWidth || 1;
  return (
    <svg className="fc-line-svg" width={w} height={Math.max(h, bw)} style={{ overflow: 'visible' }}>
      <line
        x1={0}
        y1={c.height === 0 ? bw / 2 : 0}
        x2={c.width}
        y2={c.height === 0 ? bw / 2 : c.height}
        stroke={c.borderStyle === 'transparent' ? 'transparent' : c.borderColor || '#000'}
        strokeWidth={bw}
        strokeDasharray={c.borderStyle === 'dashes' ? '6 3' : c.borderStyle === 'dots' ? '1 2' : undefined}
      />
    </svg>
  );
}

/** Статичне відображення елемента (звіт, неактивні елементи форми). */
export function StaticControl({
  c,
  text,
  value,
  checked,
  field,
  children,
}: {
  c: ControlDef;
  text?: string;
  value?: unknown;
  checked?: boolean;
  field?: FieldDef;
  children?: ReactNode;
}) {
  if (c.visible === false) return null;
  if (c.type === 'line') {
    return (
      <div className="fc fc-line" style={{ left: c.left, top: c.top - ((c.borderWidth || 1) / 2), width: Math.max(1, c.width), height: Math.max(1, c.height) }}>
        <LineShape c={c} />
      </div>
    );
  }
  if (c.type === 'checkBox') {
    return (
      <div className="fc fc-check" style={{ left: c.left, top: c.top, width: c.width, height: c.height }}>
        <span className={`fc-checkmark${checked ? ' on' : ''}`} />
      </div>
    );
  }
  const multi = c.height > ((c.fontSize ?? 11) * 96) / 72 * 1.9;
  return (
    <div
      className={`fc fc-${c.type}${multi ? ' multi' : ''}`}
      style={controlStyle(c, { textAlign: textAlign(c, field, value) })}
    >
      {children ?? (c.type === 'label' || c.type === 'button' ? c.caption : text)}
    </div>
  );
}
