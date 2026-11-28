// Claude Code grader semantics over a client-neutral Trace, and Claude's scoring:
// run score = weighted fraction of scored graders passed; case score = mean over runs; Δ = with − without.
import fs from 'node:fs';
import path from 'node:path';
import type { Case, Grader } from '#lib/eval/suite.ts';
import type { Call, Trace } from '#lib/eval/transcript.ts';

export type Outcome = { work: string; created: string[]; trace: Trace; mockCalls: string[] };
/** Field names as in Claude's aggregate-result.json. */
export type Verdict = { name: string; passed: boolean; weight: number; withOnly: boolean; scored: boolean; explanation?: string };
export type Judge = (criteria: string, subject: string, baseline?: string) => Promise<boolean>;

/** JS regex from a Claude pattern; `flags` as given, `(?i)` is not supported there either. */
const rx = (pattern: string, flags = '') => new RegExp(pattern, flags.replace(/[^gimsuy]/g, ''));

export function subject(g: Grader, o: Outcome, key: 'target' | 'focus'): string {
  const t = g.opts[key] ?? 'last_message';
  if (t === 'last_message') return o.trace.last;
  if (t === 'trace') return o.trace.lines.join('\n');
  if (t === 'files') return o.created.join('\n');
  if (t === 'mock_calls') return o.mockCalls.join('\n');
  if (t && typeof t === 'object' && t.source === 'file') {
    const f = path.resolve(o.work, String(t.path));
    return f.startsWith(o.work) && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  }
  return o.trace.last;
}

const matches = (c: Call, tool: string, input?: string) =>
  c.tool === tool && (!input || rx(input).test(JSON.stringify(c.input)));

const sel = (s: unknown): { tool: string; input_match?: string } => typeof s === 'string' ? { tool: s } : (s as any) ?? { tool: '' };

/** Graders that cannot pass without the plugin; excluded from scoring in a two-arm run. */
export function withOnly(g: Grader, pluginServers: Set<string>): boolean {
  if (g.arm === 'with-only') return true;
  if (g.arm === 'both') return false;
  if (g.type === 'tool_used' && g.opts.tool === 'Skill') return true;
  const mock = (g.type === 'regex' && g.opts.target === 'mock_calls') || (g.type === 'llm' && g.opts.focus === 'mock_calls');
  return mock && pluginServers.size > 0;
}

export async function gradeOne(g: Grader, o: Outcome, judge?: Judge, caseDir = ''): Promise<{ passed: boolean; detail?: string }> {
  switch (g.type) {
    case 'regex': {
      const text = subject(g, o, 'target');
      const m = String(g.opts.match ?? 'contains');
      if (m === 'not_contains') return { passed: !rx(g.opts.pattern, g.opts.flags).test(text) };
      const count = /^count:(\d+)$/.exec(m);
      if (count) { const n = (text.match(rx(g.opts.pattern, `${g.opts.flags ?? ''}g`)) ?? []).length; return { passed: n === Number(count[1]), detail: `${n} match(es)` }; }
      return { passed: rx(g.opts.pattern, g.opts.flags).test(text) };
    }
    case 'tool_used': {
      const n = o.trace.calls.filter((c) => matches(c, g.opts.tool, g.opts.input_match)).length;
      const min = g.opts.min ?? 1, max = g.opts.max ?? Infinity;
      return { passed: n >= min && n <= max, detail: `${n} call(s)` };
    }
    case 'tool_order': {
      const b = sel(g.opts.before), a = sel(g.opts.after);
      const ib = o.trace.calls.findIndex((c) => matches(c, b.tool, b.input_match));
      const ia = o.trace.calls.findIndex((c) => matches(c, a.tool, a.input_match));
      return { passed: ib >= 0 && ia >= 0 && ib < ia };
    }
    case 'file_exists': {
      const glob = String(g.opts.path);
      const re = new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')}$`);
      const hit = o.created.some((f) => re.test(f));
      return { passed: g.opts.exists === false ? !hit : hit };
    }
    case 'llm': case 'baseline': {
      if (!judge) return { passed: false, detail: 'no judge: pass --judge-model to run llm and baseline graders' };
      const ref = g.type === 'baseline' && g.opts.baseline_file ? fs.readFileSync(path.join(caseDir, g.opts.baseline_file), 'utf8') : undefined;
      const text = g.type === 'baseline' ? o.trace.last : subject(g, o, 'focus');
      return { passed: await judge(String(g.opts.criteria ?? ''), text, ref) };
    }
  }
}

export async function gradeRun(c: Case, o: Outcome, opts: { twoArm: boolean; pluginServers: Set<string>; judge?: Judge }): Promise<{ score: number; verdicts: Verdict[] }> {
  const excluded = opts.twoArm ? c.graders.filter((g) => withOnly(g, opts.pluginServers)) : [];
  // Everything excluded: score them all normally.
  const skip = new Set(excluded.length === c.graders.length ? [] : excluded.map((g) => g.name));
  const verdicts: Verdict[] = [];
  let total = 0, got = 0;
  for (const g of c.graders) {
    const r = await gradeOne(g, o, opts.judge, c.dir);
    const scored = !skip.has(g.name);
    verdicts.push({ name: g.name, passed: r.passed, weight: g.weight, withOnly: excluded.includes(g), scored, ...(r.detail ? { explanation: r.detail } : {}) });
    if (scored) { total += g.weight; if (r.passed) got += g.weight; }
  }
  return { score: total ? got / total : 0, verdicts };
}

export const mean = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
