import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPO, githubSlug, pageSource, resolveLink, sitePath, legacyPage } from '#vitepress/site-map.ts';

test('repository files resolve to published pages in the right locale', () => {
  assert.equal(sitePath('packages/ui/README.md'), '/ko/packages/ui');
  assert.equal(sitePath('CONTRIBUTING.md'), '/ko/dev/contributing');
  assert.equal(sitePath('docs/cloud.md'), '/ko/dev/cloud');
  assert.equal(sitePath('docs/ko/start/what-is.md'), '/ko/start/what-is');
  assert.equal(sitePath('docs/ko/index.md'), '/ko/');
  assert.equal(sitePath('docs/guide/what-is.md'), '/guide/what-is');
  assert.equal(sitePath('docs/index.md'), '/');
  assert.equal(sitePath('docs/README.md'), undefined, 'excluded from the site');
  assert.equal(sitePath('notes/model-guidance-history.md'), undefined);
  assert.equal(sitePath('scripts/cloud-setup.sh'), undefined);
});

test('the source file of a page: a mirror reads its README', () => {
  assert.equal(pageSource('ko/packages/ui.md'), 'packages/ui/README.md');
  assert.equal(pageSource('ko/dev/contributing.md'), 'CONTRIBUTING.md');
  assert.equal(pageSource('ko/dev/cloud.md'), 'docs/ko/dev/cloud.md');
  assert.equal(pageSource('ko/start/what-is.md'), 'docs/ko/start/what-is.md');
  assert.equal(pageSource('guide/what-is.md'), 'docs/guide/what-is.md');
});

test('previous English and Korean routes are kept, except the repurposed root', () => {
  assert.equal(legacyPage('guide/getting-started.md'), 'en/guide/getting-started.md');
  assert.equal(legacyPage('index.md'), 'en/index.md');
  assert.equal(legacyPage('ko/index.md'), undefined);
  assert.equal(legacyPage('ko/reference/commands.md'), 'reference/commands.md');
  assert.equal(legacyPage('ko/dev/cloud.md'), 'dev/cloud.md');
});

test('links resolve against the file they are written in', () => {
  // A README linking a sibling README (shown) and a notes file (not shown).
  assert.equal(resolveLink('../core/README.md#구독-사용량', 'packages/ui/README.md'), '/ko/packages/core#구독-사용량');
  assert.equal(resolveLink('../../notes/research/session-smell-triggers.md', 'packages/calliopi-agents/README.md'),
    `${REPO}/blob/main/notes/research/session-smell-triggers.md`);
  assert.equal(resolveLink('docs/status-tracking.md', 'packages/calliopi-fanout/README.md'), `${REPO}/blob/main/packages/calliopi-fanout/docs/status-tracking.md`);
  // A docs page linking outside docs/, and inside docs/ (shown under a rewritten URL).
  assert.equal(resolveLink('../scripts/cloud-setup.sh', 'docs/cloud.md'), `${REPO}/blob/main/scripts/cloud-setup.sh`);
  assert.equal(resolveLink('../../README.md#요구-사항', 'docs/guide/getting-started.md'), `${REPO}/blob/main/README.md#요구-사항`);
  assert.equal(resolveLink('../cloud.md', 'docs/guide/what-is.md'), '/ko/dev/cloud');
  assert.equal(resolveLink('../ko/reference/commands.md', 'docs/guide/what-is.md'), '/ko/reference/commands');
  // Images point at the raw file, even when the site shows a page for the path.
  assert.equal(resolveLink('../../assets/scenarios/cl-run.gif', 'packages/calliopi-workflows/README.md', true), '/scenarios/cl-run.gif');
  assert.equal(resolveLink('a b.png', 'docs/x.md', true), `${REPO}/raw/main/docs/a%20b.png`);
});

test('left alone: URLs, anchors, site-absolute paths, paths outside the repository', () => {
  for (const href of ['https://example.com/a', 'mailto:me@example.com', '#요구-사항', '/guide/what-is', '//cdn.example.com/x', '', '../../../../etc/passwd']) {
    assert.equal(resolveLink(href, 'packages/ui/README.md'), undefined, href);
  }
});

test('heading ids as GitHub makes them: Hangul composed, punctuation dropped, spaces to dashes', () => {
  assert.equal(githubSlug('구독 사용량과 CLI 상태 (`/cl-usage`)'), '구독-사용량과-cli-상태-cl-usage');
  assert.equal(githubSlug('/cl-edit: 파일 picker + Vim'), 'cl-edit-파일-picker--vim');
  assert.equal(githubSlug('위임 시점 요약과 배경 (`context: summary`, 역할 기본값)'), '위임-시점-요약과-배경-context-summary-역할-기본값');
  assert.equal(githubSlug('기본 도구: web_fetch'), '기본-도구-web_fetch');
  const decomposed = '사용량'.normalize('NFD');
  assert.equal(githubSlug(decomposed), '사용량', 'NFD input comes out composed');
});

test('built-site link check: pages and anchors; base path; external links skipped', async () => {
  const { checkPages, pagePath } = await import('#scripts/check-links.ts');
  assert.equal(pagePath('index.html'), '/');
  assert.equal(pagePath('guide/what-is.html'), '/guide/what-is');
  const pages = new Map([
    ['/', '<a href="/guide/what-is#이름의-유래">a</a><a href="https://x.dev/#nope">b</a><a href="#top">c</a><h1 id="top"></h1>'],
    ['/guide/what-is', '<h2 id="이름의-유래"></h2><a href="/gone">d</a><a href="/#missing">e</a><a href="/assets/x.css">f</a>'],
  ]);
  assert.deepEqual(checkPages(pages).map((p) => [p.page, p.reason, p.href]), [
    ['/guide/what-is', 'no page', '/gone'],
    ['/guide/what-is', 'no anchor', '/#missing'],
  ]);
  const based = new Map([['/', '<a href="/calliopi/guide#x">a</a><a href="/guide">b</a>'], ['/guide', '<h2 id="x"></h2>']]);
  assert.deepEqual(checkPages(based, '/calliopi/').map((p) => p.href), ['/guide'], 'a link outside the base path is broken');
});

test('regions: the lines between the markers; nested markers dropped; a missing region is undefined', async () => {
  const { region } = await import('#vitepress/site-map.ts');
  const text = ['intro', '<!-- #region run -->', '## Run', '<!-- #region inner -->', 'x', '<!-- #endregion inner -->', '<!-- #endregion run -->', 'after'].join('\n');
  assert.equal(region(text, 'run'), '## Run\nx');
  assert.equal(region(text, 'inner'), 'x');
  assert.equal(region(text, 'gone'), undefined);
  assert.equal(region('<!-- #region open -->\nno end', 'open'), undefined);
});

test('included text: links re-based from the README to the page; code left alone; bare anchors go to the README', async () => {
  const { rebaseLinks } = await import('#vitepress/site-map.ts');
  const md = [
    'See [core](../core/README.md#구독-사용량) and ![demo](../../assets/scenarios/cl-run.gif "demo").',
    '[same file](#마우스-휠) and [web](https://x.dev/a) and `[not](a link)`',
    '```md', '[in code](../core/README.md)', '```',
  ].join('\n');
  const out = rebaseLinks(md, 'packages/ui/README.md', 'docs/guide/status.md', false);
  assert.deepEqual(out.split('\n'), [
    'See [core](../../packages/core/README.md#구독-사용량) and ![demo](../../assets/scenarios/cl-run.gif "demo").',
    '[same file](../../packages/ui/README.md#마우스-휠) and [web](https://x.dev/a) and `[not](a link)`',
    '```md', '[in code](../core/README.md)', '```',
  ]);
  assert.match(rebaseLinks('[a](#x)', 'packages/ui/README.md', 'docs/packages/ui.md'), /\]\(#x\)/, 'a whole README keeps its own anchors');
});

test('expandIncludes: whole files and regions, nested, with errors for a missing file, region or a cycle', async () => {
  const { expandIncludes } = await import('#vitepress/site-map.ts');
  const page = expandIncludes('# Run\n<!--@include: ../../packages/calliopi-workflows/README.md#run-->', 'docs/guide/run.md');
  assert.match(page, /^# Run\n## \/cl-run, \/cl-jobs/);
  assert.match(page, /\/cl-run npm test/, 'the selected region contains its command example');
  assert.doesNotMatch(page, /#region|#endregion/);
  assert.throws(() => expandIncludes('<!--@include: ../../packages/ui/README.md#nope-->', 'docs/guide/x.md'), /region "nope" not found/);
  assert.throws(() => expandIncludes('<!--@include: ../../nope.md-->', 'docs/guide/x.md'), /include not found/);
  assert.throws(() => expandIncludes('<!--@include: ./x.md-->', 'docs/guide/x.md'), /include cycle/);
  const example = '```md\n<!--@include: ../../nope.md-->\n```';
  assert.equal(expandIncludes(example, 'docs/guide/x.md'), example, 'an include in fenced code is an example, left as is');
});

test('demo GIFs are served by the site; other images stay on GitHub', () => {
  assert.equal(resolveLink('../../assets/scenarios/cl-run.gif', 'docs/guide/run.md', true), '/scenarios/cl-run.gif');
  assert.equal(resolveLink('../../assets/logo.png', 'docs/guide/run.md', true), `${REPO}/raw/main/assets/logo.png`);
});

test('every region a page includes exists (so a renamed region fails here, not only in the build)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { DOCS, ROOT, expandIncludes } = await import('#vitepress/site-map.ts');
  const pages = (fs.readdirSync(DOCS, { recursive: true }) as string[]).filter((f) => f.endsWith('.md') && f !== 'README.md' && !f.startsWith('.vitepress') && !f.startsWith('node_modules'));
  let includes = 0;
  for (const page of pages) {
    const text = fs.readFileSync(path.join(DOCS, page), 'utf8');
    includes += (text.match(/@include:/g) ?? []).length;
    expandIncludes(text, path.relative(ROOT, path.join(DOCS, page)).split(path.sep).join('/'));
  }
  assert.ok(includes > 0, 'the test exercised at least one include');
});
