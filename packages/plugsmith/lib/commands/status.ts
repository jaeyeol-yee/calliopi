import path from 'node:path';
import { register, target, emit } from '#lib/cli.ts';
import { detect } from '#lib/clients/detect.ts';
import { copies, CONFLICT, type Copy } from '#lib/clients/state.ts';
import { findEntries } from '#lib/journal.ts';
import { nameFor, readPlugin, targets, versionFor } from '#lib/model.ts';

export type ClientStatus = {
  client: string;
  name?: string;
  cli: string;
  copies: (Copy & { dev: boolean })[];
  /** plugsmith install is in effect (journal). */
  installed: boolean;
  version?: string;
  notes: string[];
};

register('status', {
  summary: 'per client: installed copies of this plugin, which is the development copy, versions, conflicts',
  usage: 'status [path] [--client …]',
  async run(o, io) {
    const p = readPlugin(target(o, io));
    const clients = o.clients ?? targets(p);
    const result: ClientStatus[] = clients.map((client) => {
      const name = nameFor(p, client);
      const d = detect(client, io.env);
      const version = versionFor(p, client);
      if (!name) return { client, cli: d.bin ?? '-', copies: [], installed: false, version, notes: ['no manifest for this client (plugsmith create or add one)'] };
      const list = copies(client, name, io.env, io.cwd).map((c) => ({ ...c, dev: Boolean(c.path && path.resolve(c.path) === p.root) }));
      const installed = findEntries(io.env, p.root, client).length > 0;
      const notes: string[] = [];
      const on = list.filter((c) => c.enabled);
      if (on.length > 1) notes.push(`${on.length} copies enabled: ${CONFLICT[client]}`);
      for (const c of on) if (!c.dev && c.version && version && c.version !== version && !['unknown'].includes(c.version)) notes.push(`${c.id} is ${c.version}; this checkout is ${version}`);
      if (client === 'claude' && !d.found) notes.push('claude not on PATH; installed copies not read');
      if (installed && !list.some((c) => c.dev) && client !== 'claude' && client !== 'codex') notes.push('journal says installed, but no copy points here any more');
      return { client, name, cli: d.bin ?? '-', copies: list, installed, version, notes };
    });
    emit(o, io, { root: p.root, clients: result }, () => [
      p.root,
      ...result.flatMap((r) => [
        `${r.client} — ${r.name ?? '?'}${r.version ? ` ${r.version}` : ''}${r.installed ? ' · development copy installed by plugsmith' : ''}${r.cli === '-' ? ' · CLI not found' : ''}`,
        ...(r.copies.length ? r.copies.map((c) => `   ${c.enabled ? 'on ' : 'off'} ${c.id} [${c.scope}]${c.version ? ` ${c.version}` : ''}${c.dev ? ' ← this checkout' : ''}`) : ['   not installed']),
        ...r.notes.map((n) => `   ! ${n}`),
      ]),
    ].join('\n'));
    return 0;
  },
});
