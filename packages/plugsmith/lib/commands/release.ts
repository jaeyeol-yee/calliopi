import { register, target, emit, approve } from '#lib/cli.ts';
import { readPlugin } from '#lib/model.ts';
import { planSync, applySync } from '#lib/sync.ts';
import { packChecks } from '#lib/pack.ts';

register('sync', {
  summary: 'align name, version, description and metadata of every manifest with plugin.json; --client also writes the manifests those clients lack',
  usage: 'sync [path] [--client …] [--yes] [--dry-run]',
  async run(o, io) {
    const root = target(o, io);
    const plan = planSync(readPlugin(root), o.clients ?? []);
    const text = plan.changes.map((c) => `  ${c.file}: ${c.field} ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`).join('\n');
    if (!plan.changes.length) { emit(o, io, { changes: [] }, () => 'manifests already agree'); return 0; }
    if (!(await approve(o, io, `plugsmith sync ${root}`, text))) {
      emit(o, io, { applied: false, changes: plan.changes }, () => `${text}\n\n${o.dryRun ? 'dry run: nothing changed' : 'not applied'}`);
      return o.dryRun ? 0 : 1;
    }
    applySync(root, plan);
    emit(o, io, { applied: true, changes: plan.changes }, () => `${text}\n\nupdated ${Object.keys(plan.writes).length} file(s)`);
    return 0;
  },
});

register('pack', {
  summary: 'release checks: lint errors, npm tarball contents, changelog entry, git state (publishes nothing)',
  usage: 'pack [path] [--strict]',
  async run(o, io) {
    const findings = packChecks(readPlugin(target(o, io)));
    const errors = findings.filter((f) => f.severity === 'error').length;
    const warnings = findings.filter((f) => f.severity === 'warning').length;
    emit(o, io, { findings }, () => [
      ...findings.map((f) => `${f.severity === 'error' ? '✗' : f.severity === 'warning' ? '!' : '·'} ${f.rule.padEnd(22)} ${f.file ? `${f.file}: ` : ''}${f.message}`),
      `${errors} error(s), ${warnings} warning(s)${errors ? '' : ' — ready to publish'}`,
    ].join('\n'));
    return errors || (o.strict && warnings) ? 1 : 0;
  },
});
