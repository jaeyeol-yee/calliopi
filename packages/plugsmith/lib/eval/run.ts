// Run one eval case once, in one client, with or without the plugin, in a fresh workspace.
//
//   pi      pi -p --mode json in a throwaway agent dir (auth and models linked in, nothing else),
//           the plugin loaded with -e, mocks as MCP servers in that dir's mcp.json.
//   codex   codex exec --json in a throwaway CODEX_HOME (auth linked), the plugin installed from a
//           local marketplace there, mocks as mcp_servers config overrides.
//   cursor  cursor-agent -p --output-format stream-json; Cursor reads plugins from the real
//           ~/.cursor, so the with-arm uses what `plugsmith install` put there and no baseline runs.
//   claude  not here: `plugsmith eval --client claude` hands the suite to `claude plugin eval`.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clientHome, detect, type Client, type Env } from '#lib/clients/detect.ts';
import type { Case } from '#lib/eval/suite.ts';
import { parseCodex, parseCursor, parsePi, withSkills, type Trace } from '#lib/eval/transcript.ts';
import type { Outcome } from '#lib/eval/grade.ts';
import { readJson, type Json, type Plugin } from '#lib/model.ts';

export type RunOpts = {
  env: Env;
  plugin: Plugin;
  pluginName: string;
  /** Extra tools granted to every case (Claude names: Bash, Write, Edit, WebFetch, WebSearch). */
  allowTools: string[];
  model?: string;
  scaffold: boolean;
  /** Extra -e paths for Pi (tests use a scripted model). */
  piExtensions?: string[];
};

export type RunResult = Outcome & { error?: string; aborted?: Json; ms: number };

const MOCK_SERVER = path.join(import.meta.dirname, 'mock-server.ts');
const READ_ONLY = new Set(['Read', 'Glob', 'Grep', 'LS', 'Skill', 'NotebookRead', 'TodoWrite']);

/** Claude tool names a case may use: read-only ones it lists, gated ones only when granted. */
export function granted(c: Case, allow: string[]): Set<string> {
  const base = (t: string) => t.replace(/\(.*$/, '');
  const out = new Set(c.allowedTools.map(base).filter((t) => READ_ONLY.has(t)));
  for (const t of allow) out.add(base(t));
  for (const t of c.disallowedTools) out.delete(base(t));
  return out;
}

const PI_TOOL: Record<string, string> = { read: 'Read', bash: 'Bash', edit: 'Edit', write: 'Write', grep: 'Grep', find: 'Glob', ls: 'LS' };

function files(dir: string, base = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '.git') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, base) : [path.relative(base, p)];
  });
}

function runProcess(cmd: string, args: string[], opts: { cwd: string; env: Env; timeoutMs: number }): Promise<{ status: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (d: string) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d: string) => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 5000).unref(); }, opts.timeoutMs);
    child.on('error', (e) => { stderr += String(e); });
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr, timedOut }); });
  });
}

/** Mocked servers for a case: suite mocks/ then the case's mocks/, file by file. */
export function mockDirs(c: Case, evalRoot: string): { servers: string[]; dirs: string[] } {
  const dirs = [path.join(evalRoot, 'mocks'), path.join(c.dir, 'mocks')].filter((d) => fs.existsSync(d));
  const servers = [...new Set(dirs.flatMap((d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name)))];
  return { servers, dirs };
}

const mockCommand = (server: string, dirs: string[]) => ({ command: process.execPath, args: [MOCK_SERVER, server, ...dirs] });

function link(from: string, to: string) { if (fs.existsSync(from)) fs.symlinkSync(from, to); }

function prepare(c: Case, o: RunOpts): { work: string; before: Set<string>; error?: string } {
  const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plugsmith-eval-')));
  if (c.scaffold && o.scaffold) {
    const r = spawnSync('bash', [path.join(c.dir, c.scaffold)], { cwd: work, env: { PATH: o.env.PATH, HOME: work, TMPDIR: os.tmpdir(), TERM: 'dumb' }, encoding: 'utf8', timeout: 120_000 });
    if (r.status !== 0) return { work, before: new Set(), error: `scaffold failed: ${(r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n')[0]}` };
  }
  return { work, before: new Set(files(work)) };
}

// ---------------------------------------------------------------- Pi
async function runPi(c: Case, withPlugin: boolean, o: RunOpts, work: string, mocks: { servers: string[]; dirs: string[] }, log: string): Promise<{ trace: Trace; error?: string }> {
  const bin = detect('pi', o.env).bin;
  if (!bin) return { trace: parsePi(''), error: 'pi not on PATH' };
  const agent = fs.mkdtempSync(path.join(os.tmpdir(), 'plugsmith-pi-agent-'));
  const home = clientHome('pi', o.env);
  for (const f of ['auth.json', 'models.json']) link(path.join(home, f), path.join(agent, f));
  if (mocks.servers.length) {
    fs.writeFileSync(path.join(agent, 'mcp.json'), JSON.stringify({ mcpServers: Object.fromEntries(mocks.servers.map((s) => [s, { ...mockCommand(s, mocks.dirs), env: { PLUGSMITH_MOCK_LOG: log }, exposure: 'direct' }])) }));
  }
  const tools = granted(c, o.allowTools);
  const exclude = Object.entries(PI_TOOL).filter(([, claude]) => !tools.has(claude)).map(([pi]) => pi);
  const args = [
    '-p', '--mode', 'json', '--no-session', '--no-extensions', '--no-skills', '--no-context-files', '--no-prompt-templates', '--no-themes', '--no-approve',
    ...(mocks.servers.length ? [] : ['--no-mcp']),
    ...(exclude.length ? ['--exclude-tools', exclude.join(',')] : []),
    ...(withPlugin ? ['-e', o.plugin.root] : []),
    ...(o.piExtensions ?? []).flatMap((e) => ['-e', e]),
    ...(c.appendSystemPrompt ? ['--append-system-prompt', c.appendSystemPrompt] : []),
    ...(o.model ?? c.model ? ['--model', (o.model ?? c.model)!] : []),
    c.prompt,
  ];
  const r = await runProcess(bin, args, { cwd: work, env: { ...o.env, ...c.env, PI_CODING_AGENT_DIR: agent, PI_OFFLINE: '1', CALLIOPI_AGENT_DIR: undefined }, timeoutMs: c.timeoutSeconds * 1000 });
  fs.rmSync(agent, { recursive: true, force: true });
  const trace = parsePi(r.stdout);
  if (trace.turns > c.maxTurns) trace.error ??= `exceeded max_turns ${c.maxTurns}`;
  return { trace, error: r.timedOut ? `timed out after ${c.timeoutSeconds}s` : trace.error ?? (r.status !== 0 ? (r.stderr.trim().split('\n')[0] || `exit ${r.status}`) : undefined) };
}

// ---------------------------------------------------------------- Codex
const toml = (v: unknown) => JSON.stringify(v);

async function runCodex(c: Case, withPlugin: boolean, o: RunOpts, work: string, mocks: { servers: string[]; dirs: string[] }, log: string): Promise<{ trace: Trace; error?: string }> {
  const bin = detect('codex', o.env).bin;
  if (!bin) return { trace: parseCodex(''), error: 'codex not on PATH (set PLUGSMITH_CODEX_BIN)' };
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plugsmith-codex-home-'));
  link(path.join(clientHome('codex', o.env), 'auth.json'), path.join(home, 'auth.json'));
  const env: Env = { ...o.env, ...c.env, CODEX_HOME: home };
  if (withPlugin) {
    const mkt = path.join(home, 'mkt');
    fs.mkdirSync(path.join(mkt, '.agents', 'plugins'), { recursive: true });
    fs.mkdirSync(path.join(mkt, 'plugins'));
    fs.symlinkSync(o.plugin.root, path.join(mkt, 'plugins', o.pluginName));
    fs.writeFileSync(path.join(mkt, '.agents', 'plugins', 'marketplace.json'), JSON.stringify({ name: 'plugsmith-eval', plugins: [{ name: o.pluginName, source: { source: 'local', path: `./plugins/${o.pluginName}` }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' }] }));
    for (const argv of [['plugin', 'marketplace', 'add', mkt], ['plugin', 'add', `${o.pluginName}@plugsmith-eval`]]) {
      const r = spawnSync(bin, argv, { env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 120_000 });
      if (r.status !== 0) { fs.rmSync(home, { recursive: true, force: true }); return { trace: parseCodex(''), error: `codex ${argv.join(' ')}: ${(r.stderr || r.stdout).trim().split('\n')[0]}` }; }
    }
  }
  const tools = granted(c, o.allowTools);
  const writes = ['Bash', 'Write', 'Edit'].some((t) => tools.has(t));
  const overrides = mocks.servers.flatMap((s) => {
    const m = mockCommand(s, mocks.dirs);
    return ['-c', `mcp_servers.${s}.command=${toml(m.command)}`, '-c', `mcp_servers.${s}.args=${toml(m.args)}`, '-c', `mcp_servers.${s}.env={ PLUGSMITH_MOCK_LOG = ${toml(log)} }`];
  });
  const args = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '-C', work, '--sandbox', writes ? 'workspace-write' : 'read-only', ...overrides,
    ...(o.model ?? c.model ? ['-m', (o.model ?? c.model)!] : []), c.prompt];
  const r = await runProcess(bin, args, { cwd: work, env, timeoutMs: c.timeoutSeconds * 1000 });
  fs.rmSync(home, { recursive: true, force: true });
  const trace = parseCodex(r.stdout);
  return { trace, error: r.timedOut ? `timed out after ${c.timeoutSeconds}s` : trace.error ?? (r.status !== 0 ? (r.stderr.trim().split('\n').at(-1) || `exit ${r.status}`) : undefined) };
}

// ---------------------------------------------------------------- Cursor
/**
 * cursor-agent -p can fail with "Authentication required" although `cursor-agent status` says logged
 * in. When CURSOR_API_KEY is unset, use the key a Cursor SDK login stored (~/.cursor/sdk/auth.json),
 * as @cursor/sdk does, while it has not expired.
 */
export function cursorKey(env: Env): string | undefined {
  if (env.CURSOR_API_KEY) return env.CURSOR_API_KEY;
  const auth = readJson(path.join(clientHome('cursor', env), 'sdk', 'auth.json')).data;
  return typeof auth?.apiKey === 'string' && !(auth.apiKeyExpiresAtMs < Date.now()) ? auth.apiKey : undefined;
}

async function runCursor(c: Case, _withPlugin: boolean, o: RunOpts, work: string): Promise<{ trace: Trace; error?: string }> {
  const bin = detect('cursor', o.env).bin;
  if (!bin) return { trace: parseCursor(''), error: 'cursor-agent not on PATH' };
  const tools = granted(c, o.allowTools);
  const args = ['-p', '--output-format', 'stream-json', '--trust', '--workspace', work,
    ...(['Bash', 'Write', 'Edit'].some((t) => tools.has(t)) ? ['--force'] : ['--mode', 'ask']),
    ...(o.model ?? c.model ? ['--model', (o.model ?? c.model)!] : []), c.prompt];
  const key = cursorKey(o.env);
  const r = await runProcess(bin, args, { cwd: work, env: { ...o.env, ...c.env, ...(key ? { CURSOR_API_KEY: key } : {}) }, timeoutMs: c.timeoutSeconds * 1000 });
  const trace = parseCursor(r.stdout);
  return { trace, error: r.timedOut ? `timed out after ${c.timeoutSeconds}s` : trace.error ?? (r.status !== 0 ? (r.stderr.trim().split('\n')[0] || `exit ${r.status}`) : undefined) };
}

export async function runCase(client: Exclude<Client, 'claude'>, c: Case, withPlugin: boolean, o: RunOpts, evalRoot: string): Promise<RunResult> {
  const started = Date.now();
  const prep = prepare(c, o);
  const log = path.join(prep.work, '..', `${path.basename(prep.work)}.mock.jsonl`);
  const mocks = mockDirs(c, evalRoot);
  let res: { trace: Trace; error?: string } = { trace: parsePi(''), error: prep.error };
  if (!prep.error) {
    res = client === 'pi' ? await runPi(c, withPlugin, o, prep.work, mocks, log)
      : client === 'codex' ? await runCodex(c, withPlugin, o, prep.work, mocks, log)
      : await runCursor(c, withPlugin, o, prep.work);
  }
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Json) : [];
  fs.rmSync(log, { force: true });
  const aborted = calls.find((x) => x.aborted);
  res.trace.calls = withSkills(res.trace.calls, o.pluginName);
  const created = files(prep.work).filter((f) => !prep.before.has(f));
  return {
    work: prep.work, created, trace: res.trace, error: res.error, ms: Date.now() - started,
    mockCalls: calls.map((x) => JSON.stringify({ server: x.server, tool: x.tool, input: x.input, output: x.output })),
    ...(aborted ? { aborted: { server: aborted.server, tool: aborted.tool, reason: aborted.aborted } } : {}),
  };
}

/** Plugin MCP server names (portable and Claude), for the mock_calls with-only rule. */
export function pluginServers(p: Plugin): Set<string> {
  const names = (j: Json | undefined) => Object.keys(j?.mcpServers ?? {});
  return new Set([...names(p.mcp.data), ...names(p.claudeMcp.data), ...names(readJson(path.join(p.root, '.cursor-plugin', 'mcp.json')).data)]);
}
