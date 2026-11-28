// Client layers on top of the core: each client's own manifest and component formats.
import fs from 'node:fs';
import path from 'node:path';
import { frontmatter, readJson, type Json, type Plugin } from '#lib/model.ts';
import { checkPath, isGlob, paths, rel, type Finding, type Rules, type Scope } from '#lib/lint/types.ts';

const PI_DOCS = 'https://pi.dev/docs/packages';
const CLAUDE_MANIFEST = 'https://code.claude.com/docs/en/plugins/manifest-reference';
const CODEX_DOCS = 'https://developers.openai.com/codex/plugins/build';
const CURSOR_DOCS = 'https://cursor.com/docs/reference/plugins';

/** Check every path in a path-or-array manifest field. */
function fieldPaths(p: Plugin, scope: Scope, file: string, field: string, value: unknown, opts: Parameters<typeof checkPath>[2] & { rule: string; ref: string; globs?: boolean }): Finding[] {
  const out: Finding[] = [];
  for (const v of paths(value)) {
    if (typeof v === 'string' && opts.globs && (isGlob(v) || v.startsWith('!') || v.startsWith('+') || v.startsWith('-'))) continue;
    if (typeof v !== 'string') { if (v && typeof v === 'object') continue; out.push({ rule: opts.rule, severity: 'error', scope, file, message: `${field}: entry is not a path`, ref: opts.ref }); continue; }
    const c = checkPath(p.root, v, opts);
    if (c.problem) out.push({ rule: opts.rule, severity: 'error', scope, file, message: `${field}: ${c.problem}`, ref: opts.ref });
  }
  return out;
}

// ---------------------------------------------------------------- Pi
/** Packages Pi provides to extensions; they belong in peerDependencies with "*". */
export const PI_HOST = ['@earendil-works/pi-ai', '@earendil-works/pi-agent-core', '@earendil-works/pi-coding-agent', '@earendil-works/pi-tui', 'typebox'];

export const piRules: Rules = ({ plugin: p }) => {
  const file = 'package.json';
  if (!p.pkg.exists) return [{ rule: 'pi.package-json', severity: 'error', scope: 'pi', file, message: 'no package.json; a Pi package is an npm-style package (plugsmith create writes one)', ref: PI_DOCS }];
  if (p.pkg.error) return [{ rule: 'pi.package-json', severity: 'error', scope: 'pi', file, message: `cannot parse: ${p.pkg.error}` }];
  const pkg = p.pkg.data!;
  const out: Finding[] = [];
  const f = (rule: string, severity: Finding['severity'], message: string): Finding => ({ rule, severity, scope: 'pi', file, message, ref: PI_DOCS });
  if (typeof pkg.name !== 'string' || !pkg.name) out.push(f('pi.name', 'error', '"name" is required; Pi identifies npm packages by name'));
  if (!(pkg.keywords ?? []).includes?.('pi-package')) out.push(f('pi.keyword', 'warning', 'add "pi-package" to keywords so the Pi package gallery lists it'));
  const pi = pkg.pi as Json | undefined;
  if (pi !== undefined && (typeof pi !== 'object' || Array.isArray(pi))) out.push(f('pi.manifest', 'error', '"pi" must be an object'));
  else if (pi) {
    for (const key of ['extensions', 'skills', 'prompts', 'themes'] as const) {
      if (pi[key] === undefined) continue;
      if (!Array.isArray(pi[key])) { out.push(f('pi.manifest', 'error', `pi.${key} must be an array of paths or globs`)); continue; }
      out.push(...fieldPaths(p, 'pi', file, `pi.${key}`, pi[key], { rule: 'pi.path', ref: PI_DOCS, globs: true }));
    }
    for (const key of ['changelogPath', 'image', 'video'] as const) {
      if (typeof pi[key] === 'string' && pi[key] && !/^https?:/.test(pi[key])) out.push(...fieldPaths(p, 'pi', file, `pi.${key}`, pi[key], { rule: 'pi.path', ref: PI_DOCS, kind: 'file' }));
    }
    const known = new Set(['extensions', 'skills', 'prompts', 'themes', 'changelogPath', 'image', 'video']);
    for (const key of Object.keys(pi)) if (!known.has(key)) out.push(f('pi.unknown-field', 'warning', `pi.${key} is not a Pi manifest field`));
  } else {
    const any = ['extensions', 'skills', 'prompts', 'themes'].some((d) => fs.existsSync(path.join(p.root, d)));
    if (!any) out.push(f('pi.empty', 'warning', 'no "pi" manifest and none of extensions/, skills/, prompts/, themes/; Pi loads nothing'));
  }
  for (const dep of PI_HOST) {
    if (pkg.dependencies?.[dep]) out.push(f('pi.host-dependency', 'error', `"${dep}" is provided by Pi; move it from dependencies to peerDependencies with "*" (a bundled copy creates duplicate classes and registries)`));
    else if (pkg.peerDependencies?.[dep] !== undefined && pkg.peerDependencies[dep] !== '*') out.push(f('pi.host-peer-range', 'warning', `peerDependencies "${dep}" should be "*"`));
  }
  return out;
};

// ---------------------------------------------------------------- Claude Code
const RESERVED_PREFIX = /^(claude|anthropic|anthropics|cc-plugin)-/;
const RESERVED = new Set(['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods']);

export function claudeNameProblem(name: string): { severity: 'error' | 'warning'; message: string } | undefined {
  if (/[\s@:/\\]/.test(name) || !name) return { severity: 'error', message: `name "${name}" must not be empty or contain spaces, @, : or path separators` };
  const n = name.toLowerCase().replace(/[-_.\s]+/g, '-');
  if (RESERVED.has(n) || RESERVED_PREFIX.test(n) || /(^|-)official-(claude|anthropic)|(claude|anthropic)-official($|-)/.test(n)) return { severity: 'error', message: `name "${name}" is reserved: it passes as one of Anthropic's own` };
  if (/(^|-)(claude|anthropic|anthropics)($|-)/.test(n)) return { severity: 'warning', message: `name "${name}" reads as one of Anthropic's own` };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return { severity: 'warning', message: `name "${name}" is not kebab-case` };
  return undefined;
}

export const claudeRules: Rules = ({ plugin: p }) => {
  const file = '.claude-plugin/plugin.json';
  const out: Finding[] = [];
  const f = (rule: string, severity: Finding['severity'], message: string, anchor = ''): Finding => ({ rule, severity, scope: 'claude', file, message, ref: `${CLAUDE_MANIFEST}${anchor}` });
  const dir = path.join(p.root, '.claude-plugin');
  if (fs.existsSync(dir)) {
    for (const e of fs.readdirSync(dir)) {
      if (!['plugin.json', 'marketplace.json'].includes(e) && !/^icon\.(png|svg)$/.test(e)) out.push({ ...f('claude.layout', 'error', `.claude-plugin/${e}: only plugin.json belongs in .claude-plugin/; put components at the plugin root`, '#manifest-file'), file: `.claude-plugin/${e}` });
    }
  }
  if (!p.claude.exists) return out;
  if (p.claude.error) return [...out, f('claude.manifest-json', 'error', `cannot parse: ${p.claude.error}`)];
  const m = p.claude.data!;
  if (typeof m.name !== 'string') out.push(f('claude.name', 'error', '"name" is required', '#name'));
  else { const n = claudeNameProblem(m.name); if (n) out.push(f('claude.name', n.severity, n.message, '#name')); }
  for (const key of ['description', 'version'] as const) if (m[key] === undefined) out.push(f(`claude.${key}`, 'warning', `no "${key}"`));
  if (m.author !== undefined && (typeof m.author !== 'object' || typeof m.author.name !== 'string')) out.push(f('claude.author', 'error', 'author must be an object with a "name" string'));
  const pathOpts = { rule: 'claude.path', ref: `${CLAUDE_MANIFEST}#path-rules`, dotSlash: true };
  for (const key of ['skills', 'agents', 'outputStyles', 'workflows'] as const) {
    out.push(...fieldPaths(p, 'claude', file, key, m[key], { ...pathOpts, kind: key === 'skills' ? 'dir' : undefined }));
  }
  if (Array.isArray(m.agents) || typeof m.agents === 'string') for (const a of paths(m.agents)) if (typeof a === 'string' && !a.endsWith('.md')) out.push(f('claude.agents', 'error', `agents: "${a}" must be a .md file; directories are not accepted`));
  for (const key of ['commands', 'hooks', 'mcpServers', 'lspServers'] as const) {
    const v = m[key];
    if (typeof v === 'string' || Array.isArray(v)) out.push(...fieldPaths(p, 'claude', file, key, Array.isArray(v) ? v.filter((x) => typeof x === 'string') : v, pathOpts));
  }
  if (m.experimental && typeof m.experimental === 'object') {
    for (const key of ['themes', 'monitors', 'evals'] as const) if (typeof m.experimental[key] === 'string' || Array.isArray(m.experimental[key])) out.push(...fieldPaths(p, 'claude', file, `experimental.${key}`, m.experimental[key], pathOpts));
  }
  for (const key of ['themes', 'monitors'] as const) if (m[key] !== undefined) out.push(f('claude.experimental', 'warning', `top-level "${key}" moved under "experimental.${key}"`));
  return out;
};

// ---------------------------------------------------------------- Codex
export const codexRules: Rules = ({ plugin: p }) => {
  const out: Finding[] = [];
  const openai = p.core.data?.extensions?.['com.openai'] as Json | undefined;
  const file = openai ? 'plugin.json' : '.codex-plugin/plugin.json';
  const f = (rule: string, severity: Finding['severity'], message: string, at = file): Finding => ({ rule, severity, scope: 'codex', file: at, message, ref: CODEX_DOCS });
  if (p.codex.error) out.push(f('codex.manifest-json', 'error', `cannot parse: ${p.codex.error}`, '.codex-plugin/plugin.json'));
  if (openai && p.codex.exists) out.push(f('codex.overlay-ignored', 'warning', '.codex-plugin/plugin.json is a fallback used only when plugin.json has no extensions.com.openai; it is ignored', '.codex-plugin/plugin.json'));
  const dir = path.join(p.root, '.codex-plugin');
  if (fs.existsSync(dir)) for (const e of fs.readdirSync(dir)) if (e !== 'plugin.json') out.push(f('codex.layout', 'error', `.codex-plugin/${e}: keep only plugin.json in .codex-plugin/`, `.codex-plugin/${e}`));
  if (typeof p.core.data?.$schema === 'string' && !p.core.data.$schema.includes('/1.0.0/')) {
    out.push(f('codex.schema-version', 'warning', 'Codex CLI 0.167 rejects this plugin.json ("missing or invalid plugin.json"); it accepts Agent Plugins 1.0.0 — use https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', 'plugin.json'));
  }
  const ext = openai ?? p.codex.data;
  if (!ext) return out;
  const opts = { rule: 'codex.path', ref: CODEX_DOCS, dotSlash: true };
  for (const key of ['apps', 'hooks', 'onboardingSkill'] as const) if (ext[key] !== undefined) out.push(...fieldPaths(p, 'codex', file, key, ext[key], opts));
  const ui = ext.interface as Json | undefined;
  if (ui) {
    for (const key of ['composerIcon', 'logo'] as const) if (ui[key] !== undefined) out.push(...fieldPaths(p, 'codex', file, `interface.${key}`, ui[key], { ...opts, kind: 'file' }));
    if (ui.defaultPrompt !== undefined && !(Array.isArray(ui.defaultPrompt) && ui.defaultPrompt.every((s: unknown) => typeof s === 'string'))) out.push(f('codex.interface', 'error', 'interface.defaultPrompt must be an array of strings'));
    if (ui.brandColor !== undefined && !/^#[0-9a-f]{6}$/i.test(String(ui.brandColor))) out.push(f('codex.interface', 'warning', 'interface.brandColor should be a #RRGGBB color'));
  }
  return out;
};

// ---------------------------------------------------------------- Cursor
const CURSOR_NAME = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

function frontmatterFiles(p: Plugin, files: string[], kind: string, check: (fm: Json, file: string) => Finding[]): Finding[] {
  return files.flatMap((file) => {
    const fm = frontmatter(fs.readFileSync(path.join(p.root, file), 'utf8'));
    if (fm.error) return [{ rule: `cursor.${kind}`, severity: 'error' as const, scope: 'cursor' as const, file, message: `${fm.error}; ${kind} files need YAML frontmatter`, ref: CURSOR_DOCS }];
    return check(fm.data!, file);
  });
}

export const cursorRules: Rules = ({ plugin: p }) => {
  const out: Finding[] = [];
  const file = '.cursor-plugin/plugin.json';
  const f = (rule: string, severity: Finding['severity'], message: string, at = file): Finding => ({ rule, severity, scope: 'cursor', file: at, message, ref: CURSOR_DOCS });
  if (p.cursor.error) out.push(f('cursor.manifest-json', 'error', `cannot parse: ${p.cursor.error}`));
  const m = p.cursor.data;
  if (m) {
    if (typeof m.name !== 'string' || !CURSOR_NAME.test(m.name)) out.push(f('cursor.name', 'error', 'name: lowercase kebab-case (letters, digits, hyphens, periods), alphanumeric at both ends'));
    if (m.author !== undefined && (typeof m.author !== 'object' || typeof m.author.name !== 'string')) out.push(f('cursor.author', 'error', 'author must be an object with a "name" string'));
    const opts = { rule: 'cursor.path', ref: CURSOR_DOCS };
    for (const key of ['rules', 'agents', 'skills', 'commands'] as const) out.push(...fieldPaths(p, 'cursor', file, key, m[key], opts));
    for (const key of ['hooks', 'mcpServers'] as const) if (typeof m[key] === 'string') out.push(...fieldPaths(p, 'cursor', file, key, m[key], opts));
    if (typeof m.logo === 'string' && !/^https?:/.test(m.logo)) out.push(...fieldPaths(p, 'cursor', file, 'logo', m.logo, { ...opts, kind: 'file' }));
  }
  out.push(...frontmatterFiles(p, p.files.rules, 'rule', (fm, at) => {
    const r: Finding[] = [];
    if (typeof fm.description !== 'string' || !fm.description) r.push(f('cursor.rule', 'warning', 'rule has no description', at));
    if (fm.alwaysApply !== undefined && typeof fm.alwaysApply !== 'boolean') r.push(f('cursor.rule', 'error', 'alwaysApply must be true or false', at));
    if (fm.globs !== undefined && typeof fm.globs !== 'string' && !Array.isArray(fm.globs)) r.push(f('cursor.rule', 'error', 'globs must be a string or a list', at));
    return r;
  }));
  // Cursor does not expand ${PLUGIN_ROOT} / ${PLUGIN_DATA} in mcp.json.
  const mcpText = p.mcp.exists && !p.mcp.error ? JSON.stringify(p.mcp.data) : '';
  if (/\$\{PLUGIN_(ROOT|DATA)\}/.test(mcpText)) out.push(f('cursor.mcp-placeholder', 'warning', 'Cursor does not expand ${PLUGIN_ROOT} or ${PLUGIN_DATA} in mcp.json; use ./-relative command and cwd', 'mcp.json'));
  return out;
};

/** Claude marketplace in this repo: entries pointing at this plugin should use its manifest name. */
export function marketplaceEntries(p: Plugin): { file: string; entry: Json }[] {
  const out: { file: string; entry: Json }[] = [];
  for (let dir = p.root, i = 0; i < 4; i++, dir = path.dirname(dir)) {
    for (const relFile of ['.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json', '.cursor-plugin/marketplace.json']) {
      const mk = readJson(path.join(dir, relFile));
      for (const entry of (mk.data?.plugins ?? []) as Json[]) {
        const src = typeof entry.source === 'string' ? entry.source : entry.source?.path;
        if (typeof src === 'string' && path.resolve(dir, src) === p.root) out.push({ file: path.relative(p.root, path.join(dir, relFile)), entry });
      }
    }
    if (fs.existsSync(path.join(dir, '.git'))) break;
  }
  return out;
}

export const clientRules: Record<'pi' | 'claude' | 'codex' | 'cursor', Rules> = { pi: piRules, claude: claudeRules, codex: codexRules, cursor: cursorRules };
export { rel };
