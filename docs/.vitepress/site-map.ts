// Which repository files the site shows, and where links in them lead.
//
// Package READMEs and other repository documents stay where they are (they are also what npm and
// GitHub show); the site mirrors each as a page: a stub under docs/ (docs/packages/<name>.md,
// docs/dev/<doc>.md) that only `@include`s the source. A relative link is resolved against the source
// file it is written in, then:
//   a file the site shows (a page under docs/ or a mirror) → its page on the site
//   any other file in the repository                       → that file on GitHub (images: the raw file)
// so the same Markdown works on GitHub and on the site.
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

export const MIRRORS: readonly Mirror[] = [...PACKAGE_MIRRORS, ...DEV_MIRRORS];

/** Pages under docs/ whose URL differs from their file (VitePress `rewrites`): the file stays put. */
export const REWRITES: Readonly<Record<string, string>> = { 'cloud.md': 'dev/cloud.md' };

const toPosix = (p: string) => p.split(path.sep).join('/');

/** The repository file a page's Markdown comes from (repo-relative), for a page path as VitePress reports it. */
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
