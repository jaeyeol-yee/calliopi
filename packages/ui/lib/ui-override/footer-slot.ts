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

type Renderable = { prototype: { render(width: number): string[] } };
const PATCH = Symbol.for('calliopi.footerSlot');
type Patched = { [PATCH]?: { original: (width: number) => string[]; slot: () => string } };

type Ui = { setStatus(key: string, text: string | undefined): void };
/** A status key nobody sets: clearing it makes Pi draw again and changes nothing on screen. */
const REDRAW = 'calliopi-footer-slot';

export class FooterSlot {
  private segments = new Map<string, string>();
  private ui: Ui | undefined;
  private readonly footer: Renderable;

  /** `footer`: Pi's FooterComponent class (a footer another extension sets is left alone). */
  constructor(footer: Renderable) { this.footer = footer; }

  /** Set (or clear, with undefined) one segment. Text may carry ANSI styles and OSC 8 links. */
  set(key: string, text: string | undefined): void {
    if (text) this.segments.set(key, text); else this.segments.delete(key);
    this.ui?.setStatus(REDRAW, undefined);
  }

  get mounted(): boolean { return this.ui !== undefined; }

  mount(ui: Ui): void {
    if (this.ui) return;
    this.ui = ui;
    const proto = this.footer.prototype as typeof this.footer.prototype & Patched;
    const existing = proto[PATCH];
    if (existing) { existing.slot = () => joinSegments(this.segments); }
    else {
      const state = { original: proto.render, slot: () => joinSegments(this.segments) };
      proto.render = function (this: unknown, width: number): string[] {
        const lines = state.original.call(this, width);
        const slot = state.slot();
        if (!slot || !Array.isArray(lines) || !lines.length) return lines;
        const first = withSlot(lines[0]!, slot, width);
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
