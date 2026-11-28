import fs from 'node:fs';
import path from 'node:path';
import { register, target, emit } from '#lib/cli.ts';
import { detect } from '#lib/clients/detect.ts';
import { copies, CONFLICT, type Copy } from '#lib/clients/state.ts';
import { findEntries, readJournal } from '#lib/journal.ts';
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
      const entries = findEntries(io.env, p.root, client);
      // Ids plugsmith installed for this checkout: copies (Codex cache, Cursor local) do not point here.
      const devIds = new Set(entries.flatMap((e) => e.steps.flatMap((st) =>
        st.kind === 'cli' && st.argv[1] === 'plugin' && (st.argv[2] === 'install' || st.argv[2] === 'add') ? [st.argv[3]!]
        : st.kind === 'dir' && client === 'cursor' ? [`${name}@local`] : [])));
      const list = copies(client, name, io.env, io.cwd).map((c) => ({ ...c, dev: Boolean(c.path && path.resolve(c.path) === p.root) || devIds.has(c.id) }));
      const installed = entries.length > 0;
      const notes: string[] = [];
      const on = list.filter((c) => c.enabled);
      if (on.length > 1) notes.push(`${on.length} copies enabled: ${CONFLICT[client]}`);
      for (const c of on) if (!c.dev && c.version && version && c.version !== version && !['unknown'].includes(c.version)) notes.push(`${c.id} is ${c.version}; this checkout is ${version}`);
      if (client === 'claude' && !d.found) notes.push('claude not on PATH; installed copies not read');
      if (installed && !list.some((c) => c.dev)) notes.push('plugsmith installed this checkout, but that copy is gone; run plugsmith install again');
      for (const e of entries) if (e.name !== name) notes.push(`plugsmith installed this checkout as ${e.name} before the rename; plugsmith install replaces it`);
      for (const e of readJournal(io.env)) if (e.client === client && e.name === name && e.source !== p.root && !fs.existsSync(e.source)) notes.push(`plugsmith installed ${name} from ${e.source}, which is gone (moved?); plugsmith install here replaces it`);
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
