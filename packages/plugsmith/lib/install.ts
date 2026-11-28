// plugsmith install / uninstall: put the working copy of a plugin in place of any installed copy
// of the same plugin, on purpose, in each client; record every change so uninstall restores it.
//
//   pi      settings.json: replace the entries for this package with the working copy's path
//           (filters kept), or append it. Backed up; restored from the journal.
//   claude  a plugsmith-owned directory marketplace links the working copy (Claude loads it in
//           place); installed copies are uninstalled with --keep-data, then name@plugsmith-dev is
//           installed. Undo uninstalls it and reinstalls what was there.
//   codex   the same through `codex plugin remove/add`; Codex copies the plugin into its cache, so
//           reload re-adds it.
//   cursor  copy into ~/.cursor/plugins/local/<name> (symlinks out of that folder are skipped by
//           Cursor). Marketplace copies cannot be turned off from a CLI; the plan says so.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { detect, clientHome, type Client, type Env } from '#lib/clients/detect.ts';
import { claudeCopies, codexCopies, cursorCopies, cursorLocal, piCopies, piSettings, piSource, piSourceName, type PiEntry } from '#lib/clients/state.ts';
import { backup, dataDir, readJournal, writeJournal, stampNow, type Entry, type Step } from '#lib/journal.ts';
import { nameFor, readJson, type Json, type Plugin } from '#lib/model.ts';

export const MARKETPLACE = 'plugsmith-dev';

export type Ctx = { env: Env; cwd: string; local: boolean; stamp: string };

/** One planned action, readable before it runs. */
export type Action = { text: string; run: () => Step | Step[] | void };

export type Plan = { client: Client; name: string; actions: Action[]; notes: string[]; replaced: Entry['replaced']; scope: Entry['scope']; blocked?: string };

// ---------------------------------------------------------------- running client CLIs
export function cli(client: Client, env: Env, argv: string[], cwd?: string): string {
  const d = detect(client, env);
  if (!d.found) throw new Error(`${client} CLI not found on PATH`);
  const r = spawnSync(d.bin!, argv, { cwd, env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 180_000 });
  if (r.status !== 0 || r.error) {
    const msg = `${r.stderr || ''}${r.stdout || ''}`.split('\n').filter((l) => l.trim() && !/^\s+\d+: /.test(l)).slice(0, 3).join(' ') || r.error?.message || `exit ${r.status}`;
    throw new Error(`${path.basename(d.bin!)} ${argv.join(' ')} failed: ${msg}`);
  }
  return r.stdout;
}

const cliStep = (client: Client, env: Env, argv: string[], undo?: string[]): Step => {
  cli(client, env, argv);
  return { kind: 'cli', argv: [client, ...argv], undo: undo && [client, ...undo] };
};

function writeFileStep(env: Env, stamp: string, file: string, after: string): Step {
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  const saved = backup(env, stamp, file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, after);
  return { kind: 'file', file, before, after, backup: saved };
}

// ---------------------------------------------------------------- Pi
function planPi(p: Plugin, c: Ctx): Plan {
  const name = nameFor(p, 'pi')!;
  const file = piSettings(c.env, c.cwd, c.local);
  const settings = readJson(file);
  if (settings.error) return { client: 'pi', name, actions: [], notes: [], replaced: [], scope: c.local ? 'project' : 'user', blocked: `${file}: ${settings.error}` };
  const data: Json = settings.data ?? {};
  const packages: PiEntry[] = [...(data.packages ?? [])];
  const replaced: Entry['replaced'] = [];
  let placed = false;
  const next: PiEntry[] = [];
  for (const e of packages) {
    if (piSourceName(piSource(e), file, c.env) !== name) { next.push(e); continue; }
    replaced.push({ id: piSource(e), entry: e });
    if (placed) continue;
    placed = true;
    next.push(typeof e === 'string' ? p.root : { ...e, source: p.root });
  }
  if (!placed) next.push(p.root);
  const notes: string[] = [];
  const other = piCopies(name, c.env, c.cwd).filter((x) => x.settings !== file && x.enabled && x.path !== p.root);
  for (const o of other) notes.push(`${o.id} is also enabled in ${o.settings}; ${c.local ? 'the project entry replaces it' : 'a project entry replaces this one in that project'}`);
  const after = `${JSON.stringify({ ...data, packages: next }, null, 2)}\n`;
  const same = replaced.length === 1 && replaced[0]!.id === p.root;
  return {
    client: 'pi', name, notes, replaced: same ? [] : replaced, scope: c.local ? 'project' : 'user',
    actions: same ? [] : [{
      text: replaced.length ? `${file}: replace ${replaced.map((r) => r.id).join(', ')} with ${p.root}` : `${file}: add ${p.root}`,
      run: () => writeFileStep(c.env, c.stamp, file, after),
    }],
  };
}

// ---------------------------------------------------------------- marketplaces plugsmith owns
const marketDir = (env: Env, client: 'claude' | 'codex') => path.join(dataDir(env), 'marketplaces', client);

/** Add `name → root` to plugsmith's marketplace for a client (symlinked plugin dir). */
function linkInMarket(env: Env, client: 'claude' | 'codex', name: string, root: string): Step[] {
  const dir = marketDir(env, client);
  const link = path.join(dir, 'plugins', name);
  fs.mkdirSync(path.dirname(link), { recursive: true });
  try { fs.rmSync(link, { force: true, recursive: false }); } catch { /* none */ }
  fs.symlinkSync(root, link, 'dir');
  const file = client === 'claude' ? path.join(dir, '.claude-plugin', 'marketplace.json') : path.join(dir, '.agents', 'plugins', 'marketplace.json');
  const cur = readJson(file).data ?? (client === 'claude' ? { name: MARKETPLACE, owner: { name: 'plugsmith' }, plugins: [] } : { name: MARKETPLACE, plugins: [] });
  const entry = client === 'claude'
    ? { name, source: `./plugins/${name}`, description: `working copy at ${root}` }
    : { name, source: { source: 'local', path: `./plugins/${name}` }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' };
  cur.plugins = [...(cur.plugins ?? []).filter((e: Json) => e.name !== name), entry];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(cur, null, 2)}\n`);
  return [{ kind: 'dir', dir: link }];
}

function unlinkInMarket(env: Env, client: 'claude' | 'codex', name: string) {
  const dir = marketDir(env, client);
  fs.rmSync(path.join(dir, 'plugins', name), { force: true });
  const file = client === 'claude' ? path.join(dir, '.claude-plugin', 'marketplace.json') : path.join(dir, '.agents', 'plugins', 'marketplace.json');
  const cur = readJson(file).data;
  if (cur) fs.writeFileSync(file, `${JSON.stringify({ ...cur, plugins: (cur.plugins ?? []).filter((e: Json) => e.name !== name) }, null, 2)}\n`);
}

// ---------------------------------------------------------------- Claude
function claudeHasMarket(env: Env): boolean {
  try { return (JSON.parse(cli('claude', env, ['plugin', 'marketplace', 'list', '--json'])) as Json[]).some((m) => m.name === MARKETPLACE); } catch { return false; }
}

function planClaude(p: Plugin, c: Ctx): Plan {
  const name = nameFor(p, 'claude')!;
  const scope: Entry['scope'] = c.local ? 'local' : 'user';
  const base = { client: 'claude' as const, name, scope, notes: [] as string[] };
  if (!detect('claude', c.env).found) return { ...base, actions: [], replaced: [], blocked: 'claude not on PATH; to try the working copy for one session: claude --plugin-dir ' + p.root };
  const dev = `${name}@${MARKETPLACE}`;
  const existing = claudeCopies(name, c.env, c.cwd);
  const others = existing.filter((x) => x.id !== dev && x.scope === scope);
  const elsewhere = existing.filter((x) => x.id !== dev && x.scope !== scope && x.enabled);
  for (const e of elsewhere) base.notes.push(`${e.id} stays installed at ${e.scope} scope; Claude will enable both there`);
  const already = existing.some((x) => x.id === dev && x.scope === scope);
  const actions: Action[] = [{ text: `link ${p.root} into plugsmith's Claude marketplace "${MARKETPLACE}"`, run: () => linkInMarket(c.env, 'claude', name, p.root) }];
  actions.push(claudeHasMarket(c.env)
    ? { text: `claude plugin marketplace update ${MARKETPLACE}`, run: () => cliStep('claude', c.env, ['plugin', 'marketplace', 'update', MARKETPLACE]) }
    : { text: `claude plugin marketplace add ${marketDir(c.env, 'claude')}`, run: () => cliStep('claude', c.env, ['plugin', 'marketplace', 'add', marketDir(c.env, 'claude')]) });
  for (const o of others) {
    actions.push({ text: `claude plugin uninstall ${o.id} --scope ${scope} --keep-data${o.version ? ` (was ${o.version})` : ''}`, run: () => cliStep('claude', c.env, ['plugin', 'uninstall', o.id, '--scope', scope, '--keep-data'], ['plugin', 'install', o.id, '--scope', scope]) });
  }
  if (!already) actions.push({ text: `claude plugin install ${dev} --scope ${scope}`, run: () => cliStep('claude', c.env, ['plugin', 'install', dev, '--scope', scope], ['plugin', 'uninstall', dev, '--scope', scope, '--keep-data']) });
  return { ...base, actions, replaced: others.map((o) => ({ id: o.id, version: o.version })) };
}

// ---------------------------------------------------------------- Codex
const codexHasMarket = (env: Env) => {
  const file = path.join(clientHome('codex', env), 'config.toml');
  return fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(`[marketplaces.${MARKETPLACE}]`);
};

function planCodex(p: Plugin, c: Ctx): Plan {
  const name = nameFor(p, 'codex');
  const base = { client: 'codex' as const, name: name ?? '?', scope: 'user' as const, notes: [] as string[] };
  if (!name) return { ...base, actions: [], replaced: [], blocked: 'no plugin.json name for Codex' };
  if (c.local) base.notes.push('Codex installs plugins for the user only; --local does not apply');
  if (!detect('codex', c.env).found) return { ...base, actions: [], replaced: [], blocked: 'codex not on PATH (set PLUGSMITH_CODEX_BIN to its path if a version manager hides it)' };
  const dev = `${name}@${MARKETPLACE}`;
  const others = codexCopies(name, c.env).filter((x) => x.id !== dev);
  const actions: Action[] = [{ text: `link ${p.root} into plugsmith's Codex marketplace "${MARKETPLACE}"`, run: () => linkInMarket(c.env, 'codex', name, p.root) }];
  if (!codexHasMarket(c.env)) actions.push({ text: `codex plugin marketplace add ${marketDir(c.env, 'codex')}`, run: () => cliStep('codex', c.env, ['plugin', 'marketplace', 'add', marketDir(c.env, 'codex')]) });
  for (const o of others) actions.push({ text: `codex plugin remove ${o.id}${o.version ? ` (was ${o.version})` : ''}`, run: () => cliStep('codex', c.env, ['plugin', 'remove', o.id], ['plugin', 'add', o.id]) });
  actions.push({ text: `codex plugin add ${dev} (Codex copies it; plugsmith reload copies again)`, run: () => cliStep('codex', c.env, ['plugin', 'add', dev], ['plugin', 'remove', dev]) });
  return { ...base, actions, replaced: others.map((o) => ({ id: o.id, version: o.version })) };
}

// ---------------------------------------------------------------- Cursor
const COPY_SKIP = new Set(['.git', 'node_modules']);
export function copyPlugin(from: string, to: string) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, filter: (src) => !COPY_SKIP.has(path.basename(src)) || src === from });
}

function planCursor(p: Plugin, c: Ctx): Plan {
  const name = nameFor(p, 'cursor');
  const base = { client: 'cursor' as const, name: name ?? '?', scope: 'user' as const, notes: [] as string[] };
  if (!name) return { ...base, actions: [], replaced: [], blocked: 'no plugin.json or .cursor-plugin/plugin.json name for Cursor' };
  if (c.local) base.notes.push('Cursor reads local plugins from ~/.cursor/plugins/local only; --local does not apply');
  const target = cursorLocal(c.env, name);
  const existing = cursorCopies(name, c.env);
  for (const m of existing.filter((x) => x.id !== `${name}@local`)) base.notes.push(`${m.id} is installed from a marketplace; Cursor loads both — turn it off in Cursor (Customize → Plugins) while you test`);
  const replaced = existing.filter((x) => x.id === `${name}@local`).map((x) => ({ id: x.id, version: x.version }));
  return {
    ...base, replaced,
    actions: [{
      text: `${replaced.length ? 'replace' : 'create'} ${target} with a copy of ${p.root} (Cursor skips symlinks out of that folder; plugsmith reload copies again)`,
      run: () => {
        const saved = fs.existsSync(target) ? backup(c.env, c.stamp, target) : undefined;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        copyPlugin(p.root, target);
        return { kind: 'dir', dir: target, backup: saved };
      },
    }],
  };
}

export const planners: Record<Client, (p: Plugin, c: Ctx) => Plan> = { pi: planPi, claude: planClaude, codex: planCodex, cursor: planCursor };

// ---------------------------------------------------------------- apply and undo
/** Reverse steps, newest first. Returns problems that stopped a step. */
export function undoSteps(env: Env, steps: Step[], name?: string): string[] {
  const problems: string[] = [];
  for (const s of [...steps].reverse()) {
    try {
      if (s.kind === 'cli' && s.undo) cli(s.undo[0] as Client, env, s.undo.slice(1));
      else if (s.kind === 'dir') {
        fs.rmSync(s.dir, { recursive: true, force: true });
        if (s.backup) fs.cpSync(s.backup, s.dir, { recursive: true });
        if (name && s.dir.includes(`${path.sep}marketplaces${path.sep}`)) unlinkInMarket(env, s.dir.includes(`${path.sep}claude${path.sep}`) ? 'claude' : 'codex', name);
      } else if (s.kind === 'file') {
        const now = fs.existsSync(s.file) ? fs.readFileSync(s.file, 'utf8') : undefined;
        if (now !== s.after) { problems.push(`${s.file} changed after plugsmith wrote it; not restored (the original is in ${s.backup ?? 'no backup: it did not exist'})`); continue; }
        if (s.before === undefined) fs.rmSync(s.file);
        else fs.writeFileSync(s.file, s.before);
      }
    } catch (e) { problems.push((e as Error).message); }
  }
  return problems;
}

/** Run a plan's actions; on failure undo what ran and rethrow. */
export function apply(plan: Plan, c: Ctx, source: string): Entry {
  const steps: Step[] = [];
  try {
    for (const a of plan.actions) { const s = a.run(); if (s) steps.push(...(Array.isArray(s) ? s : [s])); }
  } catch (e) {
    const left = undoSteps(c.env, steps, plan.name);
    throw new Error(`${plan.client}: ${(e as Error).message}${left.length ? `; rollback left: ${left.join('; ')}` : '; rolled back'}`);
  }
  const entry: Entry = { id: `${plan.client}-${c.stamp}`, client: plan.client, name: plan.name, source, scope: plan.scope, replaced: plan.replaced, steps, at: new Date().toISOString() };
  const journal = readJournal(c.env).filter((e) => !(e.client === plan.client && e.source === source && e.scope === plan.scope));
  const prior = readJournal(c.env).find((e) => e.client === plan.client && e.source === source && e.scope === plan.scope);
  // Re-installing keeps the original replacement record, so uninstall still restores the first state.
  if (prior) { entry.replaced = prior.replaced; entry.steps = [...prior.steps, ...steps]; entry.id = prior.id; }
  writeJournal(c.env, [...journal, entry]);
  return entry;
}

export function remove(env: Env, entry: Entry): string[] {
  const problems = undoSteps(env, entry.steps, entry.name);
  writeJournal(env, readJournal(env).filter((e) => e.id !== entry.id));
  return problems;
}

export const newCtx = (env: Env, cwd: string, local: boolean): Ctx => ({ env, cwd, local, stamp: stampNow() });
