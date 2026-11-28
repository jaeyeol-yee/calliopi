// Every command module registers itself on import; import this to get the full CLI.
import '#lib/commands/lint.ts';
import '#lib/commands/status.ts';
import '#lib/commands/doctor.ts';
import '#lib/commands/create.ts';
import '#lib/commands/install.ts';
import '#lib/commands/release.ts';
import '#lib/commands/eval.ts';
export { main, help } from '#lib/cli.ts';
