import fs from 'node:fs';
import path from 'node:path';
import { register, emit } from '#lib/cli.ts';
import { CLIENTS } from '#lib/clients/detect.ts';
import { KINDS, component, manifests, manifestUpdates, writeFiles, checkName, type Kind, type Files } from '#lib/scaffold.ts';
import { readPlugin } from '#lib/model.ts';
import { lint } from '#lib/lint/index.ts';

const parseKinds = (v: string | true | undefined): Kind[] => {
  if (!v || v === true) return [];
  const list = v.split(',').map((s) => s.trim()).filter(Boolean);
  for (const k of list) if (!(KINDS as readonly string[]).includes(k)) throw new Error(`unknown component "${k}" (expected ${KINDS.join(', ')})`);
  return list as Kind[];
};

register('create', {
  summary: 'new plugin with the Agent Plugins core and each client\'s manifest',
  usage: 'create <name> [--client …] [--with skill,mcp,…] [--description …] [--author …]',
  async run(o, io) {
    const name = o.positional[0];
    if (!name) throw new Error('a name is required');
    checkName(name);
    const root = path.resolve(io.cwd, typeof o.flags.dir === 'string' ? o.flags.dir : name);
    if (fs.existsSync(root) && fs.readdirSync(root).length) throw new Error(`${root} exists and is not empty`);
    const clients = o.clients ?? [...CLIENTS];
    const description = typeof o.flags.description === 'string' ? o.flags.description : `${name}: describe what this plugin does.`;
    const files: Files = manifests({ name, description, version: '0.1.0', author: typeof o.flags.author === 'string' ? o.flags.author : undefined }, clients);
    const kinds = parseKinds(o.flags.with);
    if (!kinds.includes('skill')) kinds.unshift('skill');
    for (const k of kinds) Object.assign(files, component(k, k === 'skill' ? name : k === 'claude-hook' ? 'PostToolUse' : `${name}-${k.replace(/^.*-/, '')}`, name));
    if (kinds.includes('pi-extension') && files['package.json']) {
      const pkg = JSON.parse(files['package.json']);
      pkg.pi.extensions = ['./extensions'];
      files['package.json'] = `${JSON.stringify(pkg, null, 2)}\n`;
    }
    const written = writeFiles(root, files, o.dryRun);
    const report = o.dryRun ? undefined : lint(root, { clients, env: io.env, external: false });
    emit(o, io, { root, clients, files: written, lint: report?.counts }, () => [
      `${o.dryRun ? 'would create' : 'created'} ${root} for ${clients.join(', ')}`,
      ...written.map((w) => `  ${w.file}`),
      report ? `lint: ${report.counts.error} error(s), ${report.counts.warning} warning(s)` : '',
      o.dryRun ? '' : `next: edit skills/${name}/SKILL.md, then plugsmith install ${path.relative(io.cwd, root) || '.'}`,
    ].filter(Boolean).join('\n'));
    return report?.counts.error ? 1 : 0;
  },
});

register('add', {
  summary: 'add a component and update the manifests',
  usage: `add <${KINDS.join('|')}> <name> [path]`,
  async run(o, io) {
    const [kind, name, dir] = o.positional;
    if (!kind || !(KINDS as readonly string[]).includes(kind)) throw new Error(`component kind required: ${KINDS.join(', ')}`);
    if (!name) throw new Error('a component name is required');
    if (kind !== 'claude-hook') checkName(name);
    const root = path.resolve(io.cwd, dir ?? '.');
    const p = readPlugin(root);
    if (!p.core.exists && !p.claude.exists && !p.pkg.exists) throw new Error(`${root} is not a plugin (no plugin.json, .claude-plugin/plugin.json or package.json)`);
    const pluginName = p.core.data?.name ?? p.claude.data?.name ?? p.pkg.data?.name ?? path.basename(root);
    const files = { ...component(kind as Kind, name, pluginName), ...manifestUpdates(root, kind as Kind) };
    const written = writeFiles(root, files, o.dryRun);
    emit(o, io, { root, files: written }, () => [
      `${o.dryRun ? 'would add' : 'added'} ${kind} ${name}`,
      ...written.map((w) => `  ${w.action.padEnd(6)} ${w.file}`),
    ].join('\n'));
    return 0;
  },
});
