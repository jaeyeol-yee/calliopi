import fs from 'node:fs';
import path from 'node:path';
import { legacyPage, pageUrl } from './site-map.ts';

/** GitHub Pages has no per-path redirect rules. Publish static redirects for old bookmarks. */
export function writeLegacyRedirects(outDir: string, base: string, siteUrl: string, pages: readonly string[]): void {
  for (const page of pages) {
    const legacy = legacyPage(page);
    if (!legacy) continue;
    const output = path.join(outDir, legacy.replace(/\.md$/, '.html'));
    if (fs.existsSync(output)) continue; // Never overwrite a current page.
    const route = pageUrl(page).slice(1);
    const target = `${base}${route}`;
    const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    // The script preserves section links and query parameters; the refresh and link are fallbacks.
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Page moved · Calliopi</title>
<link rel="canonical" href="${escape(siteUrl + route)}">
<script>location.replace(${JSON.stringify(target).replaceAll('<', '\\u003c')} + location.search + location.hash)</script>
<meta http-equiv="refresh" content="0; url=${escape(target)}">
</head><body><p>This page moved. <a href="${escape(target)}">Open the current page</a>.</p></body>
</html>
`);
  }
}
