// Offline check against an installed Pi (fullscreen TUI, headless terminal): with Calliopi's UI
// overrides loaded, the footer slot is drawn and a mouse drag past the top edge still scrolls the
// transcript and selects across it. A visible overlay (the old footer slot) broke both.
//   node scripts/selection-smoke.ts            PI_BINARY=/path/to/pi to choose the Pi
import pty from 'node-pty';
import xterm from '@xterm/headless';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-sel-'));
const agent = path.join(tmp, 'agent'); fs.mkdirSync(agent);
fs.writeFileSync(path.join(agent, 'settings.json'), JSON.stringify({ quietStartup: true }));
// A scripted model with a reply long enough to scroll.
const faux = path.join(tmp, 'faux.ts');
const reply = Array.from({ length: 80 }, (_, i) => `line ${String(i + 1).padStart(2, '0')} lorem ipsum dolor sit amet`).join('\\n');
fs.writeFileSync(faux, `import { fauxAssistantMessage, fauxProvider, fauxText } from '@earendil-works/pi-ai';
export default function (pi) { const f = fauxProvider({ provider: 'faux', models: [{ id: 'sel', name: 'sel', reasoning: false }] });
  f.setResponses([() => fauxAssistantMessage([fauxText("${reply}")], { stopReason: 'stop' })]); pi.registerProvider(f.provider); }\n`);
const cols = 100, rows = 30;
const term = new xterm.Terminal({ cols, rows, allowProposedApi: true, logLevel: 'off' });
const buf = () => term.buffer.active;
const screen = () => Array.from({ length: rows }, (_, y) => buf().getLine(buf().viewportY + y)?.translateToString(true) ?? '').join('\n');
const child = pty.spawn(process.env.PI_BINARY || 'pi', ['--offline', '--no-session', '--no-extensions', '--no-skills', '--no-context-files', '--no-prompt-templates', '--no-mcp', '--no-approve',
  '-e', faux, '-e', root, '-e', path.join(root, 'test', 'fixtures', 'slot-extension.ts'), '--model', 'faux/sel'],
  { cwd: tmp, cols, rows, env: { ...process.env, TERM: 'xterm-256color', PI_CODING_AGENT_DIR: agent } });
child.onData((d) => term.write(d));
const fail = (m: string) => { console.error(`${m}\n${screen()}`); child.kill(); process.exit(1); };
const wait = async (p: () => boolean, label: string) => { const t = Date.now(); while (!p()) { if (Date.now() - t > 20_000) fail(`timed out: ${label}`); await sleep(50); } };
await wait(() => screen().includes('sel') && !screen().includes('Startup is still'), 'startup');
await wait(() => / {2,}onto o\/r#4 open\s*$/m.test(screen()), 'footer slot on the first footer line');
child.write('show'); await sleep(300); child.write('\r');
await wait(() => screen().includes('line 80'), 'reply');
await sleep(400);
const sgr = (b: number, x: number, y: number, up = false) => `\x1b[<${b};${x + 1};${y + 1}${up ? 'm' : 'M'}`;
const top = () => screen().split('\n').find((l) => /line \d\d/.test(l));
const y = screen().split('\n').findIndex((l) => /line \d\d/.test(l)) + 4;
const before = top();
child.write(sgr(0, 5, y)); await sleep(80);
for (let i = 0; i < 15; i++) { child.write(sgr(32, 30, 0)); await sleep(60); }
await sleep(300);
const after = top();
child.write(sgr(0, 30, 0, true)); await sleep(200);
if (before === after) fail('dragging past the top edge did not scroll the transcript');
console.log(`selection auto-scroll: ${before?.trim()} → ${after?.trim()}; footer slot drawn: OK`);
child.kill();
process.exit(0);
