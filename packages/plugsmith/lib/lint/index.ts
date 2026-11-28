// Run every rule layer over a plugin, optionally merge `claude plugin validate`, and report.
import { spawnSync } from 'node:child_process';
import type { Client, Env } from '#lib/clients/detect.ts';
import { detect } from '#lib/clients/detect.ts';
import { readPlugin, targets, type Plugin } from '#lib/model.ts';
import { coreRules } from '#lib/lint/core.ts';
import { skillRules } from '#lib/lint/skills.ts';
import { clientRules } from '#lib/lint/clients.ts';
import { crossRules, dupRules } from '#lib/lint/cross.ts';
import type { Finding, Severity } from '#lib/lint/types.ts';

export type { Finding, Severity } from '#lib/lint/types.ts';

export type Report = {
  root: string;
  clients: Client[];
  findings: Finding[];
  counts: Record<Severity, number>;
  /** External validators that ran, or why they did not. */
  external: { tool: string; ran: boolean; note?: string }[];
};

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function lintPlugin(p: Plugin, clients: Client[] = targets(p)): Finding[] {
  const ctx = { plugin: p, clients };
  const all = [
    ...coreRules(ctx),
    ...skillRules(ctx),
    ...clients.flatMap((c) => clientRules[c](ctx)),
    ...crossRules(ctx),
    ...dupRules(ctx),
  ];
  return [...new Map(all.map((f) => [`${f.rule}|${f.file}|${f.message}`, f])).values()]
    .sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || (a.file ?? '').localeCompare(b.file ?? '') || a.rule.localeCompare(b.rule));
}

/** `claude plugin validate --json`, mapped to findings. Undefined when it could not run. */
export function claudeValidate(root: string, env: Env): Finding[] | { note: string } {
  const d = detect('claude', env);
  if (!d.found) return { note: 'claude not on PATH' };
  const r = spawnSync(d.bin!, ['plugin', 'validate', '--json', root], { env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 60_000 });
  let j: any;
  try { j = JSON.parse(r.stdout); } catch { return { note: `claude plugin validate did not return JSON (exit ${r.status}): ${(r.stderr || r.error?.message || '').split('\n')[0]}` }; }
  const out: Finding[] = [];
  const file = j.manifest?.file ? j.manifest.file.replace(`${root}/`, '') : undefined;
  for (const [list, severity] of [[j.manifest?.errors, 'error'], [j.manifest?.warnings, 'warning']] as const) {
    for (const e of list ?? []) out.push({ rule: 'claude.validate', severity, scope: 'claude', file, message: `${e.path ? `${e.path}: ` : ''}${e.message}`, ref: 'claude plugin validate' });
  }
  for (const c of j.contents ?? []) {
    for (const [list, severity] of [[c.errors, 'error'], [c.warnings, 'warning']] as const) {
      for (const e of list ?? []) out.push({ rule: 'claude.validate', severity, scope: 'claude', file: c.file?.replace(`${root}/`, ''), message: `${e.path ? `${e.path}: ` : ''}${e.message}`, ref: 'claude plugin validate' });
    }
  }
  return out;
}

export function lint(root: string, opts: { clients?: Client[]; env: Env; external?: boolean }): Report {
  const p = readPlugin(root);
  const clients = opts.clients ?? targets(p);
  const findings = lintPlugin(p, clients);
  const external: Report['external'] = [];
  if (opts.external !== false && clients.includes('claude') && p.claude.exists) {
    const r = claudeValidate(p.root, opts.env);
    if (Array.isArray(r)) {
      external.push({ tool: 'claude plugin validate', ran: true });
      // Drop what plugsmith already reports in its own words (missing description/version/author, unknown fields).
      const ours = new Set(findings.filter((f) => f.scope === 'claude').map((f) => f.message.toLowerCase()));
      for (const f of r) if (!/no (description|version|author)|unknown field/i.test(f.message) && !ours.has(f.message.toLowerCase())) findings.push(f);
    } else external.push({ tool: 'claude plugin validate', ran: false, note: r.note });
  }
  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const counts = { error: 0, warning: 0, info: 0 } as Record<Severity, number>;
  for (const f of findings) counts[f.severity]++;
  return { root: p.root, clients, findings, counts, external };
}

export function formatReport(r: Report, verbose = false): string {
  const shown = r.findings.filter((f) => verbose || f.severity !== 'info');
  const mark: Record<Severity, string> = { error: '✗', warning: '!', info: '·' };
  const lines = shown.map((f) => `${mark[f.severity]} ${f.severity.padEnd(7)} ${f.rule.padEnd(26)} ${f.file ? `${f.file}: ` : ''}${f.message}`);
  const ext = r.external.map((e) => e.ran ? `ran ${e.tool}` : `skipped ${e.tool} (${e.note})`);
  const hidden = r.counts.info && !verbose ? ` (${r.counts.info} info hidden; --verbose shows them)` : '';
  return [
    `${r.root} — clients: ${r.clients.join(', ') || 'none'}`,
    ...lines,
    ...ext,
    `${r.counts.error} error(s), ${r.counts.warning} warning(s), ${r.counts.info} info${hidden}`,
  ].join('\n');
}
