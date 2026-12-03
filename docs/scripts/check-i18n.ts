import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = fileURLToPath(new URL('../', import.meta.url));
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export interface Pair { id: string; en: string; ko: string; ordered?: boolean }

/** Read markers immediately above top-level ATX headings, not examples in fenced code. */
export function readSections(markdown: string, file: string): { ids: string[]; issues: string[] } {
  const lines = markdown.split(/\r?\n/);
  const ids = new Set<string>();
  const issues: string[] = [];
  let fence: string | undefined;
  let frontmatter = lines[0] === '---';
  for (const [index, line] of lines.entries()) {
    if (frontmatter) {
      if (index > 0 && /^(?:---|\.\.\.)\s*$/.test(line)) frontmatter = false;
      continue;
    }
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (closing?.startsWith(fence)) fence = undefined;
      continue;
    }
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (opening) { fence = opening; continue; }
    if (!line.startsWith('<!-- i18n:')) continue;
    const location = `${file}:${index + 1}`;
    const id = /^<!-- i18n:([^ ]+) -->\s*$/.exec(line)?.[1];
    if (!id || !ID.test(id)) {
      issues.push(`${location}: invalid marker; use <!-- i18n:section-id -->`);
    } else if (!/^#{1,6}[ \t]+\S/.test(lines[index + 1] ?? '')) {
      issues.push(`${location}: ${id} must be immediately followed by a heading`);
    } else if (ids.has(id)) {
      issues.push(`${location}: duplicate section ID: ${id}`);
    } else {
      ids.add(id);
    }
  }
  if (!ids.size) issues.push(`${file}: no i18n section IDs found`);
  return { ids: [...ids], issues };
}

export function checkPairs(pairs: readonly Pair[], read: (file: string) => string | undefined): string[] {
  const issues: string[] = [];
  for (const { id, en, ko, ordered } of pairs) {
    const enText = read(en);
    const koText = read(ko);
    if (enText === undefined) issues.push(`${id}: missing page: ${en}`);
    if (koText === undefined) issues.push(`${id}: missing page: ${ko}`);
    if (enText === undefined || koText === undefined) continue;
    const english = readSections(enText, en);
    const korean = readSections(koText, ko);
    issues.push(...english.issues, ...korean.issues);
    if (english.issues.length || korean.issues.length) continue;
    const enOnly = english.ids.filter((key) => !korean.ids.includes(key));
    const koOnly = korean.ids.filter((key) => !english.ids.includes(key));
    if (enOnly.length) issues.push(`${id}: ${ko} is missing IDs from ${en}: ${enOnly.join(', ')}`);
    if (koOnly.length) issues.push(`${id}: ${en} is missing IDs from ${ko}: ${koOnly.join(', ')}`);
    if (ordered && !enOnly.length && !koOnly.length && english.ids.some((key, i) => key !== korean.ids[i])) {
      issues.push(`${id}: section order differs:\n  ${en}: ${english.ids.join(' → ')}\n  ${ko}: ${korean.ids.join(' → ')}`);
    }
  }
  return issues;
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
  const pairs = JSON.parse(fs.readFileSync(path.join(DOCS, 'i18n-pairs.json'), 'utf8')) as Pair[];
  const issues = checkPairs(pairs, (file) => {
    try { return fs.readFileSync(path.join(DOCS, file), 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  });
  for (const issue of issues) console.error(issue);
  console.log(`docs i18n: ${pairs.length} pair(s) checked, ${issues.length} issue(s)`);
  process.exitCode = issues.length ? 1 : 0;
}
