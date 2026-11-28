// plugsmith install / uninstall: put the working copy of a plugin in place of any installed copy
// of the same plugin, on purpose, in each client; record every change so uninstall restores it.
//
//   pi      settings.json: replace the entries for this package with the working copy's path
//           (filters kept), or append it. Backed up; restored from the journal.
//   claude  the plugin directory is its own marketplace (.claude-plugin/marketplace.json, source
//           "./"; written if missing); installed copies are uninstalled with --keep-data, then
//           name@<marketplace> is installed and loads in place. Undo reverses each step.
//   codex   the same with .agents/plugins/marketplace.json and `codex plugin remove/add`; Codex
//           copies the plugin into its cache, so reload re-adds it. Nothing is linked.
//   cursor  copy into ~/.cursor/plugins/local/<name> (symlinks out of that folder are skipped by
//           Cursor). Marketplace copies cannot be turned off from a CLI; the plan says so.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { detect, clientHome, type Client, type Env } from '#lib/clients/detect.ts';
import { claudeCopies, codexCopies, cursorCopies, cursorLocal, piCopies, piSettings, piSource, piSourceName, type PiEntry } from '#lib/clients/state.ts';
import { backup, readJournal, writeJournal, stampNow, type Entry, type Step } from '#lib/journal.ts';
import { nameFor, readJson, type Json, type Plugin } from '#lib/model.ts';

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

// ---------------------------------------------------------------- the plugin as its own marketplace
// Claude and Codex install from marketplaces. The plugin directory itself is one: a marketplace file
// in it lists the plugin with source "./". No copies or links outside the plugin; Claude loads it in
// place, Codex copies it into its cache. An existing file that already lists the plugin is used as is.
type MarketClient = 'claude' | 'codex';
export const marketFile = (root: string, client: MarketClient) =>
  client === 'claude' ? path.join(root, '.claude-plugin', 'marketplace.json') : path.join(root, '.agents', 'plugins', 'marketplace.json');

const selfSource = (e: Json) => {
  const src = typeof e.source === 'string' ? e.source : e.source?.path;
  return src === './' || src === '.';
};

/** The marketplace name to use and, when the file must be written or changed, its new text. */
export function selfMarket(root: string, client: MarketClient, name: string): { market: string; write?: string; problem?: string } {
  const file = marketFile(root, client);
  const cur = readJson(file);
  if (cur.error) return { market: name, problem: `${path.relative(root, file)}: ${cur.error}` };
  const entry = client === 'claude'
    ? { name, source: './' }
    : { name, source: { source: 'local', path: './' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' };
  if (!cur.data) {
    const doc = client === 'claude' ? { name, owner: { name }, plugins: [entry] } : { name, plugins: [entry] };
    return { market: name, write: `${JSON.stringify(doc, null, 2)}\n` };
  }
  const market = String(cur.data.name ?? name);
  const plugins: Json[] = cur.data.plugins ?? [];
  if (plugins.some((e) => e.name === name && selfSource(e))) return { market };
  if (plugins.some((e) => e.name === name)) return { market, problem: `${path.relative(root, file)} lists "${name}" with another source; point it at "./"` };
  return { market, write: `${JSON.stringify({ ...cur.data, plugins: [...plugins, entry] }, null, 2)}\n` };
}

/** Where each registered marketplace comes from: name → local path (or remote source). */
function claudeMarkets(env: Env): Map<string, string> {
  try {
    const list = JSON.parse(cli('claude', env, ['plugin', 'marketplace', 'list', '--json'])) as Json[];
    return new Map(list.map((m) => [String(m.name), String(m.path ?? m.installLocation ?? m.repo ?? m.url ?? '')]));
  } catch { return new Map(); }
}
function codexMarkets(env: Env): Map<string, string> {
  const file = path.join(clientHome('codex', env), 'config.toml');
  const out = new Map<string, string>();
  if (!fs.existsSync(file)) return out;
  let cur: string | undefined;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const t = /^\s*\[marketplaces\.("?)([^"\]]+)\1\]/.exec(line);
    if (t) { cur = t[2]; out.set(cur, ''); continue; }
    if (/^\s*\[/.test(line)) { cur = undefined; continue; }
    const src = /^\s*source\s*=\s*"([^"]*)"/.exec(line);
    if (cur && src) out.set(cur, src[1]!);
  }
  return out;
}

const same = (a: string, b: string) => { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return path.resolve(a) === path.resolve(b); } };

/** Actions that make `root` a registered marketplace for the client, or a reason it cannot be. */
function marketActions(p: Plugin, c: Ctx, client: MarketClient, name: string): { market: string; actions: Action[]; blocked?: string } {
  const sm = selfMarket(p.root, client, name);
  if (sm.problem) return { market: sm.market, actions: [], blocked: sm.problem };
  const actions: Action[] = [];
  const file = marketFile(p.root, client);
  if (sm.write) actions.push({ text: `${fs.existsSync(file) ? 'add this plugin to' : 'write'} ${path.relative(p.root, file)} (source "./": the plugin is its own marketplace)`, run: () => writeFileStep(c.env, c.stamp, file, sm.write!) });
  const registered = (client === 'claude' ? claudeMarkets : codexMarkets)(c.env).get(sm.market);
  if (registered !== undefined && !same(registered, p.root)) return { market: sm.market, actions: [], blocked: `a ${client} marketplace named "${sm.market}" is already registered from ${registered || 'another source'}; remove it first (${client} plugin marketplace remove ${sm.market})` };
  if (registered === undefined) actions.push({ text: `${client} plugin marketplace add ${p.root}`, run: () => cliStep(client, c.env, ['plugin', 'marketplace', 'add', p.root], ['plugin', 'marketplace', 'remove', sm.market]) });
  else if (client === 'claude') actions.push({ text: `claude plugin marketplace update ${sm.market}`, run: () => cliStep('claude', c.env, ['plugin', 'marketplace', 'update', sm.market]) });
  return { market: sm.market, actions };
}

// ---------------------------------------------------------------- Claude
function planClaude(p: Plugin, c: Ctx): Plan {
  const name = nameFor(p, 'claude')!;
  const scope: Entry['scope'] = c.local ? 'local' : 'user';
  const base = { client: 'claude' as const, name, scope, notes: [] as string[] };
  if (!detect('claude', c.env).found) return { ...base, actions: [], replaced: [], blocked: 'claude not on PATH; to try the working copy for one session: claude --plugin-dir ' + p.root };
  const m = marketActions(p, c, 'claude', name);
  if (m.blocked) return { ...base, actions: [], replaced: [], blocked: m.blocked };
  const dev = `${name}@${m.market}`;
  const existing = claudeCopies(name, c.env, c.cwd);
  const others = existing.filter((x) => x.id !== dev && x.scope === scope);
  const elsewhere = existing.filter((x) => x.id !== dev && x.scope !== scope && x.enabled);
  for (const e of elsewhere) base.notes.push(`${e.id} stays installed at ${e.scope} scope; Claude will enable both there`);
  const already = existing.some((x) => x.id === dev && x.scope === scope);
  const actions: Action[] = [...m.actions];
  for (const o of others) {
    actions.push({ text: `claude plugin uninstall ${o.id} --scope ${scope} --keep-data${o.version ? ` (was ${o.version})` : ''}`, run: () => cliStep('claude', c.env, ['plugin', 'uninstall', o.id, '--scope', scope, '--keep-data'], ['plugin', 'install', o.id, '--scope', scope]) });
  }
  if (!already) actions.push({ text: `claude plugin install ${dev} --scope ${scope} (loads ${p.root} in place)`, run: () => cliStep('claude', c.env, ['plugin', 'install', dev, '--scope', scope], ['plugin', 'uninstall', dev, '--scope', scope, '--keep-data']) });
  return { ...base, actions: already && !m.actions.some((a) => a.text.startsWith('write') || a.text.startsWith('add')) ? [] : actions, replaced: others.map((o) => ({ id: o.id, version: o.version })) };
}

// ---------------------------------------------------------------- Codex
function planCodex(p: Plugin, c: Ctx): Plan {
  const name = nameFor(p, 'codex');
  const base = { client: 'codex' as const, name: name ?? '?', scope: 'user' as const, notes: [] as string[] };
  if (!name) return { ...base, actions: [], replaced: [], blocked: 'no plugin.json name for Codex' };
  if (c.local) base.notes.push('Codex installs plugins for the user only; --local does not apply');
  if (!detect('codex', c.env).found) return { ...base, actions: [], replaced: [], blocked: 'codex not on PATH (set PLUGSMITH_CODEX_BIN to its path if a version manager hides it)' };
  const m = marketActions(p, c, 'codex', name);
  if (m.blocked) return { ...base, actions: [], replaced: [], blocked: m.blocked };
  const dev = `${name}@${m.market}`;
  const others = codexCopies(name, c.env).filter((x) => x.id !== dev);
  const actions: Action[] = [...m.actions];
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

// ---------------------------------------------------------------- earlier installs this one supersedes
/** The id plugsmith installed for a Claude or Codex entry (`name@marketplace`). */
export const entryDevId = (e: Entry): string | undefined => {
  for (const s of e.steps) if (s.kind === 'cli' && s.argv[1] === 'plugin' && (s.argv[2] === 'install' || s.argv[2] === 'add')) return s.argv[3];
  return undefined;
};

const scopeFor = (client: Client, local: boolean): Entry['scope'] =>
  !local ? 'user' : client === 'pi' ? 'project' : client === 'claude' ? 'local' : 'user';

/** The id this checkout installs under now, for Claude and Codex. */
function currentDevId(p: Plugin, client: Client): string | undefined {
  if (client !== 'claude' && client !== 'codex') return undefined;
  const name = nameFor(p, client);
  return name && `${name}@${selfMarket(p.root, client, name).market}`;
}

/**
 * plugsmith installs on record that this install replaces: this checkout under an earlier plugin or
 * marketplace name, or a checkout that was moved (its directory is gone) with the same name or id.
 * Left in place they keep the old copy enabled next to the new one, or block the marketplace.
 */
export function staleEntries(p: Plugin, env: Env, clients: Client[], local: boolean): Entry[] {
  return readJournal(env).filter((e) => {
    if (!clients.includes(e.client) || e.scope !== scopeFor(e.client, local)) return false;
    const name = nameFor(p, e.client);
    const dev = currentDevId(p, e.client);
    const was = entryDevId(e);
    if (e.source === p.root) return e.name !== name || Boolean(dev && was && was !== dev);
    return !fs.existsSync(e.source) && (e.name === name || Boolean(dev && was === dev));
  });
}

// ---------------------------------------------------------------- apply and undo
/**
 * Reverse steps, newest first. Returns problems that stopped a step. A file under `keepEdited` that
 * changed since plugsmith wrote it is the user's own edit (a renamed marketplace in the plugin) and is
 * kept without a problem.
 */
export function undoSteps(env: Env, steps: Step[], name?: string, keepEdited?: string): string[] {
  const problems: string[] = [];
  for (const s of [...steps].reverse()) {
    try {
      if (s.kind === 'cli' && s.undo) cli(s.undo[0] as Client, env, s.undo.slice(1));
      else if (s.kind === 'dir') {
        fs.rmSync(s.dir, { recursive: true, force: true });
        if (s.backup) fs.cpSync(s.backup, s.dir, { recursive: true });
      } else if (s.kind === 'file') {
        const now = fs.existsSync(s.file) ? fs.readFileSync(s.file, 'utf8') : undefined;
        if (now !== s.after && keepEdited && !path.relative(keepEdited, s.file).startsWith('..')) continue;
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

export function remove(env: Env, entry: Entry, keepEdited?: string): string[] {
  const problems = undoSteps(env, entry.steps, entry.name, keepEdited);
  writeJournal(env, readJournal(env).filter((e) => e.id !== entry.id));
  return problems;
}

export const newCtx = (env: Env, cwd: string, local: boolean): Ctx => ({ env, cwd, local, stamp: stampNow() });
