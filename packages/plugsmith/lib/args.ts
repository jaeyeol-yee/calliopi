// Shared option parsing for the CLI and /cl-plugsmith: both pass the same words.
import { CLIENTS, type Client } from '#lib/clients/detect.ts';

/** Clients plugsmith can only check from their known schemas (doctor); it cannot install into them. */
export const CHECK_ONLY = ['grokbot'] as const;
export const TARGETS = [...CLIENTS, ...CHECK_ONLY] as const;
export type Target = typeof TARGETS[number];
export const isClient = (t: string): t is Client => (CLIENTS as readonly string[]).includes(t);

export type Options = {
  command: string;
  positional: string[];
  /** --client, without the check-only clients. */
  clients?: Client[];
  /** --client as given, check-only clients included. */
  targets?: Target[];
  local: boolean;
  json: boolean;
  yes: boolean;
  dryRun: boolean;
  strict: boolean;
  force: boolean;
  /** Any other `--key value` or `--flag`. */
  flags: Record<string, string | true>;
};

const BOOLEAN = new Set(['local', 'json', 'yes', 'dry-run', 'strict', 'force', 'help']);

/** Split a command line the way a shell would for simple quoting. */
export function words(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) out.push(m[1] ?? m[2] ?? m[3]!);
  return out;
}

export function parseClients(value: string): Target[] {
  const list = [...new Set(value.split(',').map((s) => s.trim()).filter(Boolean))];
  for (const c of list) if (!(TARGETS as readonly string[]).includes(c)) throw new Error(`unknown client "${c}" (expected ${TARGETS.join(', ')})`);
  return list as Target[];
}

export function parseArgs(argv: string[]): Options {
  const o: Options = { command: '', positional: [], local: false, json: false, yes: false, dryRun: false, strict: false, force: false, flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-y') { o.yes = true; continue; }
    if (a === '-h') { o.flags.help = true; continue; }
    if (!a.startsWith('--')) { if (!o.command) o.command = a; else o.positional.push(a); continue; }
    const [key, inline] = a.slice(2).split(/=(.*)/s, 2) as [string, string | undefined];
    let value: string | true = true;
    if (inline !== undefined) value = inline;
    else if (!BOOLEAN.has(key) && i + 1 < argv.length && !argv[i + 1]!.startsWith('--')) value = argv[++i]!;
    switch (key) {
      case 'client': if (value === true) throw new Error('--client needs a value'); o.targets = parseClients(value); o.clients = o.targets.filter(isClient); break;
      case 'local': o.local = true; break;
      case 'json': o.json = true; break;
      case 'yes': o.yes = true; break;
      case 'dry-run': o.dryRun = true; break;
      case 'strict': o.strict = true; break;
      case 'force': o.force = true; break;
      default: o.flags[key] = value;
    }
  }
  return o;
}
