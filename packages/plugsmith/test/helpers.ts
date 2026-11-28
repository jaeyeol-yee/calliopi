// Test helpers: temporary plugin trees and an in-memory Io.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Io } from '#lib/cli.ts';

export function tmp(prefix = 'plugsmith-'): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

/** Write `files` (relative path → content; objects become JSON) under a new temp dir. */
export function tree(files: Record<string, string | object>, root = tmp()): string {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  return root;
}

export type Captured = Io & { stdout: string[]; stderr: string[]; asked: string[] };

export function io(cwd: string, env: Record<string, string | undefined> = {}, answer = false): Captured {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const asked: string[] = [];
  return {
    cwd, env: { PATH: process.env.PATH, HOME: cwd, ...env },
    out: (t) => stdout.push(t), err: (t) => stderr.push(t),
    confirm: async (title, body) => { asked.push(`${title}\n${body}`); return answer; },
    stdout, stderr, asked,
  };
}

export const SKILL = (name: string, description = `Does ${name} things. Use when the user asks for ${name}.`) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\nInstructions for ${name}.\n`;

export const CORE_SCHEMA = 'https://agent-plugins.org/schemas/1.1.0/plugin.schema.json';

/** A plugin that passes every layer for all four clients. */
export const good = () => ({
  'plugin.json': { $schema: CORE_SCHEMA, name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.' },
  '.claude-plugin/plugin.json': { name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.', author: { name: 'T' } },
  '.cursor-plugin/plugin.json': { name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.' },
  'package.json': { name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.', keywords: ['pi-package'], pi: { skills: ['./skills'] } },
  'skills/hello/SKILL.md': SKILL('hello'),
});

