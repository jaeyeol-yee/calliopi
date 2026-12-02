import fs from 'node:fs';
import pty, { type IDisposable, type IPty } from 'node-pty';
import xterm, { type IBufferCell, type Terminal as XTerminal } from '@xterm/headless';
import type { Component, Focusable, TuiMouseEvent, TuiMouseEventResult } from '@earendil-works/pi-tui';
import { terminalInput, type TerminalInputModes } from '#lib/terminal-input.ts';
import type { PtyRunResult } from '@calliopi/core/types';

type StyleFlag = 'isBold' | 'isDim' | 'isItalic' | 'isUnderline' | 'isBlink' | 'isInverse' | 'isInvisible' | 'isStrikethrough';

const styleFlags = [
  ['isBold', 1], ['isDim', 2], ['isItalic', 3], ['isUnderline', 4], ['isBlink', 5],
  ['isInverse', 7], ['isInvisible', 8], ['isStrikethrough', 9],
] as const satisfies ReadonlyArray<readonly [StyleFlag, number]>;

function color(cell: IBufferCell, foreground: boolean): string {
  const prefix = foreground ? 38 : 48;
  const value = foreground ? cell.getFgColor() : cell.getBgColor();
  if (foreground ? cell.isFgRGB() : cell.isBgRGB()) return `${prefix};2;${value >>> 16};${(value >>> 8) & 255};${value & 255}`;
  if (foreground ? cell.isFgPalette() : cell.isBgPalette()) return `${prefix};5;${value}`;
  return foreground ? '39' : '49';
}

export function cellStyle(cell: IBufferCell | null | undefined): string {
  if (!cell) return '\x1b[0m';
  const attributes = ['0', color(cell, true), color(cell, false)];
  for (const [method, code] of styleFlags) {
    if (cell[method]()) attributes.push(String(code));
  }
  return `\x1b[${attributes.join(';')}m`;
}

export interface ScreenLineOptions {
  focused: boolean;
  cursorVisible: boolean;
  cursorMarker: string;
  fakeCursor: (text: string) => string;
}

// Only reconstructed SGR and cell text reach Pi. Child cursor movement, OSC, clipboard,
// alternate screen, etc. are interpreted by xterm, never written to Pi's terminal.
export function screenLines(terminal: XTerminal, { focused, cursorVisible, cursorMarker, fakeCursor }: ScreenLineOptions): string[] {
  const buffer = terminal.buffer.active;
  const lines: string[] = [];
  for (let y = 0; y < terminal.rows; y++) {
    const line = buffer.getLine(buffer.viewportY + y);
    let output = '\x1b[0m', previousStyle = '';
    for (let x = 0; x < terminal.cols; x++) {
      const cell = line?.getCell(x);
      if (cell?.getWidth() === 0) continue;
      const style = cellStyle(cell);
      if (style !== previousStyle) { output += style; previousStyle = style; }
      const text = (cell?.getChars() || ' ').replace(/[\x00-\x1f\x7f-\x9f]/g, '');
      // No cursor while scrolled back: cursorY counts from the bottom page, not the viewport.
      const cursor = focused && cursorVisible && buffer.viewportY === buffer.baseY && y === buffer.cursorY && x === Math.min(buffer.cursorX, terminal.cols - 1);
      output += cursor ? cursorMarker + fakeCursor(text) : text;
    }
    lines.push(`${output}\x1b[0m`);
  }
  return lines;
}

export interface OverlayUi {
  CURSOR_MARKER: string;
  renderFakeCursor(text: string): string;
  truncateToWidth(text: string, maxWidth: number, ellipsis?: string, pad?: boolean): string;
}

// Structural stand-in for Pi's TUI: real TUI instances satisfy it, and tests pass a small mock.
export interface OverlayTui {
  terminal: { columns: number; rows: number };
  requestRender(): void;
}

export interface OverlayTheme {
  fg(color: string, text: string): string;
}

interface PaneOptions {
  getCwd: () => string;
  requestRender: () => void;
  /** Lines kept above the screen, so a viewer can scroll back. */
  scrollback?: number;
}

/** Output of one frame arrives in PTY-sized chunks: redraw once it pauses this long... */
export const SETTLE_MS = 4;
/** ...but no later than this after the first chunk, so a steady stream still shows. */
export const SETTLE_MAX_MS = 16;
/** A synchronized update (DEC 2026) left open longer than this is drawn anyway, as terminals do. */
export const SYNC_TIMEOUT_MS = 150;
/** A pane drawn this recently is on screen: its frame is kept when an update begins. */
export const LIVE_DRAW_MS = 1000;

// One PTY + one headless screen. A pane runs one program at a time; run() replaces a running one.
// Pi must not draw a half-written frame (fzf redraws its preview in several chunks): renders are
// coalesced until the output pauses, and a synchronized update keeps showing the previous frame.
export class TerminalPane {
  child: IPty | null = null;
  generation = 0;
  listeners: IDisposable[] = [];
  pendingResolve: ((result: PtyRunResult) => void) | null = null;
  cursorVisible = true;
  disposed = false;
  /** The program asked for SGR mouse reports (1006); otherwise the legacy X10 byte form. */
  mouseSgr = false;
  /** When the program began a synchronized update (DEC 2026); 0 when none is open. */
  syncSince = 0;
  settleTimer: NodeJS.Timeout | undefined;
  settleStart = 0;
  lastFrame: { key: string; lines: string[] } | undefined;
  /** Output arrived since lastFrame was taken. */
  parsedSinceFrame = false;
  /** How the pane was last drawn, to snapshot the screen when an update begins. */
  lastDraw: { at: number; focused: boolean; ui: OverlayUi } | undefined;
  getCwd: () => string;
  requestRender: () => void;
  terminal: XTerminal;

  constructor({ getCwd, requestRender, scrollback = 1000 }: PaneOptions) {
    this.getCwd = getCwd;
    this.requestRender = requestRender;
    this.terminal = new xterm.Terminal({ cols: 80, rows: 20, scrollback, allowProposedApi: true, logLevel: 'off' });
    this.terminal.onData(data => this.child?.write(data)); // Device-status replies, e.g. fzf cursor queries.
    for (const [final, visible] of [['h', true], ['l', false]] as const) {
      this.terminal.parser.registerCsiHandler({ prefix: '?', final }, params => {
        if (params.includes(25)) this.cursorVisible = visible;
        if (params.includes(2026)) { if (visible && !this.syncSince) this.syncBegin(); this.syncSince = visible ? performance.now() : 0; }
        if (params.includes(1006)) this.mouseSgr = visible;
        return false;
      });
    }
    this.terminal.onWriteParsed(() => this.outputParsed());
  }

  /**
   * Mouse report for one wheel step at a 1-based cell, in the encoding the program asked for;
   * null when it does not track the mouse (or X10 mode, which reports no wheel).
   */
  wheelReport(direction: -1 | 1, col: number, row: number): string | null {
    const mode = this.terminal.modes.mouseTrackingMode;
    if (!this.child || mode === 'none' || mode === 'x10') return null;
    const button = direction < 0 ? 64 : 65;
    const x = Math.max(1, Math.min(col, this.terminal.cols)), y = Math.max(1, Math.min(row, this.terminal.rows));
    if (this.mouseSgr) return `\x1b[<${button};${x};${y}M`;
    // Raw bytes up to 255: the caller writes the report as latin1, not UTF-8 (which would split
    // the coordinates from column 96 on).
    return x > 223 || y > 223 ? null : `\x1b[M${String.fromCharCode(32 + button, 32 + x, 32 + y)}`;
  }

  /**
   * A synchronized update begins: what the screen shows now is the last complete frame. Keep it if
   * the pane is being drawn; a pane nobody draws drops its old frame rather than show it later.
   */
  syncBegin(): void {
    if (!this.parsedSinceFrame) return; // lastFrame is current
    const draw = this.lastDraw;
    if (draw && performance.now() - draw.at < LIVE_DRAW_MS) this.takeFrame(draw.focused, draw.ui);
    else this.lastFrame = undefined;
  }

  /** True while a synchronized update is open and not yet timed out. */
  get syncHeld(): boolean { return this.syncSince > 0 && performance.now() - this.syncSince < SYNC_TIMEOUT_MS; }

  outputParsed(): void {
    if (this.disposed) return;
    const now = performance.now();
    this.settleStart ||= now;
    // Inside a synchronized update, wait for its end (or its timeout) rather than the pause.
    const wait = this.syncHeld ? SYNC_TIMEOUT_MS - (now - this.syncSince)
      : Math.min(SETTLE_MS, this.settleStart + SETTLE_MAX_MS - now);
    this.parsedSinceFrame = true;
    this.schedule(wait);
  }

  schedule(wait: number): void {
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = undefined;
      if (this.disposed) return;
      // Timers may fire a little early: a held update would still show the old frame, so wait again.
      if (this.syncHeld) return this.schedule(SYNC_TIMEOUT_MS - (performance.now() - this.syncSince) + 1);
      this.settleStart = 0;
      this.requestRender();
    }, Math.max(0, wait));
  }

  // Resolves with { exitCode, signal }; { exitCode: -1, stopped: true } when stopped or replaced.
  run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<PtyRunResult> {
    if (this.disposed) return Promise.reject(new Error('창이 닫혔습니다.'));
    this.stop();
    this.terminal.reset();
    this.cursorVisible = true;
    this.syncSince = 0; this.lastFrame = undefined; // a killed program may leave its update open
    this.mouseSgr = false;
    const generation = ++this.generation;
    return new Promise((resolve, reject) => {
      let child: IPty;
      try {
        child = pty.spawn(command, args, {
          name: 'xterm-256color', cols: this.terminal.cols, rows: this.terminal.rows,
          cwd: this.getCwd(), env: { ...env, TERM: 'xterm-256color' },
        });
      } catch (error) { reject(error); return; }
      this.child = child;
      this.pendingResolve = resolve;
      this.listeners = [
        child.onData(data => {
          if (!this.disposed && generation === this.generation) this.terminal.write(data);
        }),
        child.onExit(event => {
          if (generation !== this.generation) return;
          this.child = null;
          this.pendingResolve = null;
          this.clearListeners();
          // Flush the parser before the next program reuses or disposes this screen.
          this.terminal.write('', () => resolve(event));
        }),
      ];
    });
  }

  stop(): void {
    ++this.generation;
    const child = this.child;
    this.child = null;
    this.clearListeners();
    if (child) { try { child.kill(); } catch { /* already gone */ } }
    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    resolve?.({ exitCode: -1, signal: 1, stopped: true });
  }

  clearListeners(): void { for (const listener of this.listeners) listener.dispose(); this.listeners = []; }

  /** Lines the view is scrolled back from the bottom (0: following the output). */
  get scrolledBack(): number {
    const buffer = this.terminal.buffer.active;
    return buffer.baseY - buffer.viewportY;
  }

  /** Scroll the view; negative goes back. New output keeps a scrolled-back view where it is. */
  scrollBy(lines: number): void {
    if (this.disposed || !lines) return;
    this.terminal.scrollLines(lines);
    this.requestRender();
  }

  scrollToBottom(): void {
    if (this.disposed || !this.scrolledBack) return;
    this.terminal.scrollToBottom();
    this.requestRender();
  }

  write(data: string): string {
    if (!this.child || this.disposed) return '';
    this.scrollToBottom(); // typing goes back to the live screen
    const input = terminalInput(data, this.terminal.modes satisfies TerminalInputModes);
    if (input) this.child.write(input);
    return input;
  }

  resize(cols: number, rows: number): void {
    if (cols === this.terminal.cols && rows === this.terminal.rows) return;
    this.terminal.resize(cols, rows);
    this.child?.resize(cols, rows);
  }

  lines(focused: boolean, ui: OverlayUi): string[] {
    // Pi may render for other reasons mid-update: keep showing the last complete frame then. A new
    // size, focus or scroll position is a different view: drawn from the screen as it is.
    this.lastDraw = { at: performance.now(), focused, ui };
    if (this.syncHeld && this.lastFrame?.key === this.frameKey(focused)) return this.lastFrame.lines;
    return this.takeFrame(focused, ui);
  }

  frameKey(focused: boolean): string { return `${this.terminal.cols}x${this.terminal.rows}:${focused}:${this.scrolledBack}`; } // scrolled back by the user, not by output

  takeFrame(focused: boolean, ui: OverlayUi): string[] {
    const lines = this.screen(focused, ui);
    this.lastFrame = { key: this.frameKey(focused), lines };
    this.parsedSinceFrame = false;
    return lines;
  }

  screen(focused: boolean, ui: OverlayUi): string[] {
    return screenLines(this.terminal, { focused, cursorVisible: this.cursorVisible, cursorMarker: ui.CURSOR_MARKER, fakeCursor: ui.renderFakeCursor });
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    clearTimeout(this.settleTimer);
    this.terminal.dispose();
  }
}

export type OverlayLayout = 'single' | 'split';
/** Cap on keys sent for one wheel event: Pi's accelerated (or Alt) wheel can report many lines at once. */
export const WHEEL_MAX_STEPS = 5;
/** Columns of the left pane in the split layout (render and mouse hit-testing share it). */
export const splitLeftColumns = (width: number) => Math.max(10, Math.floor((width - 3) * 0.4));
export type PaneName = 'main' | 'left' | 'right';

export interface OverlayOptions {
  tui: OverlayTui;
  theme: OverlayTheme;
  ui: OverlayUi;
  cwd: string;
  inputLog?: string;
  title?: string;
  footer?: string;
}

// Pi component: a bordered box with either one pane ("single") or two side by side ("split").
export class TerminalOverlay implements Component, Focusable {
  focused = false;
  capturesViewportInput = true;
  disposed = false;
  layout: OverlayLayout = 'single';
  active: PaneName = 'main';
  keyHandler: ((data: string) => boolean) | null = null; // (data) => true when the overlay handled the key itself
  /** Key sent to the active program for one wheel step (-1 up, 1 down); null: the wheel does nothing. */
  wheelKeys: ((direction: -1 | 1) => string | null) | null = null;
  paneTitles: { left: string; right: string } = { left: '', right: '' };
  title = ' Calliopi · fzf → Vim ';
  footer = ' Esc: fzf 취소 · :q: 편집 종료 ';
  tui: OverlayTui;
  theme: OverlayTheme;
  ui: OverlayUi;
  cwd: string;
  inputLog?: string;
  panes: Record<string, TerminalPane>;

  constructor({ tui, theme, ui, cwd, inputLog, title, footer }: OverlayOptions) {
    this.tui = tui;
    this.theme = theme;
    this.ui = ui;
    this.cwd = cwd;
    this.inputLog = inputLog;
    if (title) this.title = title;
    if (footer) this.footer = footer;
    this.panes = { main: this.createPane() };
  }

  createPane(): TerminalPane { return new TerminalPane({ getCwd: () => this.cwd, requestRender: () => this.tui.requestRender() }); }

  // Single-pane API (used by /cl-edit and the sequential flows).
  get terminal(): XTerminal { return this.panes.main!.terminal; }
  get child(): IPty | null { return this.panes.main!.child; }
  run(command: string, args: string[], env?: NodeJS.ProcessEnv): Promise<PtyRunResult> { return this.panes.main!.run(command, args, env); }

  pane(name: string): TerminalPane {
    if (this.disposed) throw new Error('창이 닫혔습니다.');
    return this.panes[name] ??= this.createPane();
  }

  setLayout(layout: OverlayLayout, active?: PaneName): void {
    this.layout = layout;
    this.active = active ?? (layout === 'split' ? 'left' : 'main');
    this.tui.requestRender();
  }

  focusPane(name: PaneName): void { this.active = name; this.tui.requestRender(); }

  handleInput(data: string): void {
    if (this.disposed) return;
    const handled = this.keyHandler?.(data) === true;
    const input = handled ? '(overlay)' : this.panes[this.active]?.write(data) ?? '';
    // Opt-in diagnostics: records keystrokes, so only when explicitly requested.
    if (this.inputLog) {
      const codes = (s: string) => [...s].map(c => (c.codePointAt(0) ?? 0).toString(16)).join(' ');
      fs.appendFileSync(this.inputLog, `${JSON.stringify({ t: Date.now(), pane: this.active, in: data, inCodes: codes(data), out: input, outCodes: codes(input) })}\n`, { mode: 0o600 });
    }
  }

  /** Pane under a point of the overlay, with 1-based cell coordinates inside it; null on the frame. */
  paneAt(x: number, y: number, width: number): { pane: TerminalPane; col: number; row: number } | null {
    const rows = Math.max(1, Math.floor(this.tui.terminal.rows * 0.85) - 2);
    if (y < 1 || y > rows) return null;
    if (this.layout === 'split' && width >= 23) {
      const leftCols = splitLeftColumns(width);
      if (x >= 1 && x <= leftCols) return this.panes.left ? { pane: this.panes.left, col: x, row: y } : null;
      if (x >= leftCols + 2 && x <= width - 2) return this.panes.right ? { pane: this.panes.right, col: x - leftCols - 1, row: y } : null;
      return null;
    }
    return x >= 1 && x <= width - 2 && this.panes.main ? { pane: this.panes.main, col: x, row: y } : null;
  }

  // Clicks and drags stay local. The wheel goes, like in a terminal, to the program under the pointer
  // as a mouse report when that program asked for mouse tracking (e.g. Vim with 'mouse' set).
  // Otherwise a flow may map it to keys (wheelKeys), e.g. fzf's preview scrolling, for the active pane.
  // A closed overlay must claim nothing: Pi hit-tests mouse events against the last rendered frame, so
  // a pointer move right after closing still reaches it, and { focus } would hand it the keyboard for good.
  handleMouse(event?: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (this.disposed) return undefined;
    if (event?.type !== 'wheel') return { handled: true, focus: true, render: false };
    if (!this.focused || !event.wheelDelta) return { handled: true, render: false };
    const direction = event.wheelDelta < 0 ? -1 : 1, steps = Math.min(Math.abs(event.wheelDelta), WHEEL_MAX_STEPS);
    const at = this.paneAt(event.x, event.y, event.width);
    const report = at?.pane.wheelReport(direction, at.col, at.row);
    if (report) at!.pane.child!.write(Buffer.from(report.repeat(steps), 'latin1')); // X10 coordinates are single bytes
    else {
      // No report (frame, untracked pane, or out of range): keys for the active pane, wherever the
      // pointer is, but only if its program does not track the mouse (one that does gets nothing).
      const active = this.panes[this.active];
      const child = active?.wheelReport(direction, 1, 1) === null ? active.child : null;
      const key = child ? this.wheelKeys?.(direction) : null;
      if (key) child!.write(key.repeat(steps));
    }
    return { handled: true, render: false }; // the program redraws; no focus change from a wheel
  }
  invalidate(): void {}

  render(width: number): string[] {
    if (width < 3) return [' '.repeat(Math.max(0, width))];
    const rows = Math.max(1, Math.floor(this.tui.terminal.rows * 0.85) - 2);
    const border = (text: string) => this.theme.fg('border', text);
    const fit = (text: string, cols: number) => this.ui.truncateToWidth(text, cols, '', true);
    const footer = border('╰') + this.theme.fg('dim', fit(this.footer, width - 2)) + border('╯');
    if (this.layout === 'split' && width >= 23) {
      const leftCols = splitLeftColumns(width);
      const rightCols = width - 3 - leftCols;
      const left = this.panes.left!;
      const right = this.panes.right!;
      left.resize(leftCols, rows);
      right.resize(rightCols, rows);
      const label = (name: 'left' | 'right', cols: number) => (this.active === name ? (text: string) => this.theme.fg('accent', text) : (text: string) => this.theme.fg('dim', text))(fit(this.paneTitles[name], cols));
      const l = left.lines(this.focused && this.active === 'left', this.ui);
      const r = right.lines(this.focused && this.active === 'right', this.ui);
      return [border('╭') + label('left', leftCols) + border('┬') + label('right', rightCols) + border('╮'),
        ...l.map((line, i) => border('│') + line + border('│') + r[i] + border('│')),
        footer];
    }
    const cols = width - 2;
    const main = this.panes.main!;
    main.resize(cols, rows);
    return [border('╭') + this.theme.fg('accent', fit(this.title, cols)) + border('╮'),
      ...main.lines(this.focused && this.active === 'main', this.ui).map(line => border('│') + line + border('│')),
      footer];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.keyHandler = null;
    for (const pane of Object.values(this.panes)) pane.dispose();
  }
}
