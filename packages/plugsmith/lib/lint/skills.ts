// Agent Skills: SKILL.md frontmatter and file references. Spec: https://agentskills.io/specification
import fs from 'node:fs';
import path from 'node:path';
import { rel, inside, type Finding, type Rules } from '#lib/lint/types.ts';
import type { Plugin, Skill } from '#lib/model.ts';

const SPEC = 'https://agentskills.io/specification';
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KNOWN = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools',
  // Client additions that are widely read; reported as info, not unknown.
  'disable-model-invocation', 'argument-hint', 'model', 'user-invocable', 'when_to_use', 'context', 'agent', 'hooks', 'paths', 'version', 'effort', 'shell']);

export function skillFindings(p: Plugin, s: Skill): Finding[] {
  const file = rel(p, s.file);
  const f = (rule: string, severity: Finding['severity'], message: string, anchor = ''): Finding =>
    ({ rule, severity, scope: 'skills', file, message, ref: `${SPEC}${anchor}` });
  if (s.error) return [f('skills.frontmatter', 'error', `${s.error}; clients skip this skill`, '#frontmatter')];
  const fm = s.frontmatter!;
  const out: Finding[] = [];
  if (typeof fm.name !== 'string' || !fm.name) out.push(f('skills.name', 'error', '"name" is required', '#name-field'));
  else {
    if (fm.name.length > 64 || !NAME.test(fm.name)) out.push(f('skills.name', 'error', `name "${fm.name}": 1-64 lowercase letters, digits and single hyphens, no leading or trailing hyphen`, '#name-field'));
    if (fm.name !== s.dir) out.push(f('skills.name-dir', 'error', `name "${fm.name}" must match its directory "${s.dir}" (the Agent Skills spec requires it; Pi and Claude Code tolerate it, stricter clients skip the skill)`, '#name-field'));
  }
  if (typeof fm.description !== 'string' || !fm.description.trim()) out.push(f('skills.description', 'error', '"description" is required; clients do not load a skill without one', '#description-field'));
  else {
    if (fm.description.length > 1024) out.push(f('skills.description', 'error', `description is ${fm.description.length} characters; the limit is 1024`, '#description-field'));
    if (fm.description.length < 40) out.push(f('skills.description-short', 'warning', 'description is very short; say what the skill does and when to use it', '#description-field'));
  }
  if (fm.compatibility !== undefined && (typeof fm.compatibility !== 'string' || fm.compatibility.length < 1 || fm.compatibility.length > 500)) out.push(f('skills.compatibility', 'error', 'compatibility must be 1-500 characters', '#compatibility-field'));
  if (fm.metadata !== undefined && (typeof fm.metadata !== 'object' || Array.isArray(fm.metadata) || Object.values(fm.metadata).some((v) => typeof v !== 'string'))) out.push(f('skills.metadata', 'warning', 'metadata should map string keys to string values', '#metadata-field'));
  if (fm['allowed-tools'] !== undefined && typeof fm['allowed-tools'] !== 'string') out.push(f('skills.allowed-tools', 'warning', 'allowed-tools is a space-separated string', '#allowed-tools-field'));
  for (const key of Object.keys(fm)) if (!KNOWN.has(key)) out.push(f('skills.unknown-field', 'info', `frontmatter field "${key}" is not in the Agent Skills spec; other clients ignore it`, '#frontmatter'));
  const lines = s.body.split('\n').length;
  if (lines > 500) out.push(f('skills.body-length', 'warning', `SKILL.md body is ${lines} lines; keep it under 500 and move detail to references/`, '#progressive-disclosure'));
  // Relative Markdown links must resolve inside the skill directory.
  const dir = path.dirname(s.file);
  const prose = s.body.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
  for (const m of prose.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
    const target = m[1]!;
    if (/^[a-z]+:/i.test(target) || target.startsWith('/')) continue;
    const abs = path.resolve(dir, decodeURI(target));
    if (!inside(p.root, abs)) out.push(f('skills.reference-escape', 'error', `link "${target}" points outside the plugin`, '#file-references'));
    else if (!fs.existsSync(abs)) out.push(f('skills.reference-missing', 'error', `link "${target}" does not exist`, '#file-references'));
  }
  return out;
}

export const skillRules: Rules = ({ plugin: p }) => p.skills.flatMap((s) => skillFindings(p, s));
