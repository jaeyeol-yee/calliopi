import { register, target, emit } from '#lib/cli.ts';
import { lint, formatReport } from '#lib/lint/index.ts';

register('lint', {
  summary: 'static checks: Agent Plugins core, Agent Skills, each client, cross-manifest, duplicates',
  usage: 'lint [path] [--client …] [--strict] [--verbose] [--no-external]',
  async run(o, io) {
    const r = lint(target(o, io), { clients: o.clients, env: io.env, external: !o.flags['no-external'] });
    emit(o, io, r, () => formatReport(r, Boolean(o.flags.verbose)));
    return r.counts.error || (o.strict && r.counts.warning) ? 1 : 0;
  },
});
