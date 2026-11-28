// Find each client's CLI and its configuration home. A CLI can be on PATH yet fail to run (for
// example a version-manager shim with no version selected); that counts as `broken`, not present.
import { spawnSync } from 'node:child_process';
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
  /** `ok`: runs; `broken`: found but `--version` failed; `missing`: not found. */
  state: 'ok' | 'broken' | 'missing';
  bin?: string;
  version?: string;
  problem?: string;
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
  const home = clientHome(client, env);
  const spec = BINARIES[client];
  const bin = env[spec.env] || spec.names.map((n) => which(n, env)).find(Boolean);
  if (!bin) return { client, state: 'missing', home };
  const r = spawnSync(bin, ['--version'], { env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 20_000 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (r.status !== 0 || r.error) {
    const problem = (r.error?.message ?? out.split('\n')[0] ?? `exit ${r.status}`).slice(0, 200);
    return { client, state: 'broken', bin, home, problem };
  }
  const version = out.split('\n')[0]!.replace(/^(codex-cli|cursor-agent)\s+/, '').replace(/\s*\(.*\)$/, '').trim();
  return { client, state: 'ok', bin, version, home };
}

export function detectAll(clients: readonly Client[] = CLIENTS, env: Env = process.env): Detected[] {
  return clients.map((c) => detect(c, env));
}
