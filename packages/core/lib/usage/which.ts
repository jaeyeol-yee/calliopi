// Whether a command is on PATH, through UsageEnv so tests can fake the machine.
import path from 'node:path';
import type { UsageEnv } from '#lib/usage/types.ts';

/** The command's full path on PATH, or undefined. */
export function onPath(env: Pick<UsageEnv, 'env' | 'exists'>, command: string): string | undefined {
  for (const dir of (env.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    const file = path.join(dir, command);
    if (env.exists(file)) return file;
  }
  return undefined;
}
