// What plugsmith install changed, so uninstall can put it back and status can say so.
// Kept under the Pi agent directory: ~/.pi/agent/plugsmith/{journal.json,backups/<time>/}.
import fs from 'node:fs';
import path from 'node:path';
import { clientHome, type Client, type Env } from '#lib/clients/detect.ts';
import type { Json } from '#lib/model.ts';

export type Step =
  /** A settings file plugsmith rewrote; `before` is its full prior text (undefined: did not exist). */
  | { kind: 'file'; file: string; before?: string; after: string; backup?: string }
  /** A client CLI call, with the call that reverses it. */
  | { kind: 'cli'; argv: string[]; undo?: string[] }
  /** A directory plugsmith created (Cursor local copy); undo removes it, restoring `backup` if set. */
  | { kind: 'dir'; dir: string; backup?: string };

export type Entry = {
  id: string;
  client: Client;
  /** Plugin identity name in that client. */
  name: string;
  /** The development copy that was installed. */
  source: string;
  scope: 'user' | 'project' | 'local';
  /** What it replaced, as the client named it. */
  replaced: { id: string; version?: string; entry?: Json | string }[];
  steps: Step[];
  at: string;
};

export const dataDir = (env: Env) => path.join(clientHome('pi', env), 'plugsmith');
const journalFile = (env: Env) => path.join(dataDir(env), 'journal.json');

export function readJournal(env: Env): Entry[] {
  try { return JSON.parse(fs.readFileSync(journalFile(env), 'utf8')).entries ?? []; } catch { return []; }
}

export function writeJournal(env: Env, entries: Entry[]) {
  fs.mkdirSync(dataDir(env), { recursive: true });
  const file = journalFile(env);
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
}

/** A new backup directory named after the time; copies `file` there and returns the copy's path. */
export function backup(env: Env, stamp: string, file: string): string | undefined {
  if (!fs.existsSync(file)) return undefined;
  const dir = path.join(dataDir(env), 'backups', stamp);
  const target = path.join(dir, file.replace(/^[/\\]+/, '').replace(/[:\\]/g, '_'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(file, target, { recursive: true });
  return target;
}

export const stampNow = () => new Date().toISOString().replace(/[:.]/g, '-');

export const findEntries = (env: Env, source: string, client?: Client) =>
  readJournal(env).filter((e) => e.source === source && (!client || e.client === client));
