// Command dispatch shared by bin/plugsmith.ts and /cl-plugsmith. A command gets parsed options and
// an Io, writes through it, and returns an exit code. Nothing here touches process.* directly.
import path from 'node:path';
import { parseArgs, isClient, CHECK_ONLY, type Options } from '#lib/args.ts';
import { detectAll, CLIENTS, type Env } from '#lib/clients/detect.ts';

export type Io = {
  cwd: string;
  env: Env;
  out: (text: string) => void;
  err: (text: string) => void;
  /** Ask before a change; resolves false when there is no way to ask. */
  confirm: (title: string, body: string) => Promise<boolean>;
  /** Reload Pi's resources; only set inside Pi. */
  reload?: () => Promise<void>;
};

export type Command = {
  summary: string;
  usage: string;
  run: (o: Options, io: Io) => Promise<number>;
  /** Takes the check-only clients (grokbot) in --client. */
  checkOnly?: boolean;
};

const commands = new Map<string, Command>();
export const register = (name: string, c: Command) => { commands.set(name, c); };

/** Resolve the plugin directory argument against the caller's cwd. */
export const target = (o: Options, io: Io, index = 0) => path.resolve(io.cwd, o.positional[index] ?? '.');

/** Emit either JSON or text. */
export function emit(o: Options, io: Io, json: unknown, text: () => string) {
  io.out(o.json ? JSON.stringify(json, null, 2) : text());
}

/** Confirm a change: --yes skips, --dry-run refuses, otherwise ask. */
export async function approve(o: Options, io: Io, title: string, plan: string): Promise<boolean> {
  if (o.dryRun) return false;
  if (o.yes) return true;
  return io.confirm(title, plan);
}

export function help(): string {
  const rows = [...commands].map(([n, c]) => `  ${c.usage.padEnd(44)} ${c.summary}`);
  return [
    'plugsmith — build one plugin for Pi, Claude Code, Codex and Cursor (and check it for Grok Bot)',
    '',
    'Usage: plugsmith <command> [path] [options]',
    '',
    'Commands:',
    ...rows,
    '',
    'Options:',
    `  --client ${CLIENTS.join(',')}   clients to act on (default: those the plugin targets); doctor also takes ${CHECK_ONLY.join(',')}`,
    '  --local       project scope instead of personal (global) settings',
    '  --json        machine-readable output',
    '  --yes, -y     apply changes without asking',
    '  --dry-run     show the plan, change nothing',
  ].join('\n');
}

register('clients', {
  summary: 'show which client CLIs are on PATH',
  usage: 'clients',
  async run(o, io) {
    const found = detectAll(o.clients ?? CLIENTS, io.env);
    emit(o, io, found, () => found.map((d) =>
      `${d.client.padEnd(7)} ${d.found ? d.bin : '-'}`).join('\n'));
    return 0;
  },
});

export async function main(argv: string[], io: Io): Promise<number> {
  let o: Options;
  try { o = parseArgs(argv); } catch (e) { io.err(`plugsmith: ${(e as Error).message}`); return 2; }
  if (!o.command || o.command === 'help' || o.flags.help && !commands.has(o.command)) { io.out(help()); return 0; }
  const c = commands.get(o.command);
  if (!c) { io.err(`plugsmith: unknown command "${o.command}"\n\n${help()}`); return 2; }
  if (o.flags.help) { io.out(`Usage: plugsmith ${c.usage}\n\n${c.summary}`); return 0; }
  const checkOnly = (o.targets ?? []).filter((t) => !isClient(t));
  if (checkOnly.length && !c.checkOnly) { io.err(`plugsmith ${o.command}: --client ${checkOnly.join(',')}: plugsmith can only check ${checkOnly.length > 1 ? 'these' : 'this client'} (plugsmith doctor)`); return 2; }
  try { return await c.run(o, io); }
  catch (e) { io.err(`plugsmith ${o.command}: ${(e as Error).message}`); return 1; }
}
