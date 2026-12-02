// After `vitepress build`: every internal link in the built site must reach a page, and its `#anchor`
// a heading (or other id) on that page. VitePress checks only that a linked page exists; a README
// anchor that changed with its heading would otherwise go unnoticed. External links are not fetched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.vitepress/dist');
const BASE = (process.env.DOCS_BASE ?? '/').replace(/\/?$/, '/'); // the site's base path, as in config

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Site path of a built file: guide/what-is.html → /guide/what-is, index.html → /. */
export function pagePath(file: string): string {
  const p = `/${file.split(path.sep).join('/').replace(/\.html$/, '')}`;
  return p === '/index' ? '/' : p.replace(/\/index$/, '/');
}

export interface Problem { page: string; href: string; reason: 'no page' | 'no anchor' }

/** Problems in a set of built pages (site path → HTML). */
export function checkPages(pages: ReadonlyMap<string, string>, base = '/'): Problem[] {
  const ids = new Map([...pages].map(([page, html]) => [page, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1]!)))]));
  const problems: Problem[] = [];
  for (const [page, html] of pages) {
    for (const [, raw] of html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
      const href = decode(raw!);
      if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) continue; // external
      const [rawPath, rawHash] = href.split('#', 2) as [string, string?];
      let target = page;
      if (rawPath) {
        if (!rawPath.startsWith(base)) { problems.push({ page, href, reason: 'no page' }); continue; }
        if (rawPath.startsWith(`${base}assets/`)) continue;
        const p = `/${rawPath.slice(base.length)}`.replace(/\.html$/, '');
        target = p === '/' ? '/' : p.replace(/\/$/, '/');
        if (!ids.has(target) && ids.has(target.replace(/\/$/, ''))) target = target.replace(/\/$/, '');
        if (!ids.has(target)) { problems.push({ page, href, reason: 'no page' }); continue; }
      }
      const hash = rawHash ? decodeURIComponent(rawHash) : '';
      if (hash && !ids.get(target)?.has(hash)) problems.push({ page, href, reason: 'no anchor' });
    }
  }
  return problems;
}

function readDist(dir: string): Map<string, string> {
  const pages = new Map<string, string>();
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.html') || entry.name === '404.html') continue;
    const file = path.join(entry.parentPath, entry.name);
    pages.set(pagePath(path.relative(dir, file)), fs.readFileSync(file, 'utf8'));
  }
  return pages;
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
  const pages = readDist(DIST);
  const problems = checkPages(pages, BASE);
  for (const p of problems) console.error(`${p.page}: ${p.reason}: ${p.href}`);
  console.log(`links: ${pages.size} pages checked, ${problems.length} broken`);
  process.exitCode = problems.length ? 1 : 0;
}
