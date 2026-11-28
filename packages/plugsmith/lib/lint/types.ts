// A lint finding and helpers shared by the rule modules.
import fs from 'node:fs';
import path from 'node:path';
import type { Client } from '#lib/clients/detect.ts';
import type { Plugin } from '#lib/model.ts';

export type Severity = 'error' | 'warning' | 'info';
/** Which layer a rule belongs to. */
export type Scope = 'core' | 'skills' | Client | 'grokbot' | 'cross' | 'dup';

export type Finding = {
  rule: string;
  severity: Severity;
  scope: Scope;
  /** Path relative to the plugin root. */
  file?: string;
  message: string;
  /** Where the requirement comes from. */
  ref?: string;
};

export type Context = { plugin: Plugin; clients: Client[] };
export type Rules = (ctx: Context) => Finding[];

export const rel = (p: Plugin, file: string) => path.relative(p.root, file) || '.';

/** Does `abs` (after following symlinks) stay inside `root`? Missing paths are checked lexically. */
export function inside(root: string, abs: string): boolean {
  const realRoot = fs.realpathSync(root);
  let target = path.resolve(abs);
  try { target = fs.realpathSync(target); } catch { /* not there; lexical check */ }
  const r = path.relative(realRoot, target);
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
}

export type PathCheck = { problem?: string; abs: string };

/**
 * Check a plugin-relative path from a manifest: `./` prefix (when required), forward slashes,
 * containment, existence and kind.
 */
export function checkPath(root: string, value: unknown, opts: { dotSlash?: boolean; kind?: 'file' | 'dir'; mustExist?: boolean } = {}): PathCheck {
  if (typeof value !== 'string' || !value) return { problem: 'is not a non-empty string', abs: root };
  const abs = path.resolve(root, value);
  if (/^[a-z]+:\/\//i.test(value)) return { abs };
  if (value.includes('\\')) return { problem: `"${value}" contains a backslash; use forward slashes`, abs };
  if (path.isAbsolute(value)) return { problem: `"${value}" is absolute; use a path relative to the plugin root`, abs };
  if (opts.dotSlash && !value.startsWith('./') && value !== '.') return { problem: `"${value}" must start with ./`, abs };
  if (!inside(root, abs)) return { problem: `"${value}" resolves outside the plugin directory`, abs };
  if (opts.mustExist !== false) {
    if (!fs.existsSync(abs)) return { problem: `"${value}" does not exist`, abs };
    const st = fs.statSync(abs);
    if (opts.kind === 'file' && !st.isFile()) return { problem: `"${value}" is not a file`, abs };
    if (opts.kind === 'dir' && !st.isDirectory()) return { problem: `"${value}" is not a directory`, abs };
  }
  return { abs };
}

/** Values of a path-or-array field. */
export const paths = (v: unknown): unknown[] => Array.isArray(v) ? v : v === undefined ? [] : [v];

export const isGlob = (s: string) => /[*?[\]{}!]/.test(s);
