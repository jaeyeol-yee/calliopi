// Offline end-to-end check of ask_user in Pi's real TUI: a scripted model (test/faux.ts) calls
// ask_user, the screen is read through a headless terminal, keys are sent, and the answer the model
// got is checked. No model is called.
//   node scripts/smoke.ts            (PI_BINARY=/path/to/pi to choose the Pi)
import pty, { type IPty } from 'node-pty';
import xterm from '@xterm/headless';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DASH = '<row><col flex="1" title="Nav"><list><item>Home</item><item>Reports</item><item>Settings</item></list></col><col flex="3"><text style="title">Active users 1,284</text><row><col title="Signups"><text>312</text></col><col title="Churn"><text>2.1%</text></col></row></col></row>';
const TABS = '<col><row><button>Home</button><button>Reports</button></row><placeholder>line chart</placeholder></col>';
const request = { questions: [
  { id: 'layout', title: 'Layout', prompt: '대시보드 레이아웃을 어떻게 할까요?', choice: 'one', options: [{ id: 'a', label: 'Sidebar', preview: DASH }, { id: 'b', label: 'Top tabs', preview: TABS }] },
  { id: 'data', title: 'Data', prompt: 'Which metrics?', choice: 'many', allowText: false, options: [{ id: 'u', label: 'Users' }, { id: 'r', label: 'Revenue' }] },
] };

async function run(cols: number, keys: { send: string; until: (s: string) => boolean; label: string }[], expect: (result: any) => void) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-smoke-'));
  const script = path.join(cwd, 'faux.json');
  fs.writeFileSync(script, JSON.stringify([{ tool: 'ask_user', args: request }, { text: 'Thanks, noted.' }]));
  const sessions = path.join(cwd, 'sessions');
  const term = new xterm.Terminal({ cols, rows: 45, allowProposedApi: true, scrollback: 2000, logLevel: 'off' });
  const screen = () => Array.from({ length: term.rows }, (_, y) => term.buffer.active.getLine(term.buffer.active.viewportY + y)?.translateToString(true) || '').join('\n');
  const wait = async (pred: (s: string) => boolean, label: string) => {
    const start = Date.now();
    while (!pred(screen())) { if (Date.now() - start > 15_000) throw new Error(`${cols} cols: ${label}\n${screen()}`); await sleep(40); }
  };
  let child: IPty | undefined;
  try {
    child = pty.spawn(process.env.PI_BINARY || 'pi', [
      '--offline', '--session-dir', sessions, '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-context-files', '--no-mcp', '--no-approve',
      '-e', path.join(root, 'extensions', 'ask.ts'), '-e', path.join(root, 'test', 'faux.ts'), '--model', 'faux/eval',
    ], { cwd, cols, rows: 45, env: { ...process.env, TERM: 'xterm-256color', PLUGSMITH_FAUX: script, CALLIOPI_AGENT_DIR: '' } });
    child.onData((d) => term.write(d));
    await wait((s) => s.includes('(faux) eval') && !s.includes('Startup is still in progress'), 'Pi startup');
    child.write('pick a layout');
    await wait((s) => s.includes('pick a layout'), 'prompt typed');
    child.write('\r');
    for (const k of keys) {
      await wait(k.until, k.label);
      if (process.env.SMOKE_SHOW) console.log(`--- ${cols} cols: ${k.label}\n${screen().replace(/\s+$/gm, '').replace(/^\n+|\n+$/g, '')}`);
      child.write(k.send);
    }
    await wait((s) => s.includes('Thanks, noted.'), 'model got the answer');
    const file = fs.readdirSync(sessions, { recursive: true }).map(String).find((f) => f.endsWith('.jsonl'));
    const lines = fs.readFileSync(path.join(sessions, file!), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const tool = lines.find((l) => l.message?.role === 'toolResult' && l.message?.toolName === 'ask_user');
    expect(JSON.parse(tool.message.content[0].text));
    console.log(`${cols} cols: OK`);
  } finally {
    child?.kill();
    term.dispose();
  }
}

const has = (...words: string[]) => (s: string) => words.every((w) => s.includes(w));

// Wide: preview beside the options; second option, ctrl+o and back, a comment, two metrics, submit.
await run(120, [
  { label: 'question screen with the preview beside', until: has('대시보드 레이아웃', '1. Sidebar', '┌ Sidebar', '┌ Nav', 'Signups'), send: '\x1b[B' },
  { label: 'second option previewed', until: has('┌ Top tabs', 'line chart'), send: '\x0f' },
  { label: 'ctrl+o: preview alone', until: (s) => s.includes('Esc/ctrl+o back') && !s.includes('1. Sidebar'), send: '\x1b' },
  { label: 'back to the options', until: has('1. Sidebar', '> 2. Top tabs'), send: 'c' },
  { label: 'comment editor', until: has('Comment on "Layout"'), send: '차트는 막대그래프로' },
  { label: 'comment typed', until: has('차트는 막대그래프로'), send: '\r' },
  { label: 'comment shown, still on the question', until: has('💬 차트는 막대그래프로', '> 2. Top tabs'), send: '\r' },
  { label: 'Data tab', until: has('Which metrics?', '[ ] Users'), send: ' ' },
  { label: 'Users picked', until: has('[x] Users'), send: '\x1b[B ' },
  { label: 'Revenue picked', until: has('[x] Revenue'), send: '\r' },
  { label: 'review', until: has('Review your answers', 'Layout: Top tabs', '💬 차트는 막대그래프로', 'Data: Users, Revenue'), send: '\r' },
], (r) => {
  if (JSON.stringify(r) !== JSON.stringify({ status: 'answered', answers: { layout: { options: ['b'], comment: '차트는 막대그래프로' }, data: { options: ['u', 'r'] } } })) throw new Error(`unexpected result ${JSON.stringify(r)}`);
});

// Narrow: preview below; type an answer instead of choosing; then Esc on the second tab cancels.
await run(70, [
  { label: 'question screen with the preview below', until: (s) => s.includes('3. Type an answer') && s.indexOf('┌ Sidebar') > s.indexOf('3. Type an answer'), send: '\x1b[B\x1b[B\r' },
  { label: 'editor open', until: has('Your answer:'), send: '둘 다 아님\r' },
  { label: 'Data tab', until: has('Which metrics?'), send: '\x1b' },
], (r) => {
  if (r.status !== 'cancelled') throw new Error(`unexpected result ${JSON.stringify(r)}`);
});
process.exit(0);
