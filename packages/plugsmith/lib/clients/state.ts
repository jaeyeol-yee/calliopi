// Read-only view of what each client has installed that is this plugin (same identity name).
// Pi and Codex state is read from their settings files; Claude through `claude plugin list --json`;
// Cursor from its plugin directories.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { clientHome, detect, type Client, type Env } from '#lib/clients/detect.ts';
import { readJson, type Json } from '#lib/model.ts';

export type Copy = {
  client: Client;
  /** Client's id for the entry (Pi: the source string; Claude/Codex: name@marketplace). */
  id: string;
  scope: 'user' | 'project' | 'local' | 'session';
  enabled: boolean;
  version?: string;
  /** Where its files are, when known. */
  path?: string;
  /** The settings file that declares it, when plugsmith reads one. */
  settings?: string;
};

// ---------------------------------------------------------------- Pi
export const piSettings = (env: Env, cwd: string, local: boolean) =>
  local ? path.join(cwd, '.pi', 'settings.json') : path.join(clientHome('pi', env), 'settings.json');

export type PiEntry = string | (Json & { source: string });
export const piSource = (e: PiEntry) => typeof e === 'string' ? e : e.source;

/** Resolve a Pi package source to a local directory when it is one (relative to its settings file). */
export function piLocalPath(source: string, settingsFile: string): string | undefined {
  if (/^(npm|git|https?|ssh):/.test(source) || source.startsWith('git@')) return undefined;
  const p = source.startsWith('~/') ? path.join(process.env.HOME ?? '', source.slice(2)) : source;
  return path.resolve(path.dirname(settingsFile), p);
}

/** The npm name a Pi source points at: `npm:@s/n@1` → `@s/n`; local dirs read package.json. */
export function piSourceName(source: string, settingsFile: string, env: Env): string | undefined {
  const npm = /^npm:((?:@[^/]+\/)?[^@]+)/.exec(source);
  if (npm) return npm[1];
  const local = piLocalPath(source, settingsFile);
  if (local) return readJson(path.join(local, 'package.json')).data?.name;
  const git = /([^/:]+?)(?:\.git)?(?:@[^/]*)?$/.exec(source);
  // Git packages: the installed checkout's package.json, else the repository name.
  const checkout = git && path.join(clientHome('pi', env), 'git');
  if (checkout && fs.existsSync(checkout)) {
    for (const host of fs.readdirSync(checkout)) {
      const hit = path.join(checkout, host, source.replace(/^git:/, '').replace(/^[^/]+\//, '').replace(/@[^/]*$/, ''));
      const name = readJson(path.join(hit, 'package.json')).data?.name;
      if (name) return name;
    }
  }
  return git?.[1];
}

/** Resources turned off entirely by an object entry with every type filtered to []. */
const piDisabled = (e: PiEntry) => typeof e !== 'string' && ['extensions', 'skills', 'prompts', 'themes'].every((k) => Array.isArray(e[k]) && e[k].length === 0);

export function piCopies(name: string, env: Env, cwd: string): Copy[] {
  const out: Copy[] = [];
  for (const local of [false, true]) {
    const file = piSettings(env, cwd, local);
    const s = readJson(file);
    for (const e of (s.data?.packages ?? []) as PiEntry[]) {
      const src = piSource(e);
      if (piSourceName(src, file, env) !== name) continue;
      const p = piLocalPath(src, file);
      out.push({ client: 'pi', id: src, scope: local ? 'project' : 'user', enabled: !piDisabled(e), path: p, version: p ? readJson(path.join(p, 'package.json')).data?.version : /@(\d[^/]*)$/.exec(src)?.[1], settings: file });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Claude
type ClaudeListed = { id: string; version?: string; scope?: string; enabled?: boolean; installPath?: string; readFromFolder?: string; projectPath?: string };

export function claudeList(env: Env, cwd: string): ClaudeListed[] | undefined {
  const d = detect('claude', env);
  if (!d.found) return undefined;
  const r = spawnSync(d.bin!, ['plugin', 'list', '--json'], { cwd, env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 60_000 });
  try { return JSON.parse(r.stdout); } catch { return undefined; }
}

export function claudeCopies(name: string, env: Env, cwd: string, listed = claudeList(env, cwd)): Copy[] {
  return (listed ?? []).filter((p) => p.id.split('@')[0] === name).map((p) => ({
    // A plugin from a local marketplace loads in place from readFromFolder; the cache entry is bookkeeping.
    client: 'claude' as const, id: p.id, scope: (p.scope ?? 'user') as Copy['scope'], enabled: p.enabled !== false, version: p.version, path: p.readFromFolder ?? p.installPath,
  }));
}

// ---------------------------------------------------------------- Codex
/** `[plugins."name@mkt"]` tables and their `enabled` from config.toml (enough TOML for this). */
export function codexPlugins(env: Env): { id: string; enabled: boolean }[] {
  const file = path.join(clientHome('codex', env), 'config.toml');
  if (!fs.existsSync(file)) return [];
  const out: { id: string; enabled: boolean }[] = [];
  let current: { id: string; enabled: boolean } | undefined;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const t = /^\s*\[plugins\."([^"]+)"\]\s*$/.exec(line);
    if (t) { current = { id: t[1]!, enabled: true }; out.push(current); continue; }
    if (/^\s*\[/.test(line)) { current = undefined; continue; }
    const en = /^\s*enabled\s*=\s*(true|false)/.exec(line);
    if (current && en) current.enabled = en[1] === 'true';
  }
  return out;
}

export function codexCopies(name: string, env: Env): Copy[] {
  const home = clientHome('codex', env);
  return codexPlugins(env).filter((p) => p.id.split('@')[0] === name).map((p) => {
    const mkt = p.id.split('@')[1]!;
    const dir = path.join(home, 'plugins', 'cache', mkt, name);
    const version = fs.existsSync(dir) ? fs.readdirSync(dir).sort().at(-1) : undefined;
    return { client: 'codex' as const, id: p.id, scope: 'user' as const, enabled: p.enabled, version, path: version ? path.join(dir, version) : undefined, settings: path.join(home, 'config.toml') };
  });
}

// ---------------------------------------------------------------- Cursor
export const cursorLocal = (env: Env, name: string) => path.join(clientHome('cursor', env), 'plugins', 'local', name);

export function cursorCopies(name: string, env: Env): Copy[] {
  const out: Copy[] = [];
  const local = cursorLocal(env, name);
  if (fs.existsSync(local)) out.push({ client: 'cursor', id: `${name}@local`, scope: 'user', enabled: true, path: local, version: (readJson(path.join(local, 'plugin.json')).data ?? readJson(path.join(local, '.cursor-plugin', 'plugin.json')).data)?.version });
  const cache = path.join(clientHome('cursor', env), 'plugins', 'cache');
  if (fs.existsSync(cache)) {
    for (const mkt of fs.readdirSync(cache)) {
      const dir = path.join(cache, mkt, name);
      if (fs.existsSync(dir)) out.push({ client: 'cursor', id: `${name}@${mkt}`, scope: 'user', enabled: true, path: dir });
    }
  }
  return out;
}

export function copies(client: Client, name: string, env: Env, cwd: string): Copy[] {
  switch (client) {
    case 'pi': return piCopies(name, env, cwd);
    case 'claude': return claudeCopies(name, env, cwd);
    case 'codex': return codexCopies(name, env);
    case 'cursor': return cursorCopies(name, env);
  }
}

/** What happens when several copies of the same plugin are enabled at once. */
export const CONFLICT: Record<Client, string> = {
  pi: 'Pi loads both; a tool or command name they share stops Pi at startup',
  claude: 'Claude enables both; only one registers its hooks',
  codex: 'Codex lists both; which one a session uses is not documented',
  cursor: 'Cursor loads both; neither replaces the other',
};
