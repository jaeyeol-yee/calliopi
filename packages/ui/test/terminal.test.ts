import test from 'node:test';
import assert from 'node:assert/strict';
import xterm, { type Terminal } from '@xterm/headless';
import { terminalInput } from '#lib/terminal-input.ts';
import { TerminalOverlay, TerminalPane, screenLines, SETTLE_MAX_MS, SYNC_TIMEOUT_MS, LIVE_DRAW_MS, type OverlayUi } from '#lib/terminal-overlay.ts';

const ui: OverlayUi = { CURSOR_MARKER: '<cursor>', renderFakeCursor: text => `<fake>${text}</fake>`, truncateToWidth: (s, n, _ellipsis, pad) => s.slice(0, n).padEnd(pad ? n : 0) };
const theme = { fg: (_name: string, text: string) => text };
const write = (terminal: Terminal, data: string) => new Promise<void>(resolve => terminal.write(data, resolve));
const plain = (terminal: Terminal) => Array.from({ length: terminal.rows }, (_, y) => terminal.buffer.active.getLine(terminal.buffer.active.viewportY + y)?.translateToString(true) || '').join('\n');

function waitFor(predicate: () => boolean, ms = 8000) {
  return new Promise<void>((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) { clearInterval(timer); resolve(); }
      else if (Date.now() - start > ms) { clearInterval(timer); reject(new Error('screen wait timed out')); }
    }, 20);
  });
}

function makeView() {
  const tui = { terminal: { columns: 100, rows: 32 }, requestRender() {} };
  return new TerminalOverlay({ tui, theme, ui, cwd: process.cwd() });
}

test('translate Kitty keys into legacy PTY input without swallowing Vim controls', () => {
  for (const [input, expected] of [
    ['\x1b[13u', '\r'], ['\x1b[27u', '\x1b'], ['\x1b[99;5u', '\x03'],
    ['\x1b[100;5u', '\x04'], ['\x1b[97;1:3u', ''], ['\x1b[97;1:2u', 'a'],
    ['\x1b[97:65;2u', 'A'], ['\x1b[9;2u', '\x1b[Z'], ['한글', '한글'],
    ['\x1b[49;2u', '!'], ['\x1b[92;2u', '|'], ['\x1b[128512u', '😀'],
    // Real Rex/Kitty log while typing 무야호 with the macOS Korean IME: jamo key releases
    // (empty shifted field) must be dropped; only IME-committed syllables reach the PTY.
    ['\x1b[12609::97;1:3u', ''], ['\x1b[12636::110;1:3u', ''], ['무', '무'],
    ['\x1b[12609::97;1u', 'ㅁ'], ['\x1b[12609::97;1:2u', 'ㅁ'], ['\x1b[99999:::;;u', ''],
    ['\x1b[57352;5u', '\x1b[1;5A'], ['\x1b[57364u', '\x1bOP'], ['\x1b[54;5u', '\x1e'],
    ['\x1b[1;1:3A', ''], ['\x1b[1;1:2A', '\x1b[A'], ['\x1b[1;1:1B', '\x1b[B'], ['\x1b[3;1~', '\x1b[3~'], ['\x1b[1;5A', '\x1b[1;5A'],
  ]) assert.equal(terminalInput(input), expected, JSON.stringify(input));
  assert.equal(terminalInput('\x1b[A', { applicationCursorKeysMode: true }), '\x1bOA');
  assert.equal(terminalInput('\x1b[47;5u'), '\x1f'); // Kitty Ctrl+/ → legacy Ctrl+/ (= Ctrl+_), e.g. fzf toggle-preview
  assert.equal(terminalInput('\x1b[200~pasted\x1b[201~'), 'pasted');
  assert.equal(terminalInput('\x1b[200~pasted\x1b[201~', { bracketedPasteMode: true }), '\x1b[200~pasted\x1b[201~');
});

test('screen rendering preserves styles, wide characters and cursor; never forwards child OSC', async () => {
  const terminal = new xterm.Terminal({ cols: 20, rows: 3, allowProposedApi: true, logLevel: 'off' });
  try {
    await write(terminal, '\x1b[31m한글\x1b[0m hi\x1b]52;c;c2VjcmV0\x07\x1b[2;3H');
    const lines = screenLines(terminal, { focused: true, cursorVisible: true, cursorMarker: '<cursor>', fakeCursor: ui.renderFakeCursor });
    assert.match(lines[0], /한글/);
    assert.match(lines[0], /38;5;1/);
    assert.match(lines[1], /<cursor><fake> <\/fake>/);
    assert.doesNotMatch(lines.join('\n'), /52;c|c2VjcmV0/);
  } finally { terminal.dispose(); }
});

test('pane scrollback: scroll back, keep the place while output comes, no cursor there, back to the bottom', async () => {
  let renders = 0;
  const pane = new TerminalPane({ getCwd: () => process.cwd(), requestRender: () => { renders++; } });
  try {
    pane.resize(20, 3);
    await write(pane.terminal, Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\r\n'));
    const text = () => pane.lines(false, ui).map(l => l.replace(/\x1b\[[0-9;]*m/g, '').trimEnd());
    assert.equal(pane.scrolledBack, 0);
    assert.deepEqual(text().slice(0, 2), ['line 7', 'line 8']);
    pane.scrollBy(-4);
    assert.equal(pane.scrolledBack, 4);
    assert.deepEqual(text(), ['line 3', 'line 4', 'line 5']);
    assert.ok(!pane.lines(true, ui).join('').includes('<cursor>'), 'no cursor while scrolled back');
    await write(pane.terminal, '\r\nline 10');
    assert.deepEqual(text(), ['line 3', 'line 4', 'line 5'], 'new output keeps a scrolled-back view');
    pane.scrollToBottom();
    assert.equal(pane.scrolledBack, 0);
    assert.deepEqual(text(), ['line 8', 'line 9', 'line 10']);
    assert.ok(renders > 0);
  } finally { pane.dispose(); }
});

test('overlay wheel as mouse reports: only to programs that track the mouse, under the pointer, in their encoding', async () => {
  const view = makeView();
  view.render(90); // single layout: 88 × 25 cells inside the frame
  const sent: Record<string, string[]> = { main: [], left: [], right: [] };
  const fake = (name: string) => { view.pane(name).child = { write: (d: string | Buffer) => { sent[name]!.push(typeof d === 'string' ? d : d.toString('latin1')); }, resize() {}, kill() {} } as unknown as TerminalPane['child']; };
  const wheel = (x: number, y: number, wheelDelta = 1) => view.handleMouse({ type: 'wheel', button: 'none', x, y, screenX: x, screenY: y, width: 90, height: 27, shift: false, alt: false, ctrl: false, wheelDelta });
  try {
    view.focused = true; fake('main');
    view.wheelKeys = () => 'K';
    wheel(10, 5);
    assert.deepEqual(sent.main, ['K'], 'no tracking: the flow\'s keys');
    await write(view.terminal, '\x1b[?1000h');
    wheel(10, 5); wheel(10, 0); wheel(89, 5); // inside, then title row and right border: nothing
    assert.deepEqual(sent.main, ['K', '\x1b[Ma*%'], 'legacy encoding (button 65: down) at the pane cell (10, 5); nothing on the frame');
    await write(view.terminal, '\x1b[?1006h');
    wheel(88, 25, -2);
    assert.equal(sent.main!.at(-1), '\x1b[<64;88;25M'.repeat(2), 'SGR, up, steps repeated');
    await write(view.terminal, '\x1b[?1000l');
    wheel(10, 5);
    assert.equal(sent.main!.at(-1), 'K', 'tracking off again');

    view.setLayout('split', 'left'); fake('left'); fake('right');
    view.render(90); // left 34 columns, divider at x 35, right from x 36
    await write(view.pane('right').terminal, '\x1b[?1002h\x1b[?1006h');
    wheel(40, 3); wheel(35, 3);
    wheel(5, 3);
    assert.deepEqual(sent.right, ['\x1b[<65;5;3M'], 'reports go to the pane under the pointer, not the active one; none from the divider');
    assert.deepEqual(sent.left, ['K', 'K'], 'the active left pane does not track: divider and left wheel become its keys');
  } finally { for (const name of ['main', 'left', 'right']) view.pane(name).child = null; view.dispose(); }
});

test('pane frames: chunks of one frame render once; a synchronized update shows the previous frame until it ends or times out', async () => {
  let renders = 0;
  const pane = new TerminalPane({ getCwd: () => process.cwd(), requestRender: () => { renders++; } });
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  const text = () => pane.lines(false, ui).map(l => l.replace(/\x1b\[[0-9;]*m/g, '').trimEnd()).join('|');
  try {
    pane.resize(10, 2);
    for (const chunk of ['\x1b[H', 'a', 'b', 'c']) await write(pane.terminal, chunk);
    assert.equal(renders, 0, 'not while chunks keep coming');
    await sleep(SETTLE_MAX_MS + 10);
    assert.equal(renders, 1, 'one render for the frame');
    assert.equal(text(), 'abc|');
    await write(pane.terminal, '\x1b[?2026h\x1b[Hxy');
    assert.equal(text(), 'abc|', 'half-written frame hidden');
    await sleep(SETTLE_MAX_MS + 10);
    assert.equal(renders, 1, 'no render inside the update');
    await write(pane.terminal, 'z\x1b[?2026l');
    assert.equal(text(), 'xyz|');
    await sleep(SETTLE_MAX_MS + 10);
    assert.equal(renders, 2);
    await write(pane.terminal, '\x1b[?2026h\x1b[H1'); // never closed
    assert.equal(text(), 'xyz|');
    await sleep(SYNC_TIMEOUT_MS + 20);
    assert.equal(text(), '1yz|', 'drawn after the timeout');
    assert.equal(renders, 3);
  } finally { pane.dispose(); }
});

test('legacy X10 wheel report: single bytes up to column 223, written as latin1 rather than UTF-8', async () => {
  const tui = { terminal: { columns: 240, rows: 32 }, requestRender() {} };
  const view = new TerminalOverlay({ tui, theme, ui, cwd: process.cwd() });
  const bytes: Buffer[] = [];
  view.panes.main!.child = { write: (d: string | Buffer) => { bytes.push(Buffer.isBuffer(d) ? d : Buffer.from(d)); }, resize() {}, kill() {} } as unknown as TerminalPane['child'];
  try {
    view.focused = true; view.render(230);
    await write(view.terminal, '\x1b[?1000h');
    view.handleMouse({ type: 'wheel', button: 'none', x: 200, y: 5, screenX: 200, screenY: 5, width: 230, height: 27, shift: false, alt: false, ctrl: false, wheelDelta: 1 });
    assert.deepEqual([...bytes[0]!], [0x1b, 0x5b, 0x4d, 32 + 65, 32 + 200, 32 + 5]);
  } finally { view.panes.main!.child = null; view.dispose(); }
});

test('held update: an early timer waits again; a scroll or an undrawn pane shows the screen as it is', async () => {
  let renders = 0;
  const pane = new TerminalPane({ getCwd: () => process.cwd(), requestRender: () => { renders++; } });
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  const text = () => pane.lines(false, ui).map(l => l.replace(/\x1b\[[0-9;]*m/g, '').trimEnd()).join('|');
  try {
    pane.resize(10, 2);
    await write(pane.terminal, 'one\r\ntwo\r\nthree');
    assert.equal(text(), 'two|three');
    await write(pane.terminal, '\x1b[?2026h\r\nfour');
    assert.equal(text(), 'two|three', 'held');
    pane.scrollBy(-1);
    assert.equal(text(), 'two|three', 'scrolled back one line: drawn from the screen, which now has four below');
    pane.scrollBy(-1);
    assert.equal(text(), 'one|two', 'a scroll is a new view, not the held frame');
    // A timer firing before the timeout (Node timers can be ~1 ms early) must not end in a stale frame.
    renders = 0;
    pane.syncSince = performance.now() - SYNC_TIMEOUT_MS + 5;
    pane.schedule(0);
    await sleep(30);
    assert.equal(renders, 1, 'rendered once the timeout really passed');
    pane.scrollToBottom();
    assert.equal(text(), 'three|four');
    // A pane nobody drew for a while drops its old frame when an update begins.
    await write(pane.terminal, '\x1b[?2026l\r\nfive');
    pane.lastDraw = { ...pane.lastDraw!, at: performance.now() - LIVE_DRAW_MS - 1 };
    await write(pane.terminal, '\x1b[?2026h\r\nsix');
    assert.equal(text(), 'five|six', 'no minutes-old frame');
  } finally { pane.dispose(); }
});

test('PTY run, resize, alternate screen, parser replies and disposal', { timeout: 12_000 }, async t => {
  const view = makeView();
  t.after(() => view.dispose());
  view.render(72);
  assert.equal(view.terminal.cols, 70);
  const run = view.run('/bin/sh', ['-c', 'printf "\\033[?1049hhello\\033[6n"; read reply; printf "\\033[?1049l"']);
  await waitFor(() => plain(view.terminal).includes('hello'));
  assert.equal(view.terminal.buffer.active.type, 'alternate');
  view.tui.terminal.rows = 24;
  view.render(60);
  assert.equal(view.terminal.cols, 58);
  assert.equal(view.terminal.rows, 18);
  view.handleInput('\r');
  assert.equal((await run).exitCode, 0);
  assert.equal(view.terminal.buffer.active.type, 'normal');
  const running = view.run('/bin/sh', ['-c', 'sleep 60']);
  view.dispose();
  assert.equal((await running).exitCode, -1);
  assert.equal(view.child, null);
  view.dispose();
});

test('overlay wheel: nothing by default or unfocused; mapped keys go to the active program, capped; no focus change', () => {
  const view = makeView();
  const sent: string[] = [];
  view.panes.main!.child = { write: (data: string | Buffer) => { sent.push(typeof data === 'string' ? data : data.toString('latin1')); } } as unknown as TerminalPane['child'];
  const wheel = (wheelDelta: number) => view.handleMouse({ type: 'wheel', button: 'none', x: 3, y: 3, screenX: 3, screenY: 3, width: 100, height: 20, shift: false, alt: false, ctrl: false, wheelDelta });
  try {
    view.focused = true;
    assert.deepEqual(wheel(1), { handled: true, render: false });
    assert.deepEqual(sent, [], 'no mapping: the wheel does nothing');
    view.wheelKeys = direction => (direction < 0 ? 'U' : 'D');
    wheel(2); wheel(-1); wheel(-40);
    assert.deepEqual(sent, ['DD', 'U', 'UUUUU']);
    view.focused = false; wheel(1);
    assert.equal(sent.length, 3, 'a covering dialog keeps the wheel away');
    assert.deepEqual(view.handleMouse({ type: 'click', button: 'left', x: 3, y: 3, screenX: 3, screenY: 3, width: 100, height: 20, shift: false, alt: false, ctrl: false, clickCount: 1 }),
      { handled: true, focus: true, render: false });
  } finally { view.panes.main!.child = null; view.dispose(); }
  // Pi may still route a pointer move to a just-closed overlay (stale hit-test): it must not take focus back.
  assert.equal(view.handleMouse({ type: 'move', button: 'none', x: 3, y: 3, screenX: 3, screenY: 3, width: 100, height: 20, shift: false, alt: false, ctrl: false }), undefined);
});

test('overlay key names: press only, legacy and Kitty forms, Caps/Num Lock ignored', async () => {
  const { keyName } = await import('#lib/terminal-input.ts');
  const cases: Array<[string, string | null]> = [['\r', 'enter'], ['\x1b[13u', 'enter'], ['\x1b[13;65u', 'enter'], ['\x1b', 'escape'], ['\x1b[27u', 'escape'],
    ['\t', 'tab'], ['\x1b[9u', 'tab'], ['\x1b[Z', 'shift+tab'], ['\x1b[9;2u', 'shift+tab'], ['\x03', 'ctrl+c'], ['\x1b[99;5u', 'ctrl+c'],
    ['\x1b[13;1:3u', null], ['\x1b[27;1:3u', null], ['a', null], ['\x1b[13;3u', null]];
  for (const [input, name] of cases) assert.equal(keyName(input), name, JSON.stringify(input));
  // Caps Lock (64) must not make ordinary keys disappear.
  assert.equal(terminalInput('\x1b[97;65u'), 'a');
  assert.equal(terminalInput('\x1b[99;69u'), '\x03');
});
