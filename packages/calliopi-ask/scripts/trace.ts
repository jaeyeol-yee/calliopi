// A real session with a real model (paid): Pi's TUI in a pty with only ask_user added to the built-in
// tools, a request that never mentions asking or the tool, and a scripted user who answers whatever
// screen appears (second option where there is one, a comment on the first question, the first
// options of "many" questions). Prints whether and when the model asked, what it asked, what it
// got, and what it said next; keeps the session file.
//   node scripts/trace.ts --model anthropic/claude-sonnet-5-5 [--prompt "..."] [--out dir]
import pty, { type IPty } from 'node-pty';
import xterm from '@xterm/headless';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]!.replace(/^--/, ''), process.argv[i + 1] ?? '');
const model = args.get('model') ?? 'anthropic/claude-sonnet-5-5';
const prompt = args.get('prompt') ?? '관리자 대시보드 첫 화면을 만들자. 레이아웃이랑 첫 화면에 둘 지표는 내가 고를게.';
const out = args.get('out') ?? fs.mkdtempSync(path.join(os.tmpdir(), 'ask-trace-'));
const root = path.join(import.meta.dirname, '..');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const cwd = path.join(out, 'project');
const sessions = path.join(out, 'sessions');
fs.mkdirSync(cwd, { recursive: true });
fs.writeFileSync(path.join(cwd, 'README.md'), '# admin\n\nAn admin web app (React). The dashboard is not built yet.\n');
const cols = 140, rows = 50;
const term = new xterm.Terminal({ cols, rows, allowProposedApi: true, scrollback: 5000, logLevel: 'off' });
const screen = () => Array.from({ length: term.rows }, (_, y) => term.buffer.active.getLine(term.buffer.active.viewportY + y)?.translateToString(true) || '').join('\n');
const session = () => {
  const f = fs.existsSync(sessions) ? fs.readdirSync(sessions, { recursive: true }).map(String).find((x) => x.endsWith('.jsonl')) : undefined;
  return f ? fs.readFileSync(path.join(sessions, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
};

let child: IPty | undefined;
const shots: string[] = [];
try {
  child = pty.spawn(process.env.PI_BINARY || 'pi', [
    '--session-dir', sessions, '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-context-files', '--no-mcp', '--no-approve',
    '-e', path.join(root, 'extensions', 'ask.ts'), '--model', model,
  ], { cwd, cols, rows, env: { ...process.env, TERM: 'xterm-256color', CALLIOPI_AGENT_DIR: '' } });
  child.onData((d) => term.write(d));
  const until = async (pred: () => boolean, label: string, ms = 60_000) => {
    const t = Date.now();
    while (!pred()) { if (Date.now() - t > ms) throw new Error(`${label}\n${screen()}`); await sleep(100); }
  };
  await until(() => !screen().includes('Startup is still in progress') && screen().includes(model.split('/')[1]!), 'Pi startup');
  child.write(prompt);
  await until(() => screen().includes(prompt.slice(0, 10)), 'prompt typed');
  child.write('\r');
  const started = Date.now();
  let commented = false;
  // Answer screens until the model ends its turn after the last ask_user (or without asking).
  for (;;) {
    if (Date.now() - started > 6 * 60_000) throw new Error('timed out');
    const s = screen();
    const msgs = session();
    const last = msgs.filter((m) => m.type === 'message').at(-1)?.message;
    const asked = msgs.some((m) => m.message?.role === 'toolResult' && m.message.toolName === 'ask_user');
    if (last?.role === 'assistant' && last.stopReason === 'stop' && !s.includes('↑↓ move') && !s.includes('Review your answers')) break;
    if (s.includes('Review your answers')) { shots.push(s); child.write('\r'); await sleep(1500); continue; }
    if (s.includes('Comment on')) { child.write('모바일에서도 보기 좋게\r'); await sleep(1200); continue; }
    if (s.includes('↑↓ move') && s.includes('Enter choose')) {
      shots.push(s);
      if (!commented) { commented = true; child.write('\x1b[B'); await sleep(600); child.write('c'); await sleep(800); continue; }
      child.write('\r'); await sleep(1200); continue;
    }
    if (s.includes('↑↓ move') && s.includes('Space toggle')) { shots.push(s); child.write(' '); await sleep(400); child.write('\r'); await sleep(1200); continue; }
    void asked;
    await sleep(500);
  }
  const msgs = session().filter((m) => m.type === 'message').map((m) => m.message);
  const calls = msgs.flatMap((m, i) => (m.role === 'assistant' ? (m.content ?? []).filter((b: any) => b.type === 'toolCall').map((b: any) => ({ i, name: b.name, args: b.arguments })) : []));
  const results = msgs.filter((m) => m.role === 'toolResult' && m.toolName === 'ask_user').map((m) => m.content?.[0]?.text);
  const cost = msgs.reduce((a, m) => a + (m.usage?.cost?.total ?? 0), 0);
  const report = {
    model, prompt, seconds: Math.round((Date.now() - started) / 1000), cost,
    toolCalls: calls.map((c) => c.name),
    askedBeforeOtherTools: calls.findIndex((c) => c.name === 'ask_user') === 0,
    ask: calls.filter((c) => c.name === 'ask_user').map((c) => c.args),
    results: results.map((r) => JSON.parse(r)),
    finalText: (msgs.filter((m) => m.role === 'assistant').at(-1)?.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('').slice(0, 1500),
  };
  fs.writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'screens.txt'), shots.map((s) => s.replace(/[ \t]+$/gm, '')).join('\n\n====\n\n'));
  console.log(JSON.stringify(report, null, 2));
  console.log(`\nrecords: ${out}`);
} finally {
  child?.kill();
  term.dispose();
}
process.exit(0);
