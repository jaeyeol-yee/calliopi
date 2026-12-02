// Which repository files the site shows, and where links in them lead.
//
// Package READMEs and other repository documents stay where they are (they are also what npm and
// GitHub show); the site mirrors each as a page: a stub under docs/ (docs/packages/<name>.md,
// docs/dev/<doc>.md) that only `@include`s the source. A relative link is resolved against the source
// file it is written in, then:
//   a file the site shows (a page under docs/ or a mirror) → its page on the site
//   any other file in the repository                       → that file on GitHub (images: the raw file)
// so the same Markdown works on GitHub and on the site.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = 'https://github.com/jaeyeol-yee/calliopi';
export const BRANCH = 'main';
export const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(DOCS, '..');

export interface Mirror {
  /** Repository path of the shown file. */
  source: string;
  /** Page path on the site, without extension (docs-relative). */
  page: string;
  /** Sidebar label. */
  title: string;
}

export const PACKAGE_MIRRORS: readonly Mirror[] = [
  { source: 'packages/calliopi-agents/README.md', page: 'packages/calliopi-agents', title: 'calliopi-agents · 서브에이전트' },
  { source: 'packages/calliopi-ask/README.md', page: 'packages/calliopi-ask', title: 'calliopi-ask · ask_user' },
  { source: 'packages/calliopi-fanout/README.md', page: 'packages/calliopi-fanout', title: 'calliopi-fanout · Cursor 팬아웃' },
  { source: 'packages/calliopi-workflows/README.md', page: 'packages/calliopi-workflows', title: 'calliopi-workflows · fzf 워크플로우' },
  { source: 'packages/plugsmith/README.md', page: 'packages/plugsmith', title: 'plugsmith · 플러그인 도구' },
  { source: 'packages/ui/README.md', page: 'packages/ui', title: 'ui · 화면 부품과 사용량' },
  { source: 'packages/core/README.md', page: 'packages/core', title: 'core · 실행 기본 요소' },
];

export const DEV_MIRRORS: readonly Mirror[] = [
  { source: 'CONTRIBUTING.md', page: 'dev/contributing', title: '기여 안내' },
  { source: 'bench/README.md', page: 'dev/bench', title: '벤치마크' },
  { source: 'demo/README.md', page: 'dev/demo', title: '데모 GIF' },
];

/** Recorded demo GIFs (demo/README.md); the site serves them at /scenarios/. */
export const SCENARIOS = 'assets/scenarios';

export const MIRRORS: readonly Mirror[] = [...PACKAGE_MIRRORS, ...DEV_MIRRORS];

/** Pages under docs/ whose URL differs from their file (VitePress `rewrites`): the file stays put. */
export const REWRITES: Readonly<Record<string, string>> = { 'cloud.md': 'dev/cloud.md' };

const toPosix = (p: string) => p.split(path.sep).join('/');

/** The docs/ file of a page (repo-relative), for a page path as VitePress reports it (after `rewrites`). */
export function pageFile(relativePath: string): string {
  const original = Object.entries(REWRITES).find(([, to]) => to === relativePath)?.[0];
  return `docs/${original ?? relativePath}`;
}

/** The repository file a page's Markdown comes from (repo-relative): a mirror's README, else its docs/ file. */
export function pageSource(relativePath: string): string {
  const page = relativePath.replace(/\.md$/, '');
  const mirror = MIRRORS.find((m) => m.page === page);
  if (mirror) return mirror.source;
  const original = Object.entries(REWRITES).find(([, to]) => to === relativePath)?.[0];
  return `docs/${original ?? relativePath}`;
}

/** Site path ("/packages/ui") of a repository file, or undefined when the site does not show it. */
export function sitePath(repoFile: string): string | undefined {
  const mirror = MIRRORS.find((m) => m.source === repoFile);
  if (mirror) return `/${mirror.page}`;
  if (!repoFile.startsWith('docs/') || !repoFile.endsWith('.md')) return undefined;
  const inDocs = repoFile.slice('docs/'.length);
  if (inDocs.startsWith('.vitepress/') || inDocs === 'README.md') return undefined;
  const page = (REWRITES[inDocs] ?? inDocs).replace(/\.md$/, '');
  return `/${page === 'index' ? '' : page.replace(/\/index$/, '/')}`;
}

/**
 * Where a link written in `from` (repo-relative file) should go on the site; undefined: leave it.
 * `image`: a file outside the site becomes its raw file rather than GitHub's page for it.
 */
export function resolveLink(href: string, from: string, image = false): string | undefined {
  if (!href || /^[a-z][a-z0-9+.-]*:|^#|^\/|^\/\//i.test(href)) return undefined; // URL, anchor, site-absolute
  const hashAt = href.indexOf('#');
  const file = hashAt === -1 ? href : href.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : href.slice(hashAt);
  if (!file) return undefined;
  const target = path.resolve(path.dirname(path.join(ROOT, from)), decodeURI(file));
  const repoFile = toPosix(path.relative(ROOT, target));
  if (repoFile.startsWith('..') || path.isAbsolute(repoFile)) return undefined; // outside the repository: the dead-link check decides
  // Demo GIFs (demo/scenarios → assets/scenarios) are part of the site: docs/public/scenarios links there.
  if (image && repoFile.startsWith(`${SCENARIOS}/`)) return `/scenarios/${repoFile.slice(SCENARIOS.length + 1)}`;
  const page = image ? undefined : sitePath(repoFile);
  if (page) return `${page}${hash}`;
  const encoded = repoFile.split('/').map(encodeURIComponent).join('/');
  return image ? `${REPO}/raw/${BRANCH}/${encoded}` : `${REPO}/blob/${BRANCH}/${encoded}${hash}`;
}

/**
 * Heading ids as GitHub makes them, so `#…` links in a README work on both: lower case, punctuation
 * dropped (letters, marks, numbers, `_`, `-` and spaces stay), spaces to `-`. Hangul stays composed
 * (VitePress's own slugify decomposes it to jamo with NFKD).
 */
export function githubSlug(text: string): string {
  return text.normalize('NFC').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
}

// ---- includes -------------------------------------------------------------------------------------
// A page takes a README or a region of it with `<!--@include: path#region-->` (regions are
// `<!-- #region name -->` … `<!-- #endregion name -->` lines, hidden on GitHub). The text is spliced in
// before VitePress reads the page, and every relative link or image in it is rewritten to be relative
// to the page, so links keep pointing where they did in the README.

const INCLUDE = /<!--\s*@include:\s*(.*?)\s*-->/g;
const REGION_LINE = /^<!-- #(end)?region ([\w*-]+) -->$/;

/** Lines of a region, without the markers; undefined when the region is not there. */
export function region(text: string, name: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => { const m = REGION_LINE.exec(l.trim()); return !!m && !m[1] && m[2] === name; });
  if (start === -1) return undefined;
  const end = lines.findIndex((l, i) => { const m = REGION_LINE.exec(l.trim()); return i > start && !!m && !!m[1] && m[2] === name; });
  if (end === -1) return undefined;
  return lines.slice(start + 1, end).filter((l) => !REGION_LINE.test(l.trim())).join('\n');
}

/** Relative links and images in Markdown (outside code), re-based from file `from` to file `to` (repo-relative). */
export function rebaseLinks(markdown: string, from: string, to: string, keepAnchors = true): string {
  const rebase = (href: string) => {
    // A bare #anchor names a heading in the source file; a region moved to another page may not carry it.
    if (href.startsWith('#') && !keepAnchors) href = `${path.basename(from)}${href}`;
    if (!href || /^[a-z][a-z0-9+.-]*:|^#|^\//i.test(href)) return href;
    const hashAt = href.indexOf('#');
    const file = hashAt === -1 ? href : href.slice(0, hashAt);
    const hash = hashAt === -1 ? '' : href.slice(hashAt);
    const target = path.resolve(path.dirname(path.join(ROOT, from)), file);
    const rel = toPosix(path.relative(path.dirname(path.join(ROOT, to)), target)) || path.basename(target);
    return `${rel}${hash}`;
  };
  let fence: string | undefined;
  return markdown.split('\n').map((line) => {
    const f = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (f && (!fence || f.startsWith(fence))) { fence = fence ? undefined : f; return line; }
    if (fence) return line;
    // Skip inline code spans, rewrite ](href) and ](href "title").
    return line.split(/(`[^`]*`)/).map((part) => (part.startsWith('`') ? part
      : part.replace(/\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g, (_m, href: string, title: string) => `](${rebase(href)}${title})`))).join('');
  }).join('\n');
}

/** Expand includes in a page's Markdown (`file`: repo-relative path of the page). Unknown files or regions throw. */
export function expandIncludes(markdown: string, file: string, seen: readonly string[] = [file]): string {
  // Only outside fenced code: an include written as an example stays text.
  let fence: string | undefined;
  return markdown.split('\n').map((line) => {
    const f = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (f && (!fence || f.startsWith(fence))) { fence = fence ? undefined : f; return line; }
    return fence ? line : expandLine(line, file, seen);
  }).join('\n');
}

function expandLine(markdown: string, file: string, seen: readonly string[]): string {
  return markdown.replace(INCLUDE, (_m, spec: string) => {
    const hashAt = spec.lastIndexOf('#');
    const rel = hashAt === -1 ? spec : spec.slice(0, hashAt);
    const name = hashAt === -1 ? undefined : spec.slice(hashAt + 1);
    const source = toPosix(path.relative(ROOT, path.resolve(path.dirname(path.join(ROOT, file)), rel)));
    if (seen.includes(source)) throw new Error(`include cycle: ${[...seen, source].join(' → ')}`);
    let text: string;
    try { text = fs.readFileSync(path.join(ROOT, source), 'utf8'); } catch { throw new Error(`${file}: include not found: ${spec}`); }
    if (name) {
      const part = region(text, name);
      if (part === undefined) throw new Error(`${file}: region "${name}" not found in ${source}`);
      text = part;
    } else {
      text = text.replace(/^---\n[\s\S]*?\n---\n/, ''); // a whole file: without its frontmatter
    }
    return expandIncludes(rebaseLinks(text, source, file, !name), file, [...seen, source]);
  });
}
