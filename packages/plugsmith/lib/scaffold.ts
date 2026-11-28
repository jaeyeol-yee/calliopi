// Files for a new plugin and for each component kind. Every result passes `plugsmith lint`.
import fs from 'node:fs';
import path from 'node:path';
import { CLIENTS, type Client } from '#lib/clients/detect.ts';
import { schemaId } from '#lib/lint/core.ts';
import { validCoreName } from '#lib/lint/core.ts';
import { readJson, type Json } from '#lib/model.ts';

export const KINDS = ['skill', 'mcp', 'pi-extension', 'claude-hook', 'claude-command', 'claude-agent', 'cursor-rule'] as const;
export type Kind = typeof KINDS[number];

/** Which clients a component kind is for. */
export const KIND_CLIENT: Record<Kind, Client[]> = {
  skill: [...CLIENTS], mcp: ['claude', 'codex', 'cursor'], 'pi-extension': ['pi'],
  'claude-hook': ['claude'], 'claude-command': ['claude'], 'claude-agent': ['claude'], 'cursor-rule': ['cursor'],
};

export type Files = Record<string, string>;
const json = (o: unknown) => `${JSON.stringify(o, null, 2)}\n`;

export type Meta = { name: string; description: string; version: string; author?: string };

export function manifests(m: Meta, clients: Client[]): Files {
  const files: Files = {};
  const author = m.author ? { name: m.author } : undefined;
  // The portable manifest is always written: it is the source `sync` aligns the others to.
  files['plugin.json'] = json({ $schema: schemaId('plugin'), name: m.name, version: m.version, description: m.description, ...(author ? { author } : {}), license: 'MIT' });
  if (clients.includes('claude')) files['.claude-plugin/plugin.json'] = json({ name: m.name, version: m.version, description: m.description, author: author ?? { name: m.name }, license: 'MIT' });
  if (clients.includes('cursor')) files['.cursor-plugin/plugin.json'] = json({ name: m.name, version: m.version, description: m.description, ...(author ? { author } : {}), license: 'MIT' });
  if (clients.includes('pi')) {
    files['package.json'] = json({
      name: m.name, version: m.version, description: m.description, type: 'module', license: 'MIT',
      keywords: ['pi-package'],
      pi: { skills: ['./skills'] },
      files: ['plugin.json', '.claude-plugin', '.cursor-plugin', 'skills', 'extensions', 'mcp.json', 'README.md', 'CHANGELOG.md', 'LICENSE'],
      peerDependencies: { '@earendil-works/pi-coding-agent': '*' },
    });
  }
  files['README.md'] = `# ${m.name}\n\n${m.description}\n\nThis plugin works with Pi, Claude Code, Codex and Cursor. It was created with plugsmith; run \`plugsmith lint\` to check it and \`plugsmith install\` to try the working copy in each client.\n`;
  files['CHANGELOG.md'] = `# Changelog\n\n## [${m.version}]\n\n- First version.\n`;
  return files;
}

export function component(kind: Kind, name: string, plugin: string): Files {
  switch (kind) {
    case 'skill':
      return { [`skills/${name}/SKILL.md`]: `---\nname: ${name}\ndescription: Describe what ${name} does and when to use it, with the words a user would say.\n---\n\n# ${name}\n\nStep-by-step instructions for the agent.\n` };
    case 'mcp': {
      const server = { type: 'stdio', command: 'node', args: [`./servers/${name}.js`] };
      return {
        [`servers/${name}.js`]: `#!/usr/bin/env node\n// MCP server "${name}" (stdio). Replace with a real implementation, e.g. @modelcontextprotocol/sdk.\nprocess.stdin.resume();\n`,
        // Portable mcp.json; Claude reads .mcp.json with ${CLAUDE_PLUGIN_ROOT}-rooted paths.
        'mcp.json': json({ $schema: schemaId('mcp'), mcpServers: { [name]: server } }),
        '.mcp.json': json({ mcpServers: { [name]: { command: 'node', args: [`\${CLAUDE_PLUGIN_ROOT}/servers/${name}.js`] } } }),
      };
    }
    case 'pi-extension':
      return { [`extensions/${name}.ts`]: `import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';\n\nexport default function (pi: ExtensionAPI) {\n  pi.registerCommand('${name}', {\n    description: '${plugin}: ${name}',\n    handler: async (_args, ctx) => ctx.ui.notify('${name}', 'info'),\n  });\n}\n` };
    case 'claude-hook':
      return {
        'hooks/hooks.json': json({ hooks: { [name]: [{ hooks: [{ type: 'command', command: `"\${CLAUDE_PLUGIN_ROOT}/hooks/${name}.sh"` }] }] } }),
        [`hooks/${name}.sh`]: '#!/bin/sh\n# Reads the hook event as JSON on stdin.\nexit 0\n',
      };
    case 'claude-command':
      return { [`commands/${name}.md`]: `---\ndescription: ${name} command\n---\n\nWhat the agent does when the user runs /${plugin}:${name}.\n` };
    case 'claude-agent':
      return { [`agents/${name}.md`]: `---\nname: ${name}\ndescription: When to delegate to ${name}.\n---\n\nSystem prompt for ${name}.\n` };
    case 'cursor-rule':
      return { [`rules/${name}.mdc`]: `---\ndescription: ${name}\nalwaysApply: false\n---\n\nRule text.\n` };
  }
}

/** Merge generated JSON into an existing file (objects deep-merged one level for mcpServers/hooks/pi). */
function mergeJson(existing: Json, add: Json): Json {
  const out: Json = { ...existing };
  for (const [k, v] of Object.entries(add)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = { ...out[k], ...v };
    else if (!(k in out)) out[k] = v;
  }
  return out;
}

export type Write = { file: string; action: 'create' | 'merge' | 'skip' };

/** Write `files` under root. Existing JSON is merged; other existing files are left alone. */
export function writeFiles(root: string, files: Files, dryRun = false): Write[] {
  const out: Write[] = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    let action: Write['action'] = 'create';
    let text = content;
    if (fs.existsSync(abs)) {
      const cur = readJson(abs);
      if (rel.endsWith('.json') && cur.data) { action = 'merge'; text = json(mergeJson(cur.data, JSON.parse(content))); }
      else action = 'skip';
    }
    out.push({ file: rel, action });
    if (dryRun || action === 'skip') continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text, { mode: rel.endsWith('.sh') || rel.startsWith('servers/') ? 0o755 : 0o644 });
  }
  return out;
}

/** Manifest updates a component needs beyond its files (Pi lists extensions explicitly). */
export function manifestUpdates(root: string, kind: Kind): Files {
  const pkg = readJson(path.join(root, 'package.json'));
  if (kind === 'pi-extension' && pkg.data?.pi) {
    const list: string[] = pkg.data.pi.extensions ?? [];
    if (!list.includes('./extensions')) return { 'package.json': json({ ...pkg.data, pi: { ...pkg.data.pi, extensions: [...list, './extensions'] } }) };
  }
  return {};
}

export const checkName = (name: string) => {
  if (!validCoreName(name) || name.includes('.')) throw new Error(`name "${name}": use lowercase letters, digits and single hyphens (it is the plugin id in every client)`);
};
