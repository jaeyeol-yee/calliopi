// plugsmith doctor: can each client use this plugin? Answered from what plugsmith knows of each
// client's plugin format (manifest resolution order, manifest schema, components it reads), not by
// looking for the client on this machine or running it.
//
//   pi       package.json (`pi` key); skills, extensions, prompts, themes
//   claude   .claude-plugin/plugin.json (optional); skills, commands, agents, hooks, MCP
//   codex    plugin.json (Agent Plugins 1.0.0), else .codex-plugin/plugin.json; skills, MCP, hooks
//   cursor   .cursor-plugin/plugin.json: skills, rules, agents, commands, hooks, MCP;
//            only plugin.json (Agent Plugins): skills and MCP (cursor.com/docs/reference/plugins)
//   grokbot  the first of .cursor-plugin/plugin.json, .claude-plugin/plugin.json, plugin.json,
//            against the manifest schema of Grok Bot 1.3.0 (schemas/grokbot). Manifest only.
//
// Cursor and Grok Bot are "maybe" when they would read a fallback manifest rather than
// .cursor-plugin/plugin.json: it loads, but how they treat a plugin in another client's format is
// less certain than in their own.
import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { CLIENTS, type Client } from '#lib/clients/detect.ts';
import { type Target } from '#lib/args.ts';
import { lintPlugin } from '#lib/lint/index.ts';
import type { Finding } from '#lib/lint/types.ts';
import type { Json, JsonFile, Plugin } from '#lib/model.ts';

export type Verdict = 'ok' | 'maybe' | 'issues' | 'no';

export type Diagnosis = {
  client: Target;
  /** ok: loads cleanly; maybe: loads cleanly, from a fallback manifest; issues: loads, with problems or parts it ignores; no: cannot load it. */
  verdict: Verdict;
  /** The manifest this client reads, relative to the plugin root. */
  manifest?: string;
  name?: string;
  /** Components this client reads from the plugin, with counts. */
  loads: string[];
  /** Components the plugin has that this client does not read. */
  ignores: string[];
  findings: Finding[];
  notes: string[];
};

type Component = 'skills' | 'mcp' | 'hooks' | 'commands' | 'agents' | 'rules' | 'extensions' | 'prompts' | 'themes';

/** Components present in the plugin, with how many of each. */
function inventory(p: Plugin): Partial<Record<Component, number>> {
  const has = (rel: string) => fs.existsSync(path.join(p.root, rel));
  const mcpCount = (f: JsonFile) => Object.keys(f.data?.mcpServers ?? {}).length;
  const out: Partial<Record<Component, number>> = {
    skills: p.skills.length,
    mcp: Math.max(mcpCount(p.mcp), mcpCount(p.claudeMcp)) || (p.mcp.exists || p.claudeMcp.exists ? 1 : 0),
    hooks: has('hooks/hooks.json') || has('hooks.json') ? 1 : 0,
    commands: p.files.commands.length,
    agents: p.files.agents.length,
    rules: p.files.rules.length,
    extensions: p.files.piExtensions.length || (Array.isArray(p.pkg.data?.pi?.extensions) ? p.pkg.data.pi.extensions.length : 0),
    prompts: p.files.prompts.length,
    themes: p.files.themes.length,
  };
  for (const k of Object.keys(out) as Component[]) if (!out[k]) delete out[k];
  return out;
}

const PI_ONLY: Component[] = ['extensions', 'prompts', 'themes'];

/** What each client reads; Pi-only components are not reported as ignored elsewhere. */
function reads(client: Client, p: Plugin): Component[] {
  switch (client) {
    case 'pi': return ['skills', 'extensions', 'prompts', 'themes'];
    case 'claude': return ['skills', 'commands', 'agents', 'hooks', 'mcp'];
    case 'codex': return ['skills', 'mcp', 'hooks'];
    case 'cursor': return p.cursor.exists ? ['skills', 'rules', 'agents', 'commands', 'hooks', 'mcp'] : ['skills', 'mcp'];
  }
}

function manifestFor(client: Client, p: Plugin): string | undefined {
  switch (client) {
    case 'pi': return p.pkg.exists ? 'package.json' : undefined;
    case 'claude': return p.claude.exists ? '.claude-plugin/plugin.json' : undefined;
    case 'codex': return p.core.exists ? 'plugin.json' : p.codex.exists ? '.codex-plugin/plugin.json' : undefined;
    case 'cursor': return p.cursor.exists ? '.cursor-plugin/plugin.json' : p.core.exists ? 'plugin.json' : undefined;
  }
}

/** Does a core (Agent Plugins) finding concern this client? By the file it is about. */
function coreConcerns(client: Client, file: string | undefined, manifest: string | undefined): boolean {
  switch (file) {
    case 'plugin.json': return manifest === 'plugin.json';
    case 'mcp.json': return client === 'codex' || client === 'cursor';
    case 'hooks.json': return client === 'codex';
    default: return true; // containment, symlinks, location kinds
  }
}

/** Lint findings that bear on whether this client can use the plugin. */
function findingsFor(client: Client, p: Plugin, manifest: string | undefined): Finding[] {
  return lintPlugin(p, [client])
    .filter((f) => f.severity !== 'info' && (f.scope === client || f.scope === 'skills' || (f.scope === 'core' && coreConcerns(client, f.file, manifest))))
    // Codex refuses to load such a plugin.json; lint warns because other clients read it.
    .map((f) => f.rule === 'codex.schema-version' ? { ...f, severity: 'error' as const } : f);
}

/** Rules whose errors on the manifest a client reads mean it cannot load the plugin at all. */
const BLOCKING = /^(\w+\.manifest-json|pi\.package-json|core\.(schema|manifest|name)|claude\.name|cursor\.name|codex\.schema-version)$/;
const blocking = (f: Finding, manifest: string | undefined) =>
  manifest !== undefined && f.severity === 'error' && f.file === manifest && BLOCKING.test(f.rule);

function diagnoseClient(client: Client, p: Plugin, have: Partial<Record<Component, number>>): Diagnosis {
  const manifest = manifestFor(client, p);
  const notes: string[] = [];
  const findings = findingsFor(client, p, manifest);
  const known = reads(client, p);
  const loads = known.filter((c) => have[c]).map((c) => `${c} (${have[c]})`);
  const ignores = (Object.keys(have) as Component[]).filter((c) => !known.includes(c) && (client === 'pi' || !PI_ONLY.includes(c)));
  let verdict: Verdict = findings.length || ignores.length ? 'issues' : 'ok';
  if (!manifest) {
    if (client === 'claude' || client === 'pi') {
      notes.push(client === 'claude'
        ? `no .claude-plugin/plugin.json: Claude Code loads the directory under its folder name "${path.basename(p.root)}"`
        : 'no package.json: Pi loads the directory from its conventional folders, without a name or version');
      verdict = 'issues';
    } else {
      notes.push({ codex: 'no plugin.json or .codex-plugin/plugin.json', cursor: 'no .cursor-plugin/plugin.json or plugin.json' }[client]);
      verdict = 'no';
    }
  }
  if (client === 'cursor' && manifest === 'plugin.json') {
    notes.push(ignores.length
      ? 'Cursor reads only skills and MCP from an Agent Plugins plugin.json; add .cursor-plugin/plugin.json for the rest'
      : 'fallback: no .cursor-plugin/plugin.json, Cursor reads the Agent Plugins plugin.json');
    if (verdict === 'ok') verdict = 'maybe';
  }
  if (findings.some((f) => blocking(f, manifest))) verdict = 'no';
  if (verdict !== 'no' && !loads.length) { notes.push('nothing for this client to load'); verdict = 'issues'; }
  const name = { pi: p.pkg.data?.name, claude: p.claude.exists ? p.claude.data?.name : path.basename(p.root), codex: (p.core.data ?? p.codex.data)?.name, cursor: (p.cursor.data ?? p.core.data)?.name }[client];
  return { client, verdict, manifest, name: typeof name === 'string' ? name : undefined, loads, ignores, findings, notes };
}

// ---------------------------------------------------------------- Grok Bot
const GROKBOT_REF = 'Grok Bot 1.3.0 app bundle (plugin-zip-archive.cjs)';
/** Manifests Grok Bot looks for, in order; it reads the first that exists and does not fall back. */
export const GROKBOT_MANIFESTS = ['.cursor-plugin/plugin.json', '.claude-plugin/plugin.json', 'plugin.json'] as const;
/** `$schema` ids Grok Bot 1.3.0 recognizes; others load but are flagged. */
const GROKBOT_SCHEMA_IDS = new Set(['https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json']);

let grokbotSchema: ValidateFunction | undefined;
function grokbotValidator(): ValidateFunction {
  if (!grokbotSchema) {
    const file = path.join(import.meta.dirname, '..', 'schemas', 'grokbot', 'plugin.schema.json');
    const ajv = new (Ajv2020 as unknown as typeof Ajv2020.default)({ allErrors: true, strict: false });
    grokbotSchema = ajv.compile(JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return grokbotSchema;
}

const describe = (e: ErrorObject) => {
  const at = e.instancePath ? e.instancePath.slice(1).replace(/\//g, '.') : '(top level)';
  if (e.keyword === 'required') return `${at === '(top level)' ? '' : `${at}.`}${(e.params as any).missingProperty} is required`;
  if (e.keyword === 'pattern' && at === 'name') return 'name must be kebab-case: lowercase letters, digits, hyphens and periods, alphanumeric at both ends';
  if (e.keyword === 'pattern') return `${at} must be a semver version (X.Y.Z) or "never"`;
  if (e.keyword === 'enum') return `${at} must be one of ${JSON.stringify((e.params as any).allowedValues)}`;
  if (e.keyword === 'const') return `${at} must be ${JSON.stringify((e.params as any).allowedValue)}`;
  return `${at} ${e.message}`;
};

const isUrl = (v: unknown) => { try { new URL(String(v)); return true; } catch { return false; } };

/** Problems Grok Bot 1.3.0 reports for a manifest, as findings on `file`. */
export function grokbotManifestFindings(data: Json, file: string): Finding[] {
  const f = (rule: string, severity: Finding['severity'], message: string): Finding => ({ rule, severity, scope: 'grokbot', file, message, ref: GROKBOT_REF });
  const v = grokbotValidator();
  const out: Finding[] = [];
  if (!v(data)) {
    const errors = (v.errors ?? []).filter((e) => !['anyOf', 'oneOf'].includes(e.keyword) || (v.errors ?? []).length === 1);
    for (const message of new Set(errors.map(describe))) out.push(f('grokbot.manifest', 'error', message));
  }
  for (const key of ['homepage', 'repository'] as const) if (typeof data[key] === 'string' && !isUrl(data[key])) out.push(f('grokbot.manifest', 'error', `${key} must be a URL`));
  if (typeof data.author?.email === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.author.email)) out.push(f('grokbot.manifest', 'error', 'author.email must be an email address'));
  // The app only parses minClientVersions; whatever acts on it is not in the bundle (the server, presumably).
  if (data.minClientVersions?.sand === 'never') out.push(f('grokbot.min-version', 'warning', 'minClientVersions.sand is "never": the plugin says it is not for Grok Bot (the manifest still parses)'));
  else if (typeof data.minClientVersions?.sand === 'string') out.push(f('grokbot.min-version', 'info', `needs Grok Bot ${data.minClientVersions.sand} or later (minClientVersions.sand)`));
  if (typeof data.$schema === 'string' && data.$schema && !GROKBOT_SCHEMA_IDS.has(data.$schema)) out.push(f('grokbot.schema-id', 'warning', `Grok Bot loads the manifest but does not recognize "$schema" ${JSON.stringify(data.$schema)}; it knows the Agent Plugins 1.0.0 ids`));
  if (data.displayName === undefined) out.push(f('grokbot.display-name', 'info', `no displayName: Grok Bot shows the name "${data.name}"`));
  return out;
}

function diagnoseGrokbot(p: Plugin): Diagnosis {
  const files: Record<string, JsonFile> = { '.cursor-plugin/plugin.json': p.cursor, '.claude-plugin/plugin.json': p.claude, 'plugin.json': p.core };
  const manifest = GROKBOT_MANIFESTS.find((m) => files[m]!.exists);
  const base = { client: 'grokbot' as const, manifest, loads: [], ignores: [], notes: ['manifest only: components are not checked'] };
  if (!manifest) return { ...base, verdict: 'no', findings: [], notes: [`no manifest: Grok Bot reads ${GROKBOT_MANIFESTS.join(', ')}`] };
  const file = files[manifest]!;
  const skipped = GROKBOT_MANIFESTS.slice(GROKBOT_MANIFESTS.indexOf(manifest) + 1).filter((m) => files[m]!.exists);
  const notes = [...base.notes];
  if (skipped.length) notes.push(`reads ${manifest} first; ${skipped.join(' and ')} ${skipped.length > 1 ? 'are' : 'is'} not read`);
  const findings = file.error
    ? [{ rule: 'grokbot.manifest-json', severity: 'error' as const, scope: 'grokbot' as const, file: manifest, message: `cannot parse: ${file.error}`, ref: GROKBOT_REF }]
    : grokbotManifestFindings(file.data!, manifest);
  const shown = findings.filter((f) => f.severity !== 'info');
  notes.push(...findings.filter((f) => f.severity === 'info').map((f) => f.message));
  const fallback = manifest !== '.cursor-plugin/plugin.json';
  if (fallback) notes.push(`fallback: no .cursor-plugin/plugin.json, Grok Bot reads ${manifest}`);
  const verdict: Verdict = shown.some((f) => f.severity === 'error') ? 'no' : shown.length ? 'issues' : fallback ? 'maybe' : 'ok';
  return { ...base, verdict, name: file.data?.name, findings: shown, notes };
}

// ---------------------------------------------------------------- all clients
export const DOCTOR_TARGETS: readonly Target[] = [...CLIENTS, 'grokbot'];

export function doctor(p: Plugin, targets: readonly Target[] = DOCTOR_TARGETS): Diagnosis[] {
  const have = inventory(p);
  return targets.map((t) => t === 'grokbot' ? diagnoseGrokbot(p) : diagnoseClient(t, p, have));
}

export function formatDoctor(root: string, list: Diagnosis[]): string {
  const sev = { error: '✗', warning: '!', info: '·' } as const;
  return [
    root,
    ...list.flatMap((d) => [
      `${d.client.padEnd(8)} ${d.verdict.padEnd(6)} ${d.manifest ?? '(no manifest)'}${d.name ? ` · ${d.name}` : ''}${d.loads.length ? ` · loads ${d.loads.join(', ')}` : ''}`,
      ...(d.ignores.length ? [`   ! ignores ${d.ignores.join(', ')}`] : []),
      ...d.findings.map((f) => `   ${sev[f.severity]} ${f.rule} ${f.file ? `${f.file}: ` : ''}${f.message}`),
      ...d.notes.map((n) => `   · ${n}`),
    ]),
  ].join('\n');
}
