// Draw a layout tree into terminal lines of exactly `width` columns. Deterministic: the same tree and
// width give the same lines. Styles only colour; they never change positions.
//
//   row   splits its width by flex (1-3) after gaps; leftover cells go to the largest flex first.
//         When a child would get less than its minimum, that row is drawn as a column instead.
//   col   stacks children; gap is blank lines between them.
//   A row/col with a title or border=true is drawn in a box; children in a row share one height.
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { Align, Node, Style } from '#lib/layout/tree.ts';

export type PaintStyle = Style | 'border' | 'dim' | 'warning';
export type Paint = (style: PaintStyle, text: string) => string;
export const plain: Paint = (_s, t) => t;

/** Smallest content width a child may get before its row turns into a column. */
export const MIN_CONTENT = 8;
/** A single word longer than this may be broken rather than force a column. */
export const MAX_WORD = 20;

const boxed = (n: Node) => (n.kind === 'row' || n.kind === 'col') && (n.border ?? Boolean(n.title));
const longestWord = (s: string | undefined) => Math.min(MAX_WORD, Math.max(0, ...(s ?? '').split(/\s+/).map((w) => visibleWidth(w))));

/**
 * Width below which `n` would break words: the longest word of its text (capped), list marks
 * included; rows add their children and gaps, columns take the widest child; boxes add 4.
 */
export function minWidth(n: Node): number {
  let content: number;
  switch (n.kind) {
    case 'row': {
      const kids = n.children ?? [];
      content = kids.reduce((a, c) => a + minWidth(c), 0) + (n.gap ?? 1) * Math.max(0, kids.length - 1);
      break;
    }
    case 'col': content = Math.max(0, ...(n.children ?? []).map(minWidth)); break;
    case 'list': content = Math.max(0, ...(n.items ?? []).map(longestWord)) + (n.ordered ? `${n.items?.length ?? 0}. `.length : 2); break;
    case 'button': content = Math.min(MAX_WORD, visibleWidth(n.text ?? '') + 4); break;
    case 'input': content = longestWord(n.text) + 6; break;
    case 'field': content = Math.max(longestWord(n.label), longestWord(n.text)); break;
    case 'table': { const cols = Math.max(n.header?.length ?? 0, ...(n.rows ?? []).map((r) => r.length)); content = cols * 3 + 3 * Math.max(0, cols - 1); break; }
    case 'placeholder': content = longestWord(n.text) + 2; break;
    case 'text': content = longestWord(n.text); break;
    default: content = 1;
  }
  return Math.max(1, content) + (boxed(n) ? 4 : 0);
}

function pad(line: string, width: number, align: Align = 'left'): string {
  const w = visibleWidth(line);
  if (w > width) return truncateToWidth(line, width, '…');
  const room = width - w;
  if (align === 'right') return ' '.repeat(room) + line;
  if (align === 'center') { const l = Math.floor(room / 2); return ' '.repeat(l) + line + ' '.repeat(room - l); }
  return line + ' '.repeat(room);
}

const wrap = (text: string, width: number) => (text ? wrapTextWithAnsi(text, Math.max(1, width)) : ['']);

/** Split `total` cells by weights; leftovers go to the largest weight first, then left to right. */
export function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => [w, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, i]) => i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k]!]!++;
  return out;
}

function leaf(n: Node, width: number, paint: Paint): string[] {
  const align = n.align ?? 'left';
  switch (n.kind) {
    case 'text': {
      const style = n.style ?? 'normal';
      return wrap(n.text ?? '', width).map((l) => paint(style, pad(l, width, align)));
    }
    case 'list': {
      const items = n.items ?? [];
      const marks = items.map((_, i) => (n.ordered ? `${i + 1}. ` : '• '));
      const indent = Math.max(...marks.map((m) => m.length));
      return items.flatMap((item, i) => wrap(item, width - indent).map((l, j) => pad((j ? ' '.repeat(indent) : marks[i]!.padEnd(indent)) + l, width, align)));
    }
    case 'table': {
      const header = n.header ?? [];
      const rows = n.rows ?? [];
      const cols = Math.max(header.length, ...rows.map((r) => r.length));
      const sep = 3; // " │ "
      const natural = Array.from({ length: cols }, (_, c) => Math.max(1, ...[header, ...rows].map((r) => visibleWidth(r[c] ?? ''))));
      const room = width - sep * (cols - 1);
      let widths = natural;
      if (natural.reduce((a, b) => a + b, 0) > room) widths = split(Math.max(cols, room), natural.map((w) => Math.max(1, w)));
      const line = (cells: string[]) => pad(widths.map((w, c) => pad(cells[c] ?? '', w)).join(paint('border', ' │ ')), width);
      const out: string[] = [];
      if (header.length) {
        out.push(paint('strong', line(header)));
        out.push(paint('border', pad(widths.map((w) => '─'.repeat(w)).join('─┼─'), width)));
      }
      for (const r of rows) out.push(line(r));
      return out;
    }
    case 'field': {
      const label = n.label ?? '';
      const value = n.text ?? '';
      const gap = width - visibleWidth(label) - visibleWidth(value);
      if (gap >= 2) return [paint('muted', label) + ' '.repeat(gap) + value];
      return [paint('muted', pad(label, width)), pad(value, width, 'right')];
    }
    case 'button': return [pad(paint('accent', `[ ${n.text ?? ''} ]`), width, align)];
    case 'input': {
      const text = n.text ?? '';
      const fill = Math.max(1, width - visibleWidth(text) - 5);
      return [pad(`[ ${paint('dim', text)} ${'_'.repeat(fill)} ]`, width)];
    }
    case 'placeholder': {
      const h = n.size ?? 3;
      const label = paint('dim', n.text ?? '');
      if (h < 3 || width < 4) return Array.from({ length: h }, (_, i) => pad(i === Math.floor((h - 1) / 2) ? label : '', width, 'center'));
      const inner = width - 2;
      const mid = Math.floor((h - 1) / 2);
      return Array.from({ length: h }, (_, i) => {
        if (i === 0) return paint('border', `┌${'─'.repeat(inner)}┐`);
        if (i === h - 1) return paint('border', `└${'─'.repeat(inner)}┘`);
        return paint('border', '│') + pad(i === mid ? label : '', inner, 'center') + paint('border', '│');
      });
    }
    case 'divider': return [paint('border', '─'.repeat(width))];
    case 'spacer': return Array.from({ length: n.size ?? 1 }, () => ' '.repeat(width));
    default: return [];
  }
}

/** Lines for `n` at `width`, at least `height` lines tall (boxes stretch, the rest pads below). */
export function draw(n: Node, width: number, paint: Paint = plain, height = 0): string[] {
  width = Math.max(1, width);
  if (n.kind !== 'row' && n.kind !== 'col') {
    const lines = leaf(n, width, paint);
    while (lines.length < height) lines.push(' '.repeat(width));
    return lines;
  }
  const box = boxed(n) && width >= 6;
  const inner = box ? width - 4 : width;
  const innerHeight = box ? Math.max(0, height - 2) : height;
  let body = n.kind === 'row' ? row(n, inner, paint) : col(n, inner, paint);
  if (!box) {
    while (body.length < height) body.push(' '.repeat(width));
    return body;
  }
  while (body.length < innerHeight) body.push(' '.repeat(inner));
  if (!body.length) body = [' '.repeat(inner)];
  const title = n.title ? ` ${truncateToWidth(n.title, Math.max(1, width - 5), '…')} ` : '';
  const top = paint('border', `┌${title}${'─'.repeat(Math.max(0, width - 2 - visibleWidth(title)))}┐`);
  const bottom = paint('border', `└${'─'.repeat(width - 2)}┘`);
  return [top, ...body.map((l) => `${paint('border', '│')} ${l} ${paint('border', '│')}`), bottom];
}

function col(n: Node, width: number, paint: Paint): string[] {
  const gap = n.gap ?? 0;
  const out: string[] = [];
  (n.children ?? []).forEach((c, i) => {
    if (i && gap) for (let k = 0; k < gap; k++) out.push(' '.repeat(width));
    out.push(...draw(c, width, paint));
  });
  return out;
}

function row(n: Node, width: number, paint: Paint): string[] {
  const kids = n.children ?? [];
  const gap = n.gap ?? 1;
  const widths = split(Math.max(kids.length, width - gap * (kids.length - 1)), kids.map((c) => c.flex ?? 1));
  // Too narrow for any child (it would break words, or get under 8 columns of content): this row
  // becomes a column (blank line between, as gap 1).
  if (kids.some((c, i) => widths[i]! < Math.max(minWidth(c), MIN_CONTENT + (boxed(c) ? 4 : 0)))) return col({ ...n, kind: 'col', gap: Math.min(1, gap) as 0 | 1 }, width, paint);
  const first = kids.map((c, i) => draw(c, widths[i]!, paint));
  const height = Math.max(...first.map((l) => l.length));
  const cells = kids.map((c, i) => (first[i]!.length === height ? first[i]! : draw(c, widths[i]!, paint, height)));
  const spacer = ' '.repeat(gap);
  return Array.from({ length: height }, (_, y) => cells.map((c) => c[y]!).join(spacer));
}

/** Height a layout takes at a width (for keeping the preview area steady across options). */
export const heightAt = (n: Node, width: number) => draw(n, width).length;
