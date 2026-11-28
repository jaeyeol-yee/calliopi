// Align each client's manifest with the portable plugin.json: name, version, description and the
// shared metadata. plugin.json is the source; a missing one is created from the Claude manifest.
import fs from 'node:fs';
import path from 'node:path';
import { schemaId, PORTABLE } from '#lib/lint/core.ts';
import type { Json, Plugin } from '#lib/model.ts';
import type { Client } from '#lib/clients/detect.ts';
import { manifests } from '#lib/scaffold.ts';

export type Change = { file: string; field: string; from: unknown; to: unknown };
export type SyncPlan = { changes: Change[]; writes: Record<string, Json> };

const SHARED = ['version', 'description', 'license', 'homepage', 'repository', 'keywords'] as const;

/** The source of truth: plugin.json, else the Claude or Cursor manifest, else package.json. */
export function source(p: Plugin): { file: string; data: Json } | undefined {
  for (const [file, j] of [['plugin.json', p.core], ['.claude-plugin/plugin.json', p.claude], ['.cursor-plugin/plugin.json', p.cursor], ['package.json', p.pkg]] as const) {
    if (j.data && typeof j.data.name === 'string') return { file, data: j.data };
  }
  return undefined;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** package.json `repository` may be an object; compare its url. */
const repoUrl = (v: unknown) => v && typeof v === 'object' ? (v as Json).url : v;

/** Manifest files a client needs and the plugin lacks. Root plugin.json serves Codex and Cursor. */
const NEEDS: Record<Client, string> = { pi: 'package.json', claude: '.claude-plugin/plugin.json', codex: 'plugin.json', cursor: 'plugin.json' };

/**
 * Align every manifest with plugin.json; with `create`, first write the manifests those clients
 * lack (from the source manifest's name, version and description).
 */
export function planSync(p: Plugin, create: Client[] = []): SyncPlan {
  const src = source(p);
  if (!src) throw new Error('no manifest with a name to sync from');
  const want: Json = { name: src.data.name };
  for (const k of SHARED) if (src.data[k] !== undefined) want[k] = k === 'repository' ? repoUrl(src.data[k]) : src.data[k];
  if (src.data.author && typeof src.data.author === 'object') want.author = src.data.author;
  const changes: Change[] = [];
  const writes: Record<string, Json> = {};
  const exists = (f: string) => fs.existsSync(path.join(p.root, f));
  const missing = [...new Set(create.map((c) => NEEDS[c]))].filter((f) => !exists(f) && f !== 'plugin.json');
  if (missing.length) {
    const made = manifests({ name: want.name, version: want.version ?? '0.1.0', description: want.description ?? '' }, create);
    for (const f of missing) {
      const data = JSON.parse(made[f]!);
      if (f === 'package.json') {
        // Declare only what the plugin has.
        const pi: Json = {};
        for (const d of ['extensions', 'skills', 'prompts', 'themes']) if (exists(d)) pi[d] = [`./${d}`];
        data.pi = pi;
        data.files = ['plugin.json', '.claude-plugin', '.cursor-plugin', '.codex-plugin', '.agents', 'skills', 'extensions', 'prompts', 'themes', 'agents', 'commands', 'hooks', 'rules', 'mcp.json', '.mcp.json', 'README.md', 'CHANGELOG.md', 'LICENSE'].filter((f) => exists(f) || f === 'plugin.json'); // sync writes plugin.json when missing
        for (const k of ['license', 'repository', 'homepage', 'keywords'] as const) if (want[k] !== undefined) data[k] = k === 'keywords' ? [...new Set(['pi-package', ...want.keywords])] : want[k];
        if (!exists('extensions')) delete data.peerDependencies;
        delete data.type;
      }
      changes.push({ file: f, field: '(new file)', from: undefined, to: data.name });
      writes[f] = data;
    }
  }
  const update = (file: string, cur: Json, fields: Json) => {
    const next = { ...cur };
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined || same(k === 'repository' ? repoUrl(cur[k]) : cur[k], v)) continue;
      changes.push({ file, field: k, from: cur[k], to: v });
      next[k] = k === 'repository' && cur[k] && typeof cur[k] === 'object' ? { ...cur[k], url: v } : v;
    }
    if (!same(next, cur)) writes[file] = next;
  };
  if (!p.core.exists) {
    const core: Json = { $schema: schemaId('plugin', PORTABLE), ...want };
    changes.push({ file: 'plugin.json', field: '(new file)', from: undefined, to: core.name });
    writes['plugin.json'] = core;
  } else if (p.core.data && src.file !== 'plugin.json') update('plugin.json', p.core.data, want);
  if (p.claude.data && src.file !== '.claude-plugin/plugin.json') update('.claude-plugin/plugin.json', p.claude.data, { ...want, author: want.author ?? p.claude.data.author });
  if (p.cursor.data && src.file !== '.cursor-plugin/plugin.json') update('.cursor-plugin/plugin.json', p.cursor.data, want);
  if (p.codex.data) update('.codex-plugin/plugin.json', p.codex.data, { name: want.name, version: want.version, description: want.description });
  if (p.pkg.data && src.file !== 'package.json') {
    // Keep an npm scope; only the bare name follows. npm authors are a string or an object.
    const cur = p.pkg.data;
    const scope = typeof cur.name === 'string' ? /^(@[^/]+\/)/.exec(cur.name)?.[1] ?? '' : '';
    const { author: _a, ...rest } = want;
    // Pi lists packages by the pi-package keyword; keep it whatever plugin.json says.
    const keywords = rest.keywords ? [...new Set(['pi-package', ...rest.keywords])] : undefined;
    update('package.json', cur, { ...rest, ...(keywords ? { keywords } : {}), name: `${scope}${want.name}` });
  }
  return { changes, writes };
}

export function applySync(root: string, plan: SyncPlan) {
  for (const [file, data] of Object.entries(plan.writes)) {
    const abs = path.join(root, file);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`);
  }
}
