// Every command module registers itself on import; import this to get the full CLI.
import '#lib/commands/lint.ts';
export { main, help } from '#lib/cli.ts';
