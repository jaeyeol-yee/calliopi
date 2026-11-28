// Find each client's CLI (a PATH lookup, like `which`) and its configuration home. Whether the CLI
// actually runs shows when a command calls it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CLIENTS = ['pi', 'claude', 'codex', 'cursor'] as const;
export type Client = typeof CLIENTS[number];

/** Executable names tried in order, and the env var that overrides the path. */
const BINARIES: Record<Client, { names: string[]; env: string }> = {
  pi: { names: ['pi'], env: 'PLUGSMITH_PI_BIN' },
  claude: { names: ['claude'], env: 'PLUGSMITH_CLAUDE_BIN' },
  codex: { names: ['codex'], env: 'PLUGSMITH_CODEX_BIN' },
  cursor: { names: ['cursor-agent', 'agent'], env: 'PLUGSMITH_CURSOR_BIN' },
};

export type Detected = {
  client: Client;
  /** On PATH (or set through the override env var). */
  found: boolean;
  bin?: string;
  /** Where the client keeps its user configuration. */
  home: string;
};

export type Env = Record<string, string | undefined>;

export function clientHome(client: Client, env: Env = process.env): string {
  const home = env.HOME ?? os.homedir();
  switch (client) {
    case 'pi': return env.PI_CODING_AGENT_DIR ?? path.join(home, '.pi', 'agent');
    case 'claude': return env.CLAUDE_CONFIG_DIR ?? path.join(home, '.claude');
    case 'codex': return env.CODEX_HOME ?? path.join(home, '.codex');
    case 'cursor': return path.join(home, '.cursor');
  }
}

/** First executable file named `name` on PATH. */
export function which(name: string, env: Env = process.env): string | undefined {
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    const file = path.join(dir, name);
    try { fs.accessSync(file, fs.constants.X_OK); if (fs.statSync(file).isFile()) return file; } catch { /* next */ }
  }
  return undefined;
}

export function detect(client: Client, env: Env = process.env): Detected {
  const spec = BINARIES[client];
  const bin = env[spec.env] || spec.names.map((n) => which(n, env)).find(Boolean);
  return { client, found: Boolean(bin), bin, home: clientHome(client, env) };
}

export function detectAll(clients: readonly Client[] = CLIENTS, env: Env = process.env): Detected[] {
  return clients.map((c) => detect(c, env));
}
