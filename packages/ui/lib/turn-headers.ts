// Turn headers: a header block before each user message and before the first assistant text that
// answers it. Display-only (Markdown transformer): stored messages and model context are unchanged.
import { visibleWidth } from '@earendil-works/pi-tui';

export type HeaderStyle = 'full' | 'compact' | 'off';
/** every: each assistant message (one per model turn) · first: only the first answer after a user message. */
export type AssistantHeaders = 'every' | 'first';

export interface TurnHeaderConfig {
  style: HeaderStyle;
  userIcon: string;
  userLabel: string;
  assistantIcon: string;
  assistantLabel: string;
  assistantHeaders: AssistantHeaders;
}

// Non-emoji glyphs only (no Emoji property), so terminals never swap in colour emoji.
export const DEFAULT_CONFIG: TurnHeaderConfig = {
  style: 'full', userIcon: '◉', userLabel: '사용자', assistantIcon: '⛭', assistantLabel: 'Pi', assistantHeaders: 'every',
};

/** Keep labels/icons single-line and free of Markdown syntax that could restructure the header. */
const plain = (s: string): string => s.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/([\\`*_[\]#<>|~])/g, '\\$1').trim();

/**
 * full:    rule / icon label / rule     (rules span the whole content width)
 * compact: ── icon label ─────────       (one line)
 */
export function headerMarkdown(icon: string, label: string, width: number, style: HeaderStyle): string {
  const w = Math.max(1, Math.floor(width));
  const title = `${plain(icon)} **${plain(label)}**`;
  if (style === 'compact') {
    const lead = '── ';
    const used = visibleWidth(`${lead}${icon} ${label} `);
    return `${lead}${title} ${'─'.repeat(Math.max(1, w - used))}`;
  }
  const rule = '─'.repeat(w);
  return `${rule}\n${title}\n${rule}`;
}

export const withHeader = (header: string, markdown: string): string => `${header}\n\n${markdown}`;

// ---- which assistant text block gets the header --------------------------------------------
// Pi renders one Markdown per assistant text block, and a tool-using turn splits the reply into
// several messages (one per model turn). `every`: the first non-empty text of each assistant
// message gets the header. `first`: only the first non-empty text after a user message.
// Persisted messages carry an entry id; live (streaming) ones do not, so they are tracked
// from message events and matched by text.

type Block = { type?: string; text?: string };
type Msg = { role?: string; content?: string | Block[] };

export function firstText(message: Msg | undefined): string | null {
  const content = message?.content;
  if (typeof content === 'string') return content.trim() || null;
  for (const block of content || []) if (block?.type === 'text' && block.text?.trim()) return block.text.trim();
  return null;
}

type Entry = { id?: string; type?: string; message?: Msg; [key: string]: unknown };

/** entry id → the text of the assistant block that opens each answer, from a session branch. */
export function persistedHeaders(entries: Entry[], mode: AssistantHeaders = 'every'): Map<string, string> {
  const out = new Map<string, string>();
  let pending = false;
  for (const e of entries) {
    if (e.type !== 'message' || !e.message) continue;
    if (e.message.role === 'user') { pending = true; continue; }
    if (e.message.role !== 'assistant') continue;
    if (mode === 'every') pending = true;
    if (!pending || !e.id) continue;
    const text = firstText(e.message);
    if (text) { out.set(e.id, text); pending = false; }
  }
  return out;
}

export class LiveTurns {
  private pending = false;
  private seq = 0;
  private holderSeq = -1;
  private holderText: string | null = null;
  private streaming = false;
  /** Texts of finished live header blocks (earlier turns re-render on resize, still without ids). */
  private done = new Set<string>();

  private readonly mode: AssistantHeaders;

  constructor(mode: AssistantHeaders = 'every') { this.mode = mode; }

  user(): void { this.pending = true; }

  assistantStart(message: Msg): void {
    this.seq += 1;
    if (this.mode === 'every') this.pending = true;
    this.assistant(message);
  }

  assistant(message: Msg): void {
    const text = firstText(message);
    if (this.holderSeq === this.seq) { if (text) this.holderText = text; return; }
    if (this.pending && text) {
      this.pending = false;
      this.holderSeq = this.seq;
      this.holderText = text;
      this.streaming = true;
    }
  }

  assistantEnd(message: Msg): void {
    this.assistant(message);
    if (this.holderSeq === this.seq) {
      if (this.holderText) this.done.add(this.holderText);
      this.streaming = false;
    }
  }

  /** Is this rendered assistant block the one that opens the answer? */
  matches(markdown: string): boolean {
    const t = markdown.trim();
    if (!t) return false;
    if (this.done.has(t)) return true;
    // While streaming, the render may run one update ahead of or behind our event.
    return this.streaming && !!this.holderText && (t.startsWith(this.holderText) || this.holderText.startsWith(t));
  }
}

// ---- component headers (primary path) --------------------------------------------------------
// The header is drawn by the message component itself, before everything that message shows:
// thinking (hidden or visible), text, and — for a model turn that only calls tools — before the
// tool boxes, which are separate components that follow it.

export interface HeaderPaint {
  rule: (s: string) => string;
  icon: (s: string) => string;
  label: (s: string) => string;
  /** The time at the right end of the rule; defaults to the rule's paint. */
  stamp?: (s: string) => string;
}
export const NO_PAINT: HeaderPaint = { rule: (s) => s, icon: (s) => s, label: (s) => s };

const pad2 = (n: number) => String(n).padStart(2, '0');

/** `17:42:10`, or `12/02 17:42:10` when not today (local time). */
export function clockText(at: number, now = Date.now()): string {
  const d = new Date(at), today = new Date(now);
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const sameDay = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  return sameDay ? time : `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${time}`;
}

/** `0.8초`, `12초`, `1분 05초`, `1시간 02분`. */
export function durationText(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${(Math.floor(s * 10) / 10).toFixed(1)}초`;
  if (s < 60) return `${Math.floor(s)}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 ${pad2(Math.floor(s % 60))}초`;
  return `${Math.floor(m / 60)}시간 ${pad2(m % 60)}분`;
}

/**
 * Time forms for a header, widest first: with the duration, then the time alone. Empty without a
 * usable time. The header shows the widest that fits.
 */
export function stampForms(at: number | undefined, durationMs?: number, now = Date.now()): string[] {
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return [];
  const clock = clockText(at, now);
  return typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0
    ? [`${clock} · ${durationText(durationMs)}`, clock] : [clock];
}

/**
 * A rule `length` cells wide with a time at its right end: `───── 17:42:10 ─`. The time sits inside
 * the rule, so copying the line gives rule characters and the time, never a run of spaces.
 */
export function stampedRule(length: number, forms: readonly string[], paint: HeaderPaint = NO_PAINT): string {
  const n = Math.max(0, Math.floor(length));
  for (const form of forms) {
    const clean = form.replace(/[\x00-\x1f\x7f]/g, ' ');
    const tail = visibleWidth(clean) + 3; // ' ' + time + ' ─'
    if (n - tail < 3) continue; // keep a few rule cells before the time
    return `${paint.rule(`${'─'.repeat(n - tail)} `)}${(paint.stamp ?? paint.rule)(clean)}${paint.rule(' ─')}`;
  }
  return paint.rule('─'.repeat(n));
}

/**
 * Header rows at `width`, aligned with the message content's left/right padding. `stamp`: time
 * forms (stampForms), drawn at the right end of the top rule (full) or of the line (compact).
 */
export function headerLines(icon: string, label: string, width: number, style: HeaderStyle, pad = 1, paint: HeaderPaint = NO_PAINT, stamp: readonly string[] = []): string[] {
  if (style === 'off') return [];
  const lead = ' '.repeat(Math.max(0, pad));
  const inner = Math.max(1, Math.floor(width) - 2 * Math.max(0, pad));
  const cleanIcon = icon.replace(/[\x00-\x1f\x7f]/g, ' ');
  const cleanLabel = label.replace(/[\x00-\x1f\x7f]/g, ' ');
  const title = `${paint.icon(cleanIcon)} ${paint.label(cleanLabel)}`;
  if (style === 'compact') {
    const used = visibleWidth(`── ${cleanIcon} ${cleanLabel} `);
    return [`${lead}${paint.rule('── ')}${title} ${stampedRule(Math.max(1, inner - used), stamp, paint)}`];
  }
  const rule = `${lead}${paint.rule('─'.repeat(inner))}`;
  return [`${lead}${stampedRule(inner, stamp, paint)}`, `${lead}${title}`, rule];
}

/** Marker stored on a patched prototype so a reload replaces the hook instead of wrapping twice. */
const PATCH = Symbol.for('calliopi.turnHeaders.patch');
type RenderFn = (this: object, width: number) => string[];
type MouseFn = (this: object, event: MouseLike) => unknown;
type MouseLike = { y: number; height: number; [key: string]: unknown };
type Proto = { render?: RenderFn; handleMouse?: MouseFn; [PATCH]?: PatchState };
type Patchable = { prototype: Proto };
interface PatchState {
  original: RenderFn;
  originalMouse: MouseFn | undefined;
  ownMouse: boolean;
  header: HeaderHook;
  /** Header rows added in each instance's last render. */
  rows: WeakMap<object, number>;
}
export type HeaderHook = (instance: object, width: number, lines: string[]) => string[] | null;

/**
 * Prepend header rows to a component class's render(). The hook never breaks rendering: any error
 * returns the original lines (pi-tui turns a throwing render into an uncaught exception that exits Pi).
 *
 * Mouse: a Container finds the clicked child from the layout of its OWN render, which does not
 * include our rows; so handleMouse is wrapped too, shifting `y` by the rows added in the last
 * render (clicks on the header rows themselves are not handled).
 * Returns false when the class does not look like a component, so the caller can fall back.
 */
export function installHeader(cls: Patchable, header: HeaderHook): boolean {
  const proto = cls?.prototype;
  if (!proto || typeof proto.render !== 'function') return false;
  const existing = proto[PATCH];
  if (existing) { existing.header = header; return true; }
  const state: PatchState = {
    original: proto.render, originalMouse: proto.handleMouse, ownMouse: Object.prototype.hasOwnProperty.call(proto, 'handleMouse'),
    header, rows: new WeakMap(),
  };
  proto.render = function (this: object, width: number): string[] {
    const lines = state.original.call(this, width);
    state.rows.set(this, 0);
    if (!Array.isArray(lines)) return lines;
    try {
      const rows = state.header(this, width, lines);
      if (!rows?.length) return lines;
      state.rows.set(this, rows.length);
      return [...rows, ...lines];
    } catch { return lines; }
  };
  if (typeof state.originalMouse === 'function') {
    const mouse = state.originalMouse;
    proto.handleMouse = function (this: object, event: MouseLike) {
      const n = state.rows.get(this) ?? 0;
      if (!n) return mouse.call(this, event);
      if (event.y < n) return undefined;
      return mouse.call(this, { ...event, y: event.y - n, height: Math.max(0, event.height - n) });
    };
  }
  proto[PATCH] = state;
  return true;
}

export function uninstallHeader(cls: Patchable): void {
  const proto = cls?.prototype;
  const state = proto?.[PATCH];
  if (!proto || !state) return;
  proto.render = state.original;
  if (state.ownMouse) proto.handleMouse = state.originalMouse;
  else delete proto.handleMouse; // fall back to the inherited Container.handleMouse again
  delete proto[PATCH];
}
