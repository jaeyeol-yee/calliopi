import fs from 'node:fs';
import { register, target, emit, approve, type Io } from '#lib/cli.ts';
import { lint } from '#lib/lint/index.ts';
import { readPlugin, targets, type Plugin } from '#lib/model.ts';
import { apply, newCtx, planners, remove, copyPlugin, cli, staleEntries, type Plan } from '#lib/install.ts';
import { findEntries, type Entry } from '#lib/journal.ts';
import { cursorLocal } from '#lib/clients/state.ts';
import type { Options } from '#lib/args.ts';
import type { Client } from '#lib/clients/detect.ts';

const formatPlan = (plans: Plan[]) => plans.map((pl) => [
  `${pl.client} (${pl.name}, ${pl.scope})${pl.blocked ? ` — skipped: ${pl.blocked}` : pl.actions.length ? '' : ' — already in place'}`,
  ...pl.actions.map((a) => `  • ${a.text}`),
  ...pl.notes.map((n) => `  ! ${n}`),
].join('\n')).join('\n');

const clientsOf = (o: Options, p: Plugin) => o.clients ?? targets(p);

register('install', {
  summary: 'install the working copy in each client, replacing installed copies of the same plugin (backed up, undone by uninstall)',
  usage: 'install [path] [--client …] [--local] [--yes] [--dry-run] [--force]',
  async run(o, io) {
    const root = target(o, io);
    const p = readPlugin(root);
    const clients = clientsOf(o, p);
    const report = lint(root, { clients, env: io.env, external: false });
    if (report.counts.error && !o.force) {
      io.err(`lint found ${report.counts.error} error(s); fix them or pass --force:\n${report.findings.filter((f) => f.severity === 'error').map((f) => `  ${f.rule} ${f.file ?? ''}: ${f.message}`).join('\n')}`);
      return 1;
    }
    const ctx = newCtx(io.env, io.cwd, o.local);
    const stale = staleEntries(p, io.env, clients, o.local);
    if (stale.length) return replaceStale(o, io, p, clients, ctx, stale);
    const plans = clients.map((c) => planners[c](p, ctx));
    const todo = plans.filter((pl) => !pl.blocked && pl.actions.length);
    const text = formatPlan(plans);
    if (!todo.length) { emit(o, io, { plans: plans.map(strip) }, () => text); return plans.some((pl) => pl.blocked) ? 1 : 0; }
    if (!(await approve(o, io, `plugsmith install ${root}`, text))) {
      emit(o, io, { applied: false, plans: plans.map(strip) }, () => `${text}\n\n${o.dryRun ? 'dry run: nothing changed' : 'not applied'}`);
      return o.dryRun ? 0 : 1;
    }
    const done: string[] = [];
    const ok: Client[] = [];
    let failed = 0;
    for (const pl of todo) {
      try { apply(pl, ctx, p.root); done.push(`${pl.client}: installed`); ok.push(pl.client); }
      catch (e) { failed++; done.push((e as Error).message); }
    }
    emit(o, io, { applied: true, plans: plans.map(strip), results: done }, () => `${text}\n\n${done.join('\n')}\n${reloadHint(ok)}`);
    return failed || plans.some((pl) => pl.blocked) ? 1 : 0;
  },
});

const staleLine = (e: Entry) => `  • undo ${e.client} (${e.name}, ${e.scope}) installed from ${e.source}${fs.existsSync(e.source) ? '' : ' (gone)'}: ${e.steps.length} change(s)`;

/**
 * An earlier install of this checkout under another name or marketplace, or of a moved checkout, is
 * on record: undo it first, then install. Undoing changes what the planners see (Pi settings, the
 * registered marketplaces), so the install plan is worked out after the undo.
 */
async function replaceStale(o: Options, io: Io, p: Plugin, clients: Client[], ctx: ReturnType<typeof newCtx>, stale: Entry[]): Promise<number> {
  const text = [
    'earlier plugsmith installs this one replaces (renamed plugin or marketplace, or moved checkout):',
    ...stale.map(staleLine),
    `then install ${p.root} in ${clients.join(', ')} (the plan is worked out after the undo)`,
  ].join('\n');
  if (!(await approve(o, io, `plugsmith install ${p.root}`, text))) {
    emit(o, io, { applied: false, stale: stale.map((e) => e.id) }, () => `${text}\n\n${o.dryRun ? 'dry run: nothing changed' : 'not applied'}`);
    return o.dryRun ? 0 : 1;
  }
  const done: string[] = [];
  const held = new Set<Client>();
  for (const e of stale) {
    const left = remove(io.env, e, e.source);
    if (left.length) { held.add(e.client); done.push(`${e.client}: undoing ${e.name} from ${e.source} left problems; not installed:\n${left.map((l) => `  ${l}`).join('\n')}`); }
    else done.push(`${e.client}: undid ${e.name} from ${e.source}`);
  }
  const plans = clients.filter((c) => !held.has(c)).map((c) => planners[c](p, ctx));
  const ok: Client[] = [];
  let failed = held.size;
  for (const pl of plans.filter((x) => !x.blocked && x.actions.length)) {
    try { apply(pl, ctx, p.root); done.push(`${pl.client}: installed`); ok.push(pl.client); }
    catch (e) { failed++; done.push((e as Error).message); }
  }
  emit(o, io, { applied: true, stale: stale.map((e) => e.id), plans: plans.map(strip), results: done }, () => `${text}\n\n${formatPlan(plans)}\n\n${done.join('\n')}\n${reloadHint(ok)}`);
  return failed || plans.some((pl) => pl.blocked) ? 1 : 0;
}

const strip = (pl: Plan) => ({ client: pl.client, name: pl.name, scope: pl.scope, blocked: pl.blocked, actions: pl.actions.map((a) => a.text), notes: pl.notes, replaced: pl.replaced });

const reloadHint = (clients: Client[]) => [
  clients.includes('pi') ? 'pi: /reload (or /cl-plugsmith reload) in running sessions' : '',
  clients.includes('claude') ? 'claude: /reload-plugins in running sessions' : '',
  clients.includes('codex') ? 'codex: start a new session' : '',
  clients.includes('cursor') ? 'cursor: Developer: Reload Window' : '',
].filter(Boolean).join('\n');

register('uninstall', {
  summary: 'undo plugsmith install: remove the working copy and restore what it replaced',
  usage: 'uninstall [path] [--client …] [--yes] [--dry-run]',
  async run(o, io) {
    const root = target(o, io);
    const entries = findEntries(io.env, root).filter((e) => !o.clients || o.clients.includes(e.client));
    if (!entries.length) { io.out(`nothing to undo: plugsmith has no install of ${root} on record`); return 0; }
    const plan = entries.map((e) => `${e.client} (${e.name}, ${e.scope}): ${e.steps.length} change(s) to undo${e.replaced.length ? `; restores ${e.replaced.map((r) => r.version ? `${r.id} ${r.version}` : r.id).join(', ')}` : ''}`).join('\n');
    if (!(await approve(o, io, `plugsmith uninstall ${root}`, plan))) { io.out(`${plan}\n\n${o.dryRun ? 'dry run: nothing changed' : 'not applied'}`); return o.dryRun ? 0 : 1; }
    const lines: string[] = [];
    let problems = 0;
    for (const e of entries) {
      const left = remove(io.env, e);
      problems += left.length;
      lines.push(left.length ? `${e.client}: undone with problems:\n${left.map((l) => `  ${l}`).join('\n')}` : `${e.client}: restored`);
    }
    emit(o, io, { results: lines }, () => `${plan}\n\n${lines.join('\n')}`);
    return problems ? 1 : 0;
  },
});

register('reload', {
  summary: 'lint, then refresh copies (Codex, Cursor) and reload Pi; says how to reload the others',
  usage: 'reload [path] [--client …]',
  async run(o, io) {
    const root = target(o, io);
    const p = readPlugin(root);
    const r = lint(root, { clients: clientsOf(o, p), env: io.env, external: false });
    const lines = [`lint: ${r.counts.error} error(s), ${r.counts.warning} warning(s)`];
    if (r.counts.error) { io.out(`${lines[0]}\n${r.findings.filter((f) => f.severity === 'error').map((f) => `  ${f.rule} ${f.file ?? ''}: ${f.message}`).join('\n')}\nnot reloaded`); return 1; }
    for (const e of findEntries(io.env, p.root).filter((x) => !o.clients || o.clients.includes(x.client))) {
      if (e.client === 'cursor') { copyPlugin(p.root, cursorLocal(io.env, e.name)); lines.push('cursor: copied again; run Developer: Reload Window'); }
      if (e.client === 'codex') {
        const add = e.steps.find((st) => st.kind === 'cli' && st.argv[1] === 'plugin' && st.argv[2] === 'add');
        try { if (add?.kind === 'cli') cli('codex', io.env, add.argv.slice(1)); lines.push('codex: re-added; start a new session'); }
        catch (err) { lines.push(`codex: ${(err as Error).message}`); }
      }
      if (e.client === 'claude') lines.push('claude: loads the working copy in place; run /reload-plugins');
    }
    if (io.reload) { lines.push('pi: reloading'); io.out(lines.join('\n')); await io.reload(); return 0; }
    lines.push('pi: run /reload in running sessions');
    io.out(lines.join('\n'));
    return 0;
  },
});

export type { Io };
