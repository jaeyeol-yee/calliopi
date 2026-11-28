// Release checks before publishing: what npm would ship, the changelog, versions, git state.
// Nothing is published or tagged.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { lintPlugin } from '#lib/lint/index.ts';
import { targets, versionFor, type Plugin } from '#lib/model.ts';
import type { Finding } from '#lib/lint/types.ts';

const run = (cmd: string, args: string[], cwd: string) => spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 120_000 });

/** Files `npm pack` would include, or undefined when npm cannot say. */
export function npmFiles(root: string): string[] | undefined {
  const r = run('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], root);
  try { return (JSON.parse(r.stdout)[0].files as { path: string }[]).map((f) => f.path); } catch { return undefined; }
}

/** Paths a plugin declares or relies on, relative to its root (globs and negations skipped). */
export function declared(p: Plugin): string[] {
  const out = new Set<string>();
  const add = (v: unknown) => { for (const s of Array.isArray(v) ? v : [v]) if (typeof s === 'string' && !/[*?!{[]/.test(s) && !/^[+-]/.test(s) && !/^[a-z]+:/.test(s)) out.add(path.posix.normalize(s.replace(/^\.\//, '')).replace(/\/$/, '')); };
  const pi = p.pkg.data?.pi;
  if (pi) for (const k of ['extensions', 'skills', 'prompts', 'themes', 'changelogPath', 'image', 'video']) add(pi[k]);
  for (const f of ['plugin.json', '.claude-plugin/plugin.json', '.cursor-plugin/plugin.json', '.codex-plugin/plugin.json', 'mcp.json', '.mcp.json', 'hooks.json']) if (fs.existsSync(path.join(p.root, f))) out.add(f);
  for (const s of p.skills) out.add(`${s.root}/${s.dir}/SKILL.md`);
  return [...out].filter((x) => x && x !== '.');
}

/** Does the changelog have a heading for this version (`## [1.2.0]`, `## 1.2.0 - …`, `## v1.2.0`)? */
export function changelogHas(text: string, version: string): boolean {
  const v = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^#{1,3}\\s*\\[?v?${v}\\]?(\\s|$)`, 'm').test(text);
}

export function packChecks(p: Plugin): Finding[] {
  const out: Finding[] = [];
  const f = (rule: string, severity: Finding['severity'], message: string, file?: string): Finding => ({ rule, severity, scope: 'cross', file, message });
  const clients = targets(p);
  // Errors from lint block a release too.
  for (const l of lintPlugin(p, clients)) if (l.severity === 'error') out.push({ ...l, rule: `lint:${l.rule}` });
  const version = clients.map((c) => versionFor(p, c)).find(Boolean);
  if (!version) out.push(f('pack.version', 'warning', 'no version in any manifest'));
  const changelog = ['CHANGELOG.md', p.pkg.data?.pi?.changelogPath].filter((x): x is string => typeof x === 'string' && x !== '').map((x) => path.join(p.root, x)).find((x) => fs.existsSync(x));
  if (!changelog) out.push(f('pack.changelog', 'warning', 'no CHANGELOG.md; Pi shows package changelogs after updates'));
  else if (version && !changelogHas(fs.readFileSync(changelog, 'utf8'), version)) out.push(f('pack.changelog-entry', 'error', `${path.relative(p.root, changelog)} has no heading for ${version}`, path.relative(p.root, changelog)));
  if (p.pkg.data) {
    const files = npmFiles(p.root);
    if (!files) out.push(f('pack.npm', 'warning', 'npm pack --dry-run did not run; tarball contents not checked'));
    else {
      const set = new Set(files);
      const has = (d: string) => set.has(d) || files.some((x) => x.startsWith(`${d}/`));
      for (const d of declared(p)) if (fs.existsSync(path.join(p.root, d)) && !has(d)) out.push(f('pack.missing', 'error', `${d} is declared but npm would not ship it (check "files" and .npmignore)`, 'package.json'));
      const big = files.filter((x) => /(^|\/)(\.env|.*\.pem|id_rsa)$/.test(x));
      for (const b of big) out.push(f('pack.secret', 'error', `${b} would be published`, b));
    }
    if (p.pkg.data.private === true) out.push(f('pack.private', 'info', 'package.json is private; npm refuses to publish it', 'package.json'));
  }
  const git = run('git', ['status', '--porcelain', '--', '.'], p.root);
  if (git.status === 0) {
    if (git.stdout.trim()) out.push(f('pack.dirty', 'warning', `uncommitted changes in the plugin directory; Claude, Codex and Cursor install from git:\n${git.stdout.trimEnd().split('\n').slice(0, 5).map((l) => `    ${l}`).join('\n')}`));
    if (version) {
      const name = p.core.data?.name ?? p.claude.data?.name ?? p.pkg.data?.name;
      const tags = run('git', ['tag', '--list', `v${version}`, `${version}`, `${name}--v${version}`, `${name}@${version}`], p.root).stdout.trim();
      if (!tags) out.push(f('pack.tag', 'info', `no git tag for ${version} (v${version} or ${name}--v${version}); claude plugin tag creates one`));
    }
  }
  return out;
}
