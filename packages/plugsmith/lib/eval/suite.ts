// Load a Claude Code eval suite (https://code.claude.com/docs/en/plugin-evals, case format 1.1):
// <eval dir>/**/<case>/{prompt.md,case.yaml,graders/*.md,mocks/}. Unknown prompt.md keys are errors,
// as in Claude; fields plugsmith cannot honour are reported, not silently dropped.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { frontmatter, readJson, type Json } from '#lib/model.ts';

export const FORMAT = '1.1';

export type Target = 'last_message' | 'trace' | 'files' | 'mock_calls' | { source: 'file'; path: string };

export type Grader = {
  name: string;
  type: 'regex' | 'tool_used' | 'tool_order' | 'file_exists' | 'llm' | 'baseline';
  weight: number;
  arm?: 'with-only' | 'both';
  opts: Json;
};

export type Case = {
  name: string;
  dir: string;
  prompt: string;
  tags: string[];
  runs: number;
  model?: string;
  maxTurns: number;
  timeoutSeconds: number;
  allowedTools: string[];
  disallowedTools: string[];
  appendSystemPrompt?: string;
  env: Record<string, string>;
  scaffold?: string;
  addDirs: string[];
  historyFile?: string;
  graders: Grader[];
  /** Problems that stop the case from running. */
  errors: string[];
};

const PROMPT_KEYS = new Set(['schema_version', 'name', 'description', 'tags', 'plugins', 'runs', 'expected_outcome', 'model', 'max_turns', 'timeout_seconds', 'allowed_tools', 'disallowed_tools', 'append_system_prompt', 'env']);
const TYPES = new Set(['regex', 'tool_used', 'tool_order', 'file_exists', 'llm', 'baseline']);

/** The eval directory: --eval-dir, else plugin.json experimental.evals (Claude manifest), else evals/. */
export function evalDir(root: string, flag?: string): string {
  const manifest = readJson(path.join(root, '.claude-plugin', 'plugin.json')).data?.experimental?.evals;
  const pick = flag ?? (typeof manifest === 'string' ? manifest : Array.isArray(manifest) ? manifest[0] : undefined) ?? 'evals';
  if (path.isAbsolute(pick) || pick.split(/[/\\]/).includes('..')) throw new Error(`eval dir "${pick}" must be a relative path inside the plugin`);
  return path.join(root, pick);
}

const list = (v: unknown): string[] => Array.isArray(v) ? v.map(String) : v === undefined || v === null ? [] : [String(v)];

function graderFrom(name: string, fm: Json, body: string, errors: string[]): Grader | undefined {
  const { type, weight, arm, ...opts } = fm;
  if (!TYPES.has(type)) { errors.push(`grader ${name}: unknown type ${JSON.stringify(type)}`); return undefined; }
  if (weight !== undefined && !(typeof weight === 'number' && weight > 0)) errors.push(`grader ${name}: weight must be a positive number`);
  if (arm !== undefined && arm !== 'with-only' && arm !== 'both') errors.push(`grader ${name}: arm must be with-only or both`);
  if ((type === 'llm' || type === 'baseline') && !opts.criteria && body.trim()) opts.criteria = body.trim();
  return { name, type, weight: typeof weight === 'number' ? weight : 1, arm, opts };
}

export function loadCase(dir: string): Case {
  const errors: string[] = [];
  const pm = fs.existsSync(path.join(dir, 'prompt.md')) ? frontmatter(fs.readFileSync(path.join(dir, 'prompt.md'), 'utf8')) : undefined;
  if (pm?.error && pm.error !== 'no YAML frontmatter') errors.push(`prompt.md: ${pm.error}`);
  const fm: Json = pm?.data ?? {};
  for (const k of Object.keys(fm)) if (!PROMPT_KEYS.has(k)) errors.push(`prompt.md: unknown key "${k}"`);
  let cy: Json = {};
  const cyFile = path.join(dir, 'case.yaml');
  if (fs.existsSync(cyFile)) {
    try { cy = YAML.parse(fs.readFileSync(cyFile, 'utf8')) ?? {}; } catch (e) { errors.push(`case.yaml: ${(e as Error).message.split('\n')[0]}`); }
    if (cy.schema_version !== undefined && String(cy.schema_version) !== FORMAT) errors.push(`case.yaml: schema_version ${cy.schema_version} is not ${FORMAT}`);
  }
  const ex: Json = cy.execution ?? {};
  const pick = <T>(key: string, fallback: T): T => (fm[key] ?? ex[key] ?? cy[key] ?? fallback) as T;
  const prompt = (pm ? pm.body : ex.prompt ?? '').trim();
  if (!prompt) errors.push('no prompt (prompt.md body or execution.prompt)');
  const graders: Grader[] = [];
  for (const g of (Array.isArray(cy.graders) ? cy.graders : []) as Json[]) {
    const { name, criteria, ...rest } = g;
    const gr = graderFrom(String(name ?? `grader-${graders.length + 1}`), { ...rest, ...(criteria ? { criteria } : {}) }, '', errors);
    if (gr) graders.push(gr);
  }
  const gdir = path.join(dir, 'graders');
  if (fs.existsSync(gdir)) {
    for (const f of fs.readdirSync(gdir).filter((x) => x.endsWith('.md')).sort()) {
      const g = frontmatter(fs.readFileSync(path.join(gdir, f), 'utf8'));
      if (g.error) { errors.push(`graders/${f}: ${g.error}`); continue; }
      const gr = graderFrom(f.replace(/\.md$/, ''), g.data!, g.body, errors);
      if (gr) graders.push(gr);
    }
  }
  if (!graders.length) errors.push('invalid case: no graders');
  const env: Record<string, string> = Object.fromEntries(Object.entries(pick<Json>('env', {})).map(([k, v]) => [k, String(v)]));
  for (const k of Object.keys(env)) if (!/^EVAL_[A-Z0-9_]*$/.test(k)) errors.push(`env key ${k} must match EVAL_[A-Z0-9_]*`);
  const runs = Number(pick('runs', 3));
  if (!(runs >= 1 && runs <= 50)) errors.push('runs must be 1-50');
  const ctx: Json = cy.context ?? {};
  return {
    name: String(fm.name ?? cy.name ?? path.basename(dir)), dir, prompt,
    tags: list(pick('tags', [])), runs,
    model: pick<string | undefined>('model', undefined),
    maxTurns: Math.min(200, Number(pick('max_turns', 10))),
    timeoutSeconds: Math.min(3600, Number(pick('timeout_seconds', 300))),
    allowedTools: list(pick('allowed_tools', [])),
    disallowedTools: [...new Set([...list(fm.disallowed_tools), ...list(ex.disallowed_tools)])],
    appendSystemPrompt: pick<string | undefined>('append_system_prompt', undefined),
    env, scaffold: ctx.scaffold_script, addDirs: list(ctx.add_dirs), historyFile: ctx.history_file,
    graders, errors,
  };
}

const isCase = (d: string) => fs.existsSync(path.join(d, 'prompt.md')) || fs.existsSync(path.join(d, 'case.yaml'));

/** Case directories under the eval dir; a non-case directory groups cases. results/ and mocks/ are skipped. */
export function findCases(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string, depth: number) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() || ['results', 'mocks', 'node_modules'].includes(e.name) || e.name.startsWith('.')) continue;
      const sub = path.join(d, e.name);
      if (isCase(sub)) out.push(sub);
      else if (depth < 6) walk(sub, depth + 1);
    }
  };
  walk(dir, 0);
  return out;
}

/** Glob with * and ? (as --case uses). */
export const globMatch = (glob: string, s: string) => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`).test(s);

export function loadSuite(dir: string, filter: { cases?: string; tags?: string[] } = {}): Case[] {
  return findCases(dir).map(loadCase).filter((c) =>
    (!filter.cases || globMatch(filter.cases, c.name)) &&
    (!filter.tags?.length || c.tags.some((t) => filter.tags!.includes(t))));
}
