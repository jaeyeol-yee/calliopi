// UI override: the empty right side of Pi's footer first line (`~/repo (branch)`), as a slot that
// extensions fill with short segments.
//
//   ~/calliopi (feat/x)                      onto jaeyeol-yee/calliopi#4 open   ← slot
//   ↑52 R4.2k W2.1k 1.7%/128k (auto)                       (faux) demo • medium
//
// Drawn by Pi's footer itself: FooterComponent.render is wrapped so its first line ends with the
// slot when there is room. No overlay: in fullscreen mode any visible overlay, even a non-capturing
// one, keeps mouse selection off the transcript's scroll view, so dragging past the edge stopped
// scrolling and the scrollbar could not be dragged.
import { visibleWidth } from '@earendil-works/pi-tui';

/** Columns kept free between the footer's first line and the slot. */
export const GAP = 2;

/** Segments in key order, joined by two spaces. */
export function joinSegments(segments: ReadonlyMap<string, string>): string {
  return [...segments.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text).join('  ');
}

/**
 * The slot texts to try, widest first: step i takes each segment's i-th form (or its narrowest).
 * A segment given as one string has one form.
 */
export function slotForms(segments: ReadonlyMap<string, readonly string[]>): string[] {
  const steps = Math.max(0, ...[...segments.values()].map((v) => v.length));
  return Array.from({ length: steps }, (_, i) =>
    joinSegments(new Map([...segments].map(([k, v]) => [k, v[Math.min(i, v.length - 1)]!]))));
}

/** Trailing spaces, also when styles are closed after them. */
const TRAILING = /(?:\s|\x1b\[[0-9;]*m)+$/;

/**
 * The footer's first line with `slot` right-aligned at `width`, or the line unchanged when the slot
 * would come closer than GAP columns to the text (or there is no slot).
 */
export function withSlot(first: string, slot: string, width: number): string {
  if (!slot) return first;
  const base = first.replace(TRAILING, '');
  const used = visibleWidth(base);
  const room = width - used - visibleWidth(slot);
  if (room < GAP) return first;
  return `${base}\x1b[0m${' '.repeat(room)}${slot}`;
}

/** The first line with the widest form that fits, or unchanged when none does. */
export function withForms(first: string, forms: readonly string[], width: number): string {
  for (const form of forms) {
    const line = withSlot(first, form, width);
    if (line !== first) return line;
  }
  return first;
}

type Renderable = { prototype: { render(width: number): string[] } };
const PATCH = Symbol.for('calliopi.footerSlot');
type Patched = { [PATCH]?: { original: (width: number) => string[]; slot: () => string[] } };

type Ui = { setStatus(key: string, text: string | undefined): void };
/** A status key nobody sets: clearing it makes Pi draw again and changes nothing on screen. */
const REDRAW = 'calliopi-footer-slot';

export class FooterSlot {
  private segments = new Map<string, readonly string[]>();
  private ui: Ui | undefined;
  private readonly footer: Renderable;

  /** `footer`: Pi's FooterComponent class (a footer another extension sets is left alone). */
  constructor(footer: Renderable) { this.footer = footer; }

  /**
   * Set (or clear, with undefined) one segment. Text may carry ANSI styles and OSC 8 links. Give
   * several forms, widest first, to have a narrower one drawn when the footer has no room for it.
   */
  set(key: string, text: string | readonly string[] | undefined): void {
    const forms = (typeof text === 'string' ? [text] : text ?? []).filter(Boolean);
    if (forms.length) this.segments.set(key, forms); else this.segments.delete(key);
    this.ui?.setStatus(REDRAW, undefined);
  }

  get mounted(): boolean { return this.ui !== undefined; }

  mount(ui: Ui): void {
    if (this.ui) return;
    this.ui = ui;
    const proto = this.footer.prototype as typeof this.footer.prototype & Patched;
    const existing = proto[PATCH];
    if (existing) { existing.slot = () => slotForms(this.segments); }
    else {
      const state = { original: proto.render, slot: () => slotForms(this.segments) };
      proto.render = function (this: unknown, width: number): string[] {
        const lines = state.original.call(this, width);
        const forms = state.slot();
        if (!forms.length || !Array.isArray(lines) || !lines.length) return lines;
        const first = withForms(lines[0]!, forms, width);
        return first === lines[0] ? lines : [first, ...lines.slice(1)];
      };
      proto[PATCH] = state;
    }
    ui.setStatus(REDRAW, undefined);
  }

  unmount(): void {
    const ui = this.ui;
    if (!ui) return;
    this.ui = undefined;
    const proto = this.footer.prototype as typeof this.footer.prototype & Patched;
    const state = proto[PATCH];
    if (state) { proto.render = state.original; delete proto[PATCH]; }
    ui.setStatus(REDRAW, undefined);
  }
}
