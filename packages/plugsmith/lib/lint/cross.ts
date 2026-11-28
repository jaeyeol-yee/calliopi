// Checks across manifests (same plugin described several times) and duplicate component names.
import type { Client } from '#lib/clients/detect.ts';
import { nameFor, versionFor, type Json, type Plugin } from '#lib/model.ts';
import { marketplaceEntries } from '#lib/lint/clients.ts';
import type { Finding, Rules } from '#lib/lint/types.ts';

const LOADING = 'https://code.claude.com/docs/en/plugins/loading#versions-and-updates';

/** Description per manifest, for the clients that read one. */
function descriptionFor(p: Plugin, c: Client): string | undefined {
  switch (c) {
    case 'pi': return p.pkg.data?.description;
    case 'claude': return p.claude.data?.description;
    case 'codex': return p.core.data?.description ?? p.codex.data?.description;
    case 'cursor': return p.cursor.data?.description ?? p.core.data?.description;
  }
}

const manifestOf = (p: Plugin, c: Client) => ({
  pi: 'package.json', claude: '.claude-plugin/plugin.json',
  codex: p.core.exists ? 'plugin.json' : '.codex-plugin/plugin.json',
  cursor: p.cursor.exists ? '.cursor-plugin/plugin.json' : 'plugin.json',
})[c];

function disagree(p: Plugin, clients: Client[], field: 'name' | 'version' | 'description', get: (c: Client) => string | undefined, severity: Finding['severity']): Finding[] {
  const values = clients.map((c) => [c, get(c)] as const).filter(([, v]) => v !== undefined);
  const distinct = new Set(values.map(([, v]) => v));
  if (distinct.size < 2) return [];
  const list = values.map(([c, v]) => `${c} (${manifestOf(p, c)}): ${JSON.stringify(v)}`).join('; ');
  return [{ rule: `cross.${field}`, severity, scope: 'cross', message: `${field} differs between manifests: ${list} (plugsmith sync aligns them)` }];
}

export const crossRules: Rules = ({ plugin: p, clients }) => {
  const out: Finding[] = [];
  // Pi package names may carry an npm scope; compare the bare name.
  const bare = (c: Client) => { const n = nameFor(p, c); return c === 'pi' && n ? n.replace(/^@[^/]+\//, '') : n; };
  const named = clients.filter((c) => c !== 'claude' || p.claude.data?.name);
  out.push(...disagree(p, named, 'name', bare, 'warning'));
  out.push(...disagree(p, clients, 'version', (c) => versionFor(p, c), 'error'));
  out.push(...disagree(p, clients, 'description', (c) => descriptionFor(p, c), 'info'));
  // Claude pins users to a manifest version until it changes.
  if (clients.includes('claude') && p.claude.data?.version !== undefined) {
    out.push({ rule: 'cross.claude-version-pin', severity: 'info', scope: 'claude', file: '.claude-plugin/plugin.json', message: `version "${p.claude.data.version}" pins Claude Code users to that version: bump it with every release, or leave it out so users track commits`, ref: LOADING });
  }
  for (const { file, entry } of marketplaceEntries(p)) {
    const own = /cursor/.test(file) ? nameFor(p, 'cursor') : /\.agents/.test(file) ? nameFor(p, 'codex') : nameFor(p, 'claude');
    if (own && entry.name !== own) out.push({ rule: 'cross.marketplace-name', severity: 'warning', scope: 'cross', file, message: `marketplace entry "${entry.name}" points at this plugin but its manifest name is "${own}"; installs use the entry name, conflicts use the manifest name` });
    if (entry.version !== undefined && p.claude.data?.version !== undefined && entry.version !== p.claude.data.version && /claude/.test(file)) {
      out.push({ rule: 'cross.marketplace-version', severity: 'warning', scope: 'cross', file, message: `marketplace entry version "${entry.version}" differs from plugin.json "${p.claude.data.version}"; the manifest wins` });
    }
  }
  return out;
};

/** Same skill name twice, or the same command/agent name through different directories. */
export const dupRules: Rules = ({ plugin: p }) => {
  const out: Finding[] = [];
  const seen = new Map<string, string>();
  for (const s of p.skills) {
    const name = typeof s.frontmatter?.name === 'string' ? s.frontmatter.name : s.dir;
    const where = `${s.root}/${s.dir}`;
    if (seen.has(name)) out.push({ rule: 'dup.skill', severity: 'warning', scope: 'dup', file: `${where}/SKILL.md`, message: `skill name "${name}" is also declared by ${seen.get(name)}; clients keep the first one found` });
    else seen.set(name, where);
  }
  const base = (f: string) => f.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  const skillNames = new Set(seen.keys());
  for (const c of p.files.commands) if (skillNames.has(base(c))) out.push({ rule: 'dup.command-skill', severity: 'info', scope: 'dup', file: c, message: `command "${base(c)}" has the same name as a skill; Claude shows both under /${base(c)}` });
  const mcpNames = (j: Json | undefined) => Object.keys(j?.mcpServers ?? {});
  const portable = new Set(mcpNames(p.mcp.data));
  for (const n of mcpNames(p.claudeMcp.data)) if (portable.has(n)) out.push({ rule: 'dup.mcp', severity: 'info', scope: 'dup', file: '.mcp.json', message: `MCP server "${n}" is declared in both mcp.json and .mcp.json; Claude loads .mcp.json, Codex and Cursor mcp.json — keep them the same` });
  return out;
};
