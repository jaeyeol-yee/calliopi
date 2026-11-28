// Compare preview formats across models: for each model × format × task × rep, run pi -p in json mode
// with only ask_user available, then grade the calls deterministically.
//
//   node bench/run.ts --models anthropic/claude-sonnet-5-5,openai/gpt-6.1-terra --formats xml,json \
//     --runs 3 [--tasks dashboard,login] [--thinking low] [--jobs 4] [--out dir] [--budget 5]
//
// Records (one JSON line per run) and a summary go to --out (default /tmp/calliopi-ask-bench/<time>).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readRequest, type PreviewFormat } from '#lib/request.ts';
import { skeleton, texts } from '#lib/layout/tree.ts';
import { TASKS, prompt, type Task } from '#bench/tasks.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]!.replace(/^--/, ''), process.argv[i + 1] ?? '');
const list = (k: string, d: string) => (args.get(k) ?? d).split(',').map((s) => s.trim()).filter(Boolean);
const models = list('models', 'anthropic/claude-sonnet-5-5,anthropic/claude-opus-5-5,openai/gpt-6.1-terra,openai/gpt-6.2-sol');
const formats = list('formats', 'xml,json') as PreviewFormat[];
const tasks = TASKS.filter((t) => !args.has('tasks') || list('tasks', '').includes(t.id));
const runs = Number(args.get('runs') ?? 3);
const thinking = args.get('thinking') ?? 'low';
const jobs = Number(args.get('jobs') ?? 4);
const budget = Number(args.get('budget') ?? 10);
const out = args.get('out') ?? path.join(os.tmpdir(), 'calliopi-ask-bench', new Date().toISOString().replace(/[:.]/g, '-'));
const extra = args.get('extension');
const EXT = path.join(import.meta.dirname, 'extension.ts');
fs.mkdirSync(out, { recursive: true });

export type Call = { args: unknown; valid: boolean; problems: number; result?: string };
export type Record = {
  model: string; format: PreviewFormat; task: string; rep: number; ms: number; exit: number | null; timedOut: boolean;
  calls: Call[]; firstValid: boolean; valid: boolean;
  /** For the last valid call: does each option's preview match the expected structure / contain the words? */
  structure: boolean; words: boolean; perOption: { id: string; got?: string; want: string; structure: boolean; missing: string[] }[];
  cost: number; turns: number; error?: string;
};

function run(cmd: string, argv: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ status: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (d: string) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d: string) => { stderr += d; });
    const t = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); }, timeoutMs);
    child.on('close', (status) => { clearTimeout(t); resolve({ status, stdout, stderr, timedOut }); });
  });
}

export function grade(task: Task, format: PreviewFormat, events: any[]): Omit<Record, 'model' | 'format' | 'task' | 'rep' | 'ms' | 'exit' | 'timedOut'> {
  const calls: Call[] = [];
  let cost = 0, turns = 0, error: string | undefined;
  for (const e of events) {
    if (e.type === 'tool_execution_start' && e.toolName === 'ask_user') {
      const r = readRequest(e.args, format);
      calls.push({ args: e.args, valid: !r.problems.length, problems: r.problems.length });
    }
    if (e.type === 'tool_execution_end' && e.toolName === 'ask_user' && calls.length) calls.at(-1)!.result = e.result?.content?.[0]?.text?.slice(0, 2000);
    if (e.type === 'turn_end') turns++;
    if (e.type === 'message_end' && e.message?.role === 'assistant') {
      cost += e.message.usage?.cost?.total ?? 0;
      if (e.message.stopReason === 'error') error = e.message.errorMessage ?? 'error';
    }
  }
  const last = [...calls].reverse().find((c) => c.valid);
  const perOption = task.options.map((want) => {
    if (!last) return { id: want.id, want: want.skeleton, structure: false, missing: want.words };
    const q = readRequest(last.args, format).questions!.find((x) => x.id === 'layout') ?? readRequest(last.args, format).questions![0]!;
    const opt = q.options.find((o) => o.id === want.id);
    const tree = opt?.preview;
    const got = tree ? skeleton(tree) : undefined;
    const all = tree ? texts(tree).join('\n').toLowerCase() : '';
    return { id: want.id, got, want: want.skeleton, structure: got === want.skeleton, missing: want.words.filter((w) => !all.includes(w.toLowerCase())) };
  });
  return {
    calls, firstValid: calls[0]?.valid ?? false, valid: Boolean(last),
    structure: Boolean(last) && perOption.every((o) => o.structure), words: Boolean(last) && perOption.every((o) => !o.missing.length),
    perOption, cost, turns, ...(error ? { error } : {}),
  };
}

const parse = (s: string) => s.split('\n').flatMap((l) => { try { return l.startsWith('{') ? [JSON.parse(l)] : []; } catch { return []; } });

async function main() {
  const plan = models.flatMap((model) => formats.flatMap((format) => tasks.flatMap((task) => Array.from({ length: runs }, (_, rep) => ({ model, format, task, rep })))));
  console.log(`${plan.length} runs → ${out}`);
  const recordsFile = path.join(out, 'records.jsonl');
  let spent = 0, next = 0, done = 0;
  const perProvider = new Map<string, number>();
  const provider = (m: string) => m.split('/')[0]!;
  const worker = async () => {
    for (;;) {
      if (spent >= budget) return;
      const i = next++;
      const job = plan[i];
      if (!job) return;
      while ((perProvider.get(provider(job.model)) ?? 0) >= Math.ceil(jobs / 2)) await new Promise((r) => setTimeout(r, 200));
      perProvider.set(provider(job.model), (perProvider.get(provider(job.model)) ?? 0) + 1);
      const started = Date.now();
      const env: NodeJS.ProcessEnv = { ...process.env, ASK_FORMAT: job.format, PI_OFFLINE: '1' };
      delete env.CALLIOPI_AGENT_DIR;
      const argv = ['-p', '--mode', 'json', '--no-session', '--no-extensions', '--no-skills', '--no-context-files', '--no-prompt-templates', '--no-mcp', '--no-approve',
        '--tools', 'ask_user', '-e', EXT, ...(extra ? ['-e', extra] : []), '--model', job.model, '--thinking', thinking, prompt(job.task)];
      const r = await run('pi', argv, env, 5 * 60_000);
      perProvider.set(provider(job.model), perProvider.get(provider(job.model))! - 1);
      const rec: Record = { model: job.model, format: job.format, task: job.task.id, rep: job.rep, ms: Date.now() - started, exit: r.status, timedOut: r.timedOut, ...grade(job.task, job.format, parse(r.stdout)) };
      if (!rec.calls.length && !rec.error && r.status !== 0) rec.error = r.stderr.trim().split('\n').at(-1);
      spent += rec.cost;
      fs.appendFileSync(recordsFile, `${JSON.stringify(rec)}\n`);
      done++;
      process.stdout.write(`\r${done}/${plan.length}  $${spent.toFixed(3)}   `);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  console.log();
  const records = fs.readFileSync(recordsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record);
  fs.writeFileSync(path.join(out, 'summary.md'), summarize(records));
  console.log(summarize(records));
  if (spent >= budget) console.log(`stopped at the budget ($${budget})`);
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)]! : 0; };
const pct = (n: number, d: number) => d ? `${Math.round((100 * n) / d)}%` : '-';

export function summarize(records: Record[]): string {
  const rows = new Map<string, Record[]>();
  for (const r of records) { const k = `${r.model}|${r.format}`; rows.set(k, [...(rows.get(k) ?? []), r]); }
  const lines = [
    '| model | format | n | called | valid 1st | valid (≤3) | structure | words | errors | median calls | median s | cost |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const [k, rs] of [...rows].sort()) {
    const [model, format] = k.split('|');
    lines.push(`| ${model} | ${format} | ${rs.length} | ${pct(rs.filter((r) => r.calls.length).length, rs.length)} | ${pct(rs.filter((r) => r.firstValid).length, rs.length)} | ${pct(rs.filter((r) => r.valid).length, rs.length)} | ${pct(rs.filter((r) => r.structure).length, rs.length)} | ${pct(rs.filter((r) => r.words).length, rs.length)} | ${rs.filter((r) => r.error).length} | ${median(rs.map((r) => r.calls.length))} | ${(median(rs.map((r) => r.ms)) / 1000).toFixed(0)} | $${rs.reduce((a, r) => a + r.cost, 0).toFixed(3)} |`);
  }
  const misses = new Map<string, number>();
  for (const r of records) for (const o of r.perOption) if (r.valid && !o.structure) { const k = `${r.format} ${r.task}/${o.id}`; misses.set(k, (misses.get(k) ?? 0) + 1); }
  if (misses.size) lines.push('', 'Structure misses (valid requests whose preview differs from the description):', ...[...misses].sort((a, b) => b[1] - a[1]).map(([k, n]) => `- ${k}: ${n}`));
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) await main();
