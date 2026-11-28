// Agent Plugins core: root plugin.json, mcp.json, hooks.json, fixed locations and containment.
// Spec: https://agent-plugins.org/specification (1.0.0, 1.1.0). Schemas vendored in schemas/.
import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import type { Json, Plugin } from '#lib/model.ts';
import { checkPath, inside, rel, type Finding, type Rules } from '#lib/lint/types.ts';

const SPEC = 'https://agent-plugins.org/specification';
export const VERSIONS = ['1.0.0', '1.1.0'] as const;
export const LATEST = '1.1.0';
/** What create writes: Codex 0.167 rejects a 1.1.0 plugin.json ("missing or invalid plugin.json"). */
export const PORTABLE = '1.0.0';
export const schemaId = (kind: 'plugin' | 'mcp' | 'hooks', version: string = LATEST) =>
  `https://agent-plugins.org/schemas/${version}/${kind}.schema.json`;

const SCHEMAS = path.join(import.meta.dirname, '..', '..', 'schemas', 'agent-plugins');
const cache = new Map<string, ValidateFunction | null>();
function validator(kind: 'plugin' | 'mcp' | 'hooks', version: string): ValidateFunction | null {
  const key = `${kind}@${version}`;
  if (!cache.has(key)) {
    const file = path.join(SCHEMAS, version, `${kind}.schema.json`);
    if (!fs.existsSync(file)) cache.set(key, null);
    else {
      const ajv = new (Ajv2020 as unknown as typeof Ajv2020.default)({ allErrors: true, strict: false });
      cache.set(key, ajv.compile(JSON.parse(fs.readFileSync(file, 'utf8'))));
    }
  }
  return cache.get(key)!;
}

/** Version from a `$schema` id, if it is one this tool knows. */
export function schemaVersion(id: unknown, kind: 'plugin' | 'mcp' | 'hooks'): string | undefined {
  const m = typeof id === 'string' ? /^https:\/\/agent-plugins\.org\/schemas\/([^/]+)\/(\w+)\.schema\.json$/.exec(id) : null;
  return m && m[2] === kind && (VERSIONS as readonly string[]).includes(m[1]!) ? m[1] : undefined;
}

const describe = (e: ErrorObject) => {
  const at = e.instancePath ? e.instancePath.slice(1).replace(/\//g, '.') : '(top level)';
  if (e.keyword === 'additionalProperties') return `${at}: unknown field "${(e.params as any).additionalProperty}"`;
  if (e.keyword === 'const') return `${at}: must be ${JSON.stringify((e.params as any).allowedValue)}`;
  return `${at}: ${e.message}`;
};

/** Validate `data` against the core schema; unknown top-level fields are warnings (§5.2), the rest errors. */
function schemaFindings(kind: 'plugin' | 'mcp' | 'hooks', data: Json, version: string, file: string, rule: string): Finding[] {
  const v = validator(kind, version);
  if (!v || v(data)) return [];
  const out: Finding[] = [];
  const errors = (v.errors ?? []).filter((e) => !['oneOf', 'anyOf', 'if', 'not'].includes(e.keyword) || (v.errors ?? []).length === 1);
  for (const e of errors) {
    const unknownTop = kind === 'plugin' && e.keyword === 'additionalProperties' && e.instancePath === '';
    out.push({ rule: unknownTop ? 'core.unknown-field' : rule, severity: unknownTop ? 'warning' : 'error', scope: 'core', file, message: describe(e), ref: `${SPEC}#52-manifest-object` });
  }
  return dedupe(out);
}
const dedupe = (fs_: Finding[]) => [...new Map(fs_.map((f) => [`${f.rule}|${f.message}`, f])).values()];

const NAME = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
export const validCoreName = (n: unknown) => typeof n === 'string' && n.length <= 64 && NAME.test(n) && !n.includes('--') && !n.includes('..');

function manifest(p: Plugin): Finding[] {
  const file = 'plugin.json';
  if (p.core.error) return [{ rule: 'core.manifest-json', severity: 'error', scope: 'core', file, message: `cannot parse: ${p.core.error}` }];
  const data = p.core.data!;
  const version = schemaVersion(data.$schema, 'plugin');
  const out: Finding[] = [];
  if (data.$schema === undefined) out.push({ rule: 'core.schema', severity: 'error', scope: 'core', file, message: `"$schema" is required; use "${schemaId('plugin', PORTABLE)}" (Codex rejects later versions)`, ref: `${SPEC}#53-required-fields` });
  else if (!version) out.push({ rule: 'core.schema', severity: 'error', scope: 'core', file, message: `"$schema" ${JSON.stringify(data.$schema)} is not a known Agent Plugins version (${VERSIONS.join(', ')})`, ref: `${SPEC}#52-manifest-object` });
  if (data.name !== undefined && !validCoreName(data.name)) {
    out.push({ rule: 'core.name', severity: 'error', scope: 'core', file, message: `name ${JSON.stringify(data.name)}: 1-64 of a-z 0-9 - ., start and end alphanumeric, no -- or ..`, ref: `${SPEC}#55-plugin-name-constraints` });
  }
  const checked = version ? schemaFindings('plugin', data, version, file, 'core.manifest') : [];
  out.push(...checked.filter((f) => !(f.message.startsWith('name') && out.some((o) => o.rule === 'core.name'))));
  if (!version && data.name === undefined) out.push({ rule: 'core.manifest', severity: 'error', scope: 'core', file, message: '"name" is required' });
  if (data.extensions && typeof data.extensions === 'object') {
    for (const key of Object.keys(data.extensions)) {
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(key)) out.push({ rule: 'core.extension-namespace', severity: 'warning', scope: 'core', file, message: `extensions."${key}" is not a reverse-domain namespace such as com.example`, ref: `${SPEC}#8-client-extensions` });
    }
  }
  return out;
}

function mcp(p: Plugin): Finding[] {
  const file = 'mcp.json';
  if (!p.mcp.exists) return [];
  if (p.mcp.error) return [{ rule: 'core.mcp-json', severity: 'error', scope: 'core', file, message: `cannot parse: ${p.mcp.error}` }];
  const data = p.mcp.data!;
  const out: Finding[] = [];
  const version = schemaVersion(data.$schema, 'mcp');
  if (data.$schema === undefined) out.push({ rule: 'core.mcp-schema', severity: 'warning', scope: 'core', file, message: `no "$schema": Claude Code and Cursor read this mcp.json, but strict Agent Plugins clients reject it; add "${schemaId('mcp', '1.0.0')}" and give each server a "type"`, ref: `${SPEC}#721-discovery-and-configuration` });
  else if (!version) out.push({ rule: 'core.mcp-schema', severity: 'error', scope: 'core', file, message: `"$schema" ${JSON.stringify(data.$schema)} is not a known Agent Plugins version`, ref: `${SPEC}#721-discovery-and-configuration` });
  else out.push(...schemaFindings('mcp', data, version, file, 'core.mcp'));
  for (const [name, server] of Object.entries<Json>(data.mcpServers ?? {})) {
    if (!server || typeof server !== 'object') continue;
    for (const key of ['command', 'cwd'] as const) {
      const v = server[key];
      // Bare tokens (node, npx) are looked up on PATH; anything path-like must stay in the plugin.
      if (typeof v !== 'string' || !(v.startsWith('.') || v.includes('/')) || v.startsWith('${')) continue;
      const c = checkPath(p.root, v, { dotSlash: true, kind: key === 'cwd' ? 'dir' : 'file', mustExist: true });
      if (c.problem && path.isAbsolute(v) && key === 'command') continue;
      if (c.problem) out.push({ rule: 'core.mcp-path', severity: 'error', scope: 'core', file, message: `mcpServers.${name}.${key}: ${c.problem}`, ref: `${SPEC}#41-general-requirements` });
    }
  }
  return out;
}

function hooks(p: Plugin): Finding[] {
  if (!p.hooks.exists) return [];
  const file = 'hooks.json';
  if (p.hooks.error) return [{ rule: 'core.hooks-json', severity: 'error', scope: 'core', file, message: `cannot parse: ${p.hooks.error}` }];
  const version = schemaVersion(p.hooks.data!.$schema, 'hooks');
  if (!version || version === '1.0.0') return [{ rule: 'core.hooks-schema', severity: 'error', scope: 'core', file, message: `hooks.json needs Agent Plugins 1.1.0 or later: "$schema": "${schemaId('hooks', '1.1.0')}"`, ref: `${SPEC}#73-hooks` }];
  const out = schemaFindings('hooks', p.hooks.data!, version, file, 'core.hooks');
  if (p.core.data && schemaVersion(p.core.data.$schema, 'plugin') === '1.0.0') {
    out.push({ rule: 'core.hooks-version', severity: 'warning', scope: 'core', file, message: 'hooks.json is a 1.1.0 component but plugin.json targets 1.0.0; clients on 1.0.0 ignore it' });
  }
  return out;
}

function locations(p: Plugin): Finding[] {
  const out: Finding[] = [];
  const kinds: [string, 'dir' | 'file'][] = [['skills', 'dir'], ['mcp.json', 'file'], ['hooks.json', 'file'], ['plugin.json', 'file']];
  for (const [name, kind] of kinds) {
    const abs = path.join(p.root, name);
    if (!fs.existsSync(abs)) continue;
    const st = fs.statSync(abs);
    if (kind === 'dir' ? !st.isDirectory() : !st.isFile()) out.push({ rule: 'core.location-kind', severity: 'error', scope: 'core', file: name, message: `${name} must be a ${kind === 'dir' ? 'directory' : 'regular file'}`, ref: `${SPEC}#62-missing-locations` });
  }
  return out;
}

/** Symlinks anywhere in the plugin that resolve outside it (§4.1.3). */
function escapes(p: Plugin): Finding[] {
  const out: Finding[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 12) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const abs = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        if (!inside(p.root, abs)) out.push({ rule: 'core.symlink-escape', severity: 'error', scope: 'core', file: rel(p, abs), message: `symlink resolves outside the plugin (${fs.readlinkSync(abs)}); clients reject it`, ref: `${SPEC}#41-general-requirements` });
      } else if (e.isDirectory()) walk(abs, depth + 1);
    }
  };
  walk(p.root, 0);
  return out;
}

export const coreRules: Rules = ({ plugin: p, clients }) => {
  const usesCore = p.core.exists || clients.some((c) => c === 'codex' || c === 'cursor');
  const out: Finding[] = [...locations(p), ...escapes(p)];
  if (!p.core.exists) {
    if (usesCore) out.push({ rule: 'core.missing', severity: 'warning', scope: 'core', file: 'plugin.json', message: 'no root plugin.json; Codex and Cursor read the Agent Plugins manifest first (plugsmith create writes one)', ref: `${SPEC}#41-general-requirements` });
    return out;
  }
  return [...out, ...manifest(p), ...mcp(p), ...hooks(p)];
};
