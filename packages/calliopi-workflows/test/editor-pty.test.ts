import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Terminal } from '@xterm/headless';
import { TerminalOverlay, type OverlayUi } from '@calliopi/ui/terminal-overlay';
import { editOneFile, VIM_ARGS } from '#lib/editor-flow.ts';

const ui: OverlayUi = { CURSOR_MARKER: '<cursor>', renderFakeCursor: text => `<fake>${text}</fake>`, truncateToWidth: (s, n, _ellipsis, pad) => s.slice(0, n).padEnd(pad ? n : 0) };
const theme = { fg: (_name: string, text: string) => text };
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

test('real fzf → real Vim → diff, entirely through the overlay PTY', { timeout: 20_000 }, async t => {
  if (['rg', 'fzf', 'vim'].some(command => spawnSync('/bin/sh', ['-c', 'command -v "$1"', 'sh', command]).status !== 0)) return t.skip('rg/fzf/vim required');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'calliopi-pty-test-'));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'calliopi-picker-test-'));
  const file = "한글 ' spaces.txt";
  fs.writeFileSync(path.join(cwd, file), 'before\n');
  const view = makeView();
  view.cwd = cwd;
  view.focused = true;
  view.render(90);
  t.after(() => { view.dispose(); fs.rmSync(cwd, { recursive: true, force: true }); fs.rmSync(directory, { recursive: true, force: true }); });
  const result = await editOneFile({ cwd, candidates: [file], directory, run: async (command, args, env) => {
    const running = view.run(command, args, env);
    if (command === '/bin/sh') {
      await waitFor(() => plain(view.terminal).includes('File >') && plain(view.terminal).includes('spaces.txt'));
      view.handleInput('\x1b[13u'); // outer terminal's Kitty Enter
    } else {
      await waitFor(() => plain(view.terminal).includes('before'));
      view.handleInput('gg0Cafter\x1b:wq\r');
    }
    return running;
  } });
  if (result === null || result.content === null) throw new Error('expected an edit');
  assert.equal(result.exitCode, 0);
  assert.equal(fs.readFileSync(path.join(cwd, file), 'utf8'), 'after\n');
  assert.match(result.content, /-before/);
  assert.match(result.content, /\+after/);
});

test('Vim: the wheel scrolls the window under the pointer, in normal and insert mode, without editing', { timeout: 20_000 }, async t => {
  if (spawnSync('/bin/sh', ['-c', 'command -v vim']).status !== 0) return t.skip('vim required');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'calliopi-vim-wheel-'));
  const file = path.join(cwd, 'long.txt');
  const text = Array.from({ length: 300 }, (_, i) => `row-${i + 1}`).join('\n') + '\n';
  fs.writeFileSync(file, text);
  const view = makeView();
  view.cwd = cwd;
  view.focused = true;
  view.render(90);
  t.after(() => { view.dispose(); fs.rmSync(cwd, { recursive: true, force: true }); });
  const top = () => Number(/row-(\d+)/.exec(plain(view.terminal))?.[1] ?? -1);
  const wheel = (wheelDelta: number) => view.handleMouse({ type: 'wheel', button: 'none', x: 10, y: 5, screenX: 10, screenY: 5, width: 90, height: 27, shift: false, alt: false, ctrl: false, wheelDelta });
  // -N -u NONE: no vimrc and no defaults.vim, so 'mouse' starts empty as with a mouse-less vimrc.
  const running = view.run('vim', ['-N', '-u', 'NONE', '-i', 'NONE', ...VIM_ARGS, '--', file]);
  await waitFor(() => top() === 1 && view.terminal.modes.mouseTrackingMode !== 'none');
  wheel(1); wheel(1);
  await waitFor(() => top() > 1);
  const scrolled = top();
  view.handleInput('i');
  wheel(1);
  await waitFor(() => top() > scrolled);
  view.handleInput('\x1b');
  wheel(-100);
  await waitFor(() => top() < scrolled);
  view.handleInput(':q\r'); // :q, not :q!: Vim refuses to quit a modified buffer
  assert.equal((await running).exitCode, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
});
