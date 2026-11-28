// plugsmith eval: run a Claude Code eval suite against the plugin in each client.
// Claude: handed to `claude plugin eval` unchanged. Pi, Codex, Cursor: plugsmith runs the cases,
// grades them with Claude's grader semantics and scoring, and writes Claude's JSON result shape.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { register, target, emit } from '#lib/cli.ts';
import { detect, type Client } from '#lib/clients/detect.ts';
import { readPlugin, nameFor, targets } from '#lib/model.ts';
import { evalDir, loadSuite, type Case } from '#lib/eval/suite.ts';
import { gradeRun, mean, type Verdict } from '#lib/eval/grade.ts';
import { runCase, pluginServers, type RunOpts } from '#lib/eval/run.ts';
import { piJudge } from '#lib/eval/judge.ts';
import type { Options } from '#lib/args.ts';
import type { Json } from '#lib/model.ts';

// Field names follow Claude's aggregate-result.json (schemaVersion 1) so the same scripts read both.
type ArmRun = { score: number; passed: boolean; turns: number; costUsd: number; durationSeconds: number; startedAt: string; error: string | null; aborted?: Json; graders: Verdict[] };
type CaseResult = { name: string; error?: string; notes: string[]; arms: { with: ArmRun[]; without?: ArmRun[] }; aggregates: { score: number; passRate: number; scoreWithout?: number; passRateWithout?: number; delta?: number; passed: boolean } };
export type ClientResult = { client: Client; schemaVersion: 1; startedAt: string; durationSeconds: number; costUsd: number; partial: boolean; partialReason?: string; cases: CaseResult[]; aggregates: { casesTotal: number; casesPassed: number; overallScore: number; overallPassRate: number; meanDelta?: number }; note?: string };

const flag = (o: Options, k: string) => typeof o.flags[k] === 'string' ? o.flags[k] as string : undefined;
/** Model names differ per client (sonnet, anthropic/claude-sonnet-5-5, gpt-…): --<client>-model wins over --model. */
const modelFor = (o: Options, c: Client) => flag(o, `${c}-model`) ?? flag(o, 'model');
const list = (o: Options, k: string) => (flag(o, k) ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** Unsupported or partly supported fields, said once per case. */
function caseNotes(c: Case, client: Client): string[] {
  const n: string[] = [];
  if (c.historyFile) n.push('history_file: Claude transcripts cannot be resumed in other clients; case skipped');
  if (c.addDirs.length) n.push('add_dirs: not granted outside Claude; files there are not readable');
  if (c.graders.some((g) => g.type === 'tool_used' && g.opts.tool === 'Skill')) n.push(client === 'pi' ? 'tool_used Skill: counted when the model reads skills/<name>/SKILL.md' : 'tool_used Skill: counted when the model reads skills/<name>/SKILL.md (clients that inject skills without a read never show it)');
  return n;
}

async function runClient(client: Exclude<Client, 'claude'>, cases: Case[], o: Options, opts: RunOpts, evalRoot: string): Promise<ClientResult> {
  const started = Date.now();
  const ablation = flag(o, 'ablation') ?? 'with-without';
  // Cursor loads plugins from the real ~/.cursor; there is no plugin-free arm to compare against.
  const twoArm = ablation !== 'none' && client !== 'cursor';
  const runsOverride = flag(o, 'runs') ? Number(flag(o, 'runs')) : undefined;
  const threshold = flag(o, 'threshold') ? Number(flag(o, 'threshold')) : 1;
  const maxCost = flag(o, 'max-cost-usd') ? Number(flag(o, 'max-cost-usd')) : Infinity;
  const judgeModel = flag(o, 'judge-model');
  const judge = judgeModel ? piJudge(judgeModel, opts.env, opts.piExtensions) : undefined;
  const servers = pluginServers(opts.plugin);
  let cost = 0, partial = false;
  const results: CaseResult[] = [];
  for (const c of cases) {
    const notes = caseNotes(c, client);
    if (c.errors.length || c.historyFile) {
      results.push({ name: c.name, error: c.errors.join('; ') || 'history_file', notes, arms: { with: [] }, aggregates: { score: 0, passRate: 0, passed: false } });
      continue;
    }
    const arms: CaseResult['arms'] = { with: [], ...(twoArm ? { without: [] } : {}) };
    for (const arm of twoArm ? [true, false] : [true]) {
      for (let i = 0; i < (runsOverride ?? c.runs); i++) {
        if (cost >= maxCost) { partial = true; break; }
        const startedAt = new Date().toISOString();
        const r = await runCase(client, c, arm, opts, evalRoot);
        cost += r.trace.cost;
        const failed = Boolean(r.aborted) || /api|auth|model error/i.test(r.error ?? '');
        const g = failed ? { score: 0, verdicts: [] as Verdict[] } : await gradeRun(c, r, { twoArm, pluginServers: servers, judge });
        (arm ? arms.with : arms.without!).push({ score: g.score, passed: g.score >= threshold, turns: r.trace.turns, costUsd: r.trace.cost, durationSeconds: Math.round(r.ms / 1000), startedAt, error: r.error ?? null, ...(r.aborted ? { aborted: r.aborted } : {}), graders: g.verdicts });
        if (!o.flags['keep-temp']) fs.rmSync(r.work, { recursive: true, force: true });
      }
    }
    const score = mean(arms.with.map((r) => r.score));
    const passRate = mean(arms.with.map((r) => r.passed ? 1 : 0));
    const without = arms.without?.length ? { scoreWithout: mean(arms.without.map((r) => r.score)), passRateWithout: mean(arms.without.map((r) => r.passed ? 1 : 0)) } : undefined;
    results.push({ name: c.name, notes, arms, aggregates: { score, passRate, ...(without ? { ...without, delta: score - without.scoreWithout } : {}), passed: score >= threshold } });
  }
  const scored = results.filter((r) => !r.error);
  const deltas = scored.map((r) => r.aggregates.delta).filter((d): d is number => d !== undefined);
  return {
    client, schemaVersion: 1, startedAt: new Date(started).toISOString(), durationSeconds: Math.round((Date.now() - started) / 1000), costUsd: cost,
    partial, ...(partial ? { partialReason: 'cost_ceiling' } : {}), cases: results,
    aggregates: { casesTotal: results.length, casesPassed: results.filter((r) => r.aggregates.passed).length, overallScore: mean(scored.map((r) => r.aggregates.score)), overallPassRate: mean(scored.map((r) => r.aggregates.passRate)), ...(deltas.length ? { meanDelta: mean(deltas) } : {}) },
    ...(client === 'cursor' ? { note: 'Cursor: with-arm only, using the copy plugsmith install put in ~/.cursor/plugins/local' } : {}),
  };
}

/** Hand the suite to `claude plugin eval`, passing the shared options through. */
function runClaude(root: string, o: Options, env: NodeJS.ProcessEnv, out: string): { code: number; result?: Json; note?: string } {
  const d = detect('claude', env);
  if (!d.found) return { code: 1, note: 'claude not on PATH' };
  const pass = ['case', 'runs', 'threshold', 'judge-model', 'ablation', 'eval-dir', 'max-cost-usd', 'concurrency'].flatMap((k) => flag(o, k) ? [`--${k}`, flag(o, k)!] : []);
  const model = modelFor(o, 'claude');
  if (model) pass.push('--model', model);
  const tags = list(o, 'tag').flatMap((t) => ['--tag', t]);
  const allow = list(o, 'allow-tools');
  const bools = ['scaffold', 'trust-plugin', 'no-publish'].filter((k) => o.flags[k]).map((k) => `--${k}`);
  const args = ['plugin', 'eval', root, '--json', out, ...pass, ...tags, ...bools, ...(allow.length ? ['--allow-tools', ...allow] : [])];
  const r = spawnSync(d.bin!, args, { env, encoding: 'utf8', stdio: ['inherit', 'pipe', 'pipe'] });
  const result = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : undefined;
  const text = JSON.stringify(result ?? '') + (r.stderr ?? '');
  const keyNote = env.ANTHROPIC_API_KEY && /Invalid API key/.test(text) ? 'ANTHROPIC_API_KEY is set and claude uses it before your login; unset it to use the login' : undefined;
  return { code: r.status ?? 1, result, note: keyNote ?? (result ? undefined : (r.stderr || r.stdout).trim().split('\n').slice(-2).join(' ')) };
}

function summary(r: ClientResult): string {
  const rows = r.cases.map((c) => {
    if (c.error) return `  ${c.name.padEnd(28)} error: ${c.error}`;
    const a = c.aggregates;
    const errs = c.arms.with.filter((x) => x.error).length;
    return `  ${c.name.padEnd(28)} WITH ${a.score.toFixed(2)}${a.scoreWithout !== undefined ? `  W/OUT ${a.scoreWithout.toFixed(2)}  Δ ${a.delta! >= 0 ? '+' : ''}${a.delta!.toFixed(2)}` : ''}  ${a.passed ? 'pass' : 'FAIL'}${errs ? `  (${errs} run error(s): ${c.arms.with.find((x) => x.error)!.error})` : ''}${c.notes.length ? `\n${c.notes.map((n) => `      · ${n}`).join('\n')}` : ''}`;
  });
  const a = r.aggregates;
  return [`${r.client}: ${a.casesPassed}/${a.casesTotal} cases passed, score ${a.overallScore.toFixed(2)}${a.meanDelta !== undefined ? `, mean Δ ${a.meanDelta >= 0 ? '+' : ''}${a.meanDelta.toFixed(2)}` : ''}, $${r.costUsd.toFixed(4)}, ${r.durationSeconds}s${r.partial ? ' (partial: cost ceiling)' : ''}`, ...rows, ...(r.note ? [`  · ${r.note}`] : [])].join('\n');
}

register('eval', {
  summary: 'run the Claude Code eval suite (evals/) in each client: claude plugin eval for Claude, plugsmith for Pi, Codex, Cursor',
  usage: 'eval [path] [--client …] [--case glob] [--tag t] [--runs n] [--threshold x] [--model m] [--pi-model m] [--claude-model m] [--codex-model m] [--cursor-model m] [--judge-model m] [--allow-tools Bash,Write] [--ablation none] [--scaffold] [--max-cost-usd n] [--yes]',
  async run(o, io) {
    const root = target(o, io);
    const p = readPlugin(root);
    const clients = o.clients ?? targets(p);
    const dir = evalDir(root, flag(o, 'eval-dir'));
    const cases = loadSuite(dir, { cases: flag(o, 'case'), tags: list(o, 'tag') });
    if (!cases.length) { io.err(`No eval cases found in ${dir}`); return 1; }
    const allow = list(o, 'allow-tools');
    // Only Claude confines Bash in an OS sandbox; elsewhere ask before granting shell to model runs.
    const shell = allow.some((t) => /^Bash/.test(t)) && clients.some((c) => c !== 'claude' && c !== 'codex');
    if (shell && !o.yes && !(await io.confirm('Bash without a sandbox', 'Pi and Cursor run shell commands unconfined in the run workspace. Grant Bash?'))) { io.err('not run: pass --yes to grant Bash'); return 1; }
    if (o.dryRun) { emit(o, io, { clients, cases: cases.map((c) => ({ name: c.name, runs: c.runs, graders: c.graders.map((g) => g.type), errors: c.errors })) }, () => `${clients.join(', ')} × ${cases.length} case(s): ${cases.map((c) => c.name).join(', ')}`); return 0; }
    const outDir = path.join(dir, 'results', new Date().toISOString().replace(/[:.]/g, '-'));
    fs.mkdirSync(outDir, { recursive: true });
    const all: (ClientResult | { client: 'claude'; code: number; result?: Json; note?: string })[] = [];
    let failed = false;
    for (const client of clients) {
      if (client === 'claude') {
        const r = runClaude(root, o, io.env as NodeJS.ProcessEnv, path.join(outDir, 'claude.json'));
        all.push({ client, ...r });
        if (r.code !== 0) failed = true;
        continue;
      }
      const name = nameFor(p, client) ?? path.basename(root);
      const extra = typeof o.flags['pi-extension'] === 'string' ? [path.resolve(io.cwd, o.flags['pi-extension'] as string)] : [];
      const r = await runClient(client, cases, o, { env: io.env, plugin: p, pluginName: name, allowTools: allow, model: modelFor(o, client), scaffold: Boolean(o.flags.scaffold), piExtensions: extra }, dir);
      fs.writeFileSync(path.join(outDir, `${client}.json`), `${JSON.stringify(r, null, 2)}\n`);
      all.push(r);
      if (r.cases.some((c) => !c.aggregates.passed)) failed = true;
    }
    emit(o, io, { results: all, outDir }, () => [
      ...all.map((r) => 'schemaVersion' in r ? summary(r) : `claude: ${r.result ? `${r.result.aggregates?.casesPassed}/${r.result.aggregates?.casesTotal} cases passed, score ${Number(r.result.aggregates?.overallScore ?? 0).toFixed(2)}${r.result.aggregates?.meanDelta !== undefined ? `, mean Δ ${Number(r.result.aggregates.meanDelta).toFixed(2)}` : ''}, $${Number(r.result.costUsd ?? 0).toFixed(4)}` : 'claude plugin eval failed'}${r.note ? ` — ${r.note}` : ''}`),
      `results: ${outDir}`,
    ].join('\n'));
    return failed ? 1 : 0;
  },
});
