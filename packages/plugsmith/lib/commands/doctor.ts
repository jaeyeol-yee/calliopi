import { register, target, emit } from '#lib/cli.ts';
import { doctor, formatDoctor, DOCTOR_TARGETS } from '#lib/doctor.ts';
import { readPlugin } from '#lib/model.ts';

register('doctor', {
  summary: 'per client, Grok Bot included: can it use this plugin, from the known schemas (does not look for the clients)',
  usage: 'doctor [path] [--client …] [--strict]',
  checkOnly: true,
  async run(o, io) {
    const p = readPlugin(target(o, io));
    const list = doctor(p, o.targets ?? DOCTOR_TARGETS);
    emit(o, io, { root: p.root, clients: list }, () => formatDoctor(p.root, list));
    return list.some((d) => d.verdict === 'no' || (o.strict && d.verdict === 'issues')) ? 1 : 0;
  },
});
