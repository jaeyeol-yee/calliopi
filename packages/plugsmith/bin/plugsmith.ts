#!/usr/bin/env node
// plugsmith CLI. Same commands as /cl-plugsmith in Pi.
import readline from 'node:readline/promises';
import { main } from '#lib/commands.ts';

const confirm = async (title: string, body: string) => {
  if (!process.stdin.isTTY) {
    process.stderr.write(`${title}\n${body}\n\nNot a terminal: pass --yes to apply.\n`);
    return false;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try { return /^y(es)?$/i.test((await rl.question(`${title}\n${body}\n\nApply? [y/N] `)).trim()); }
  finally { rl.close(); }
};

process.exitCode = await main(process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  out: (t) => process.stdout.write(t.endsWith('\n') ? t : `${t}\n`),
  err: (t) => process.stderr.write(t.endsWith('\n') ? t : `${t}\n`),
  confirm,
});
