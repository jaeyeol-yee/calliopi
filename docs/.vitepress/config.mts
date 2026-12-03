// Calliopi docs: English at the root, Korean under /ko/.
// Package READMEs and other repository documents are mirrored as pages (see site-map.ts).
import path from 'node:path';
import { writeLegacyRedirects } from './redirects.ts';
import { defineConfig, type DefaultTheme } from 'vitepress';
import { transformerTwoslash } from '@shikijs/vitepress-twoslash';
import llmstxt from 'vitepress-plugin-llms';
import { DEV_MIRRORS, PACKAGE_MIRRORS, REPO, ROOT, expandIncludes, githubSlug, pageFile, pageSource, pageUrl, resolveLink } from './site-map.ts';

type Env = { relativePath?: string };

// Where the site is served. Local builds and PR artifacts use "/"; the Pages deploy sets both
// (DOCS_BASE=/calliopi/, SITE_URL=https://jaeyeol-yee.github.io/calliopi/).
const BASE = (process.env.DOCS_BASE ?? '/').replace(/\/?$/, '/');
const SITE_URL = (process.env.SITE_URL ?? `https://jaeyeol-yee.github.io${BASE}`).replace(/\/?$/, '/');
const EN_DESCRIPTION = 'Workflows for editing files, running commands, and delegating tasks in Pi.';
const KO_DESCRIPTION = 'Pi에서 파일을 편집하고 명령을 실행하거나 작업을 나눠 맡길 수 있습니다.';

const mirrorItems = (mirrors: typeof PACKAGE_MIRRORS): DefaultTheme.SidebarItem[] => mirrors.map((m) => ({ text: m.title, link: `/ko/${m.page}` }));

export default defineConfig({
  lang: 'en-US',
  title: 'Calliopi',
  description: EN_DESCRIPTION,
  base: BASE,
  sitemap: { hostname: SITE_URL },
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['README.md', 'cloud.md'],
  buildEnd({ outDir, pages }) {
    writeLegacyRedirects(outDir, BASE, SITE_URL, pages);
  },
  head: [
    ['meta', { name: 'theme-color', content: '#b5563a' }],
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${BASE}favicon.svg` }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'Calliopi' }],
    ['meta', { property: 'og:image', content: `${SITE_URL}og.png` }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    ['meta', { property: 'og:image:alt', content: 'Calliopi' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ],
  // Per page: its title, description and address, so a shared link shows that page.
  transformHead({ pageData, title, description }) {
    const url = `${SITE_URL}${pageUrl(pageData.relativePath).slice(1)}`;
    const korean = pageData.relativePath.startsWith('ko/');
    return [
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description || (korean ? KO_DESCRIPTION : EN_DESCRIPTION) }],
      ['meta', { property: 'og:url', content: url }],
      ['meta', { property: 'og:locale', content: korean ? 'ko_KR' : 'en_US' }],
      ['link', { rel: 'canonical', href: url }],
    ];
  },
  transformPageData(pageData) {
    pageData.frontmatter.editUrl = `${REPO}/edit/main/${pageSource(pageData.relativePath)}`;
  },

  markdown: {
    // Code blocks marked `ts twoslash` are type-checked against the packages' own .ts sources (they
    // run without a build step, so there is no dist to wait for); a type error fails the build.
    codeTransformers: [
      transformerTwoslash({
        twoslashOptions: {
          compilerOptions: {
            module: 99, // ESNext
            moduleResolution: 100, // Bundler
            target: 99, // ESNext
            allowImportingTsExtensions: true,
            noEmit: true,
            strict: true,
            types: ['node'],
          },
        },
      }),
    ],
    anchor: { slugify: githubSlug },
    headers: { slugify: githubSlug },
    config(md) {
      // Links and images are relative to the page file: included README text was re-based to it
      // (site-map.ts expandIncludes). They point at the site page when the site shows the target, at GitHub otherwise.
      const from = (env: Env) => (env.relativePath ? pageFile(env.relativePath) : undefined);
      const renderLink = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
      md.renderer.rules.link_open = (tokens, idx, options, env: Env, self) => {
        const token = tokens[idx]!;
        const href = token.attrGet('href');
        const file = from(env);
        const target = href && file ? resolveLink(href, file) : undefined;
        if (target) {
          token.attrSet('href', target);
          if (target.startsWith('http')) { token.attrSet('target', '_blank'); token.attrSet('rel', 'noreferrer'); }
        }
        return renderLink(tokens, idx, options, env, self);
      };
      const renderImage = md.renderer.rules.image!;
      md.renderer.rules.image = (tokens, idx, options, env: Env, self) => {
        const token = tokens[idx]!;
        const src = token.attrGet('src');
        const file = from(env);
        const target = src && file ? resolveLink(src, file, true) : undefined;
        if (target) token.attrSet('src', target);
        return renderImage(tokens, idx, options, env, self);
      };
    },
  },

  vite: {
    // Includes are expanded before VitePress reads a page, with links re-based (site-map.ts).
    plugins: [{
      name: 'calliopi-includes',
      enforce: 'pre',
      transform(code: string, id: string) {
        if (!id.endsWith('.md') || !code.includes('@include:')) return;
        const file = path.relative(ROOT, id.split('?')[0]!).split(path.sep).join('/');
        return expandIncludes(code, file);
      },
    },
    // VitePress adds the base path. Markdown is available in both languages.
    llmstxt({ domain: new URL(SITE_URL).origin, sidebar: [], ignoreFiles: ['cloud.md'], ignoreFilesPerOutput: { llmsFullTxt: ['ko/packages/**'] } })],
  },

  locales: {
    ko: { label: '한국어', lang: 'ko-KR', link: '/ko/', description: KO_DESCRIPTION },
    root: {
      label: 'English',
      lang: 'en-US',
      link: '/',
      description: EN_DESCRIPTION,
      themeConfig: {
        nav: [
          { text: 'Getting started', link: '/guide/what-is', activeMatch: '^/guide/' },
          { text: 'Guides (Korean)', link: '/ko/guide/delegate' },
          { text: 'Reference (Korean)', link: '/ko/reference/commands' },
        ],
        sidebar: [
          {
            text: 'Getting started',
            items: [
              { text: 'What is Calliopi?', link: '/guide/what-is' },
              { text: 'Install Calliopi', link: '/guide/getting-started' },
            ],
          },
          {
            text: 'In Korean',
            items: [
              { text: 'Quickstart', link: '/ko/start/quickstart' },
              { text: 'Commands', link: '/ko/reference/commands' },
              { text: 'Model tools', link: '/ko/reference/tools' },
              { text: 'Using it from an extension', link: '/ko/guide/extending' },
              { text: 'Contributing', link: '/ko/dev/contributing' },
            ],
          },
        ],
        editLink: { pattern: ({ frontmatter }) => frontmatter.editUrl as string, text: 'Edit this page on GitHub' },
        lastUpdated: { text: 'Last updated' },
        outline: { level: [2, 3], label: 'On this page' },
        docFooter: { prev: 'Previous', next: 'Next' },
        darkModeSwitchLabel: 'Appearance',
        lightModeSwitchTitle: 'Switch to light theme',
        darkModeSwitchTitle: 'Switch to dark theme',
        sidebarMenuLabel: 'Menu',
        returnToTopLabel: 'Return to top',
        langMenuLabel: 'Language',
        notFound: { title: 'Page not found', quote: 'The address changed, or the page does not exist.', linkText: 'Go home' },
      },
    },
  },

  themeConfig: {
    // VitePress assumes matching paths for every locale. Only English entry pages exist so far.
    i18nRouting: false,
    nav: [
      { text: '시작하기', link: '/ko/start/what-is', activeMatch: '^/ko/start/' },
      { text: '개념', link: '/ko/concepts/architecture', activeMatch: '^/ko/concepts/' },
      { text: '가이드', link: '/ko/guide/delegate', activeMatch: '^/ko/guide/' },
      { text: '레퍼런스', link: '/ko/reference/commands', activeMatch: '^/ko/(reference|packages)/' },
      { text: '개발', link: '/ko/dev/contributing', activeMatch: '^/ko/dev/' },
    ],
    sidebar: [
      {
        text: '시작하기',
        items: [
          { text: 'Calliopi란', link: '/ko/start/what-is' },
          { text: '설치와 확인', link: '/ko/start/install' },
          { text: '빠른 시작', link: '/ko/start/quickstart' },
        ],
      },
      {
        text: '개념',
        items: [
          { text: '패키지 구조', link: '/ko/concepts/architecture' },
          { text: '서브에이전트와 goal', link: '/ko/concepts/subagents' },
          { text: '세션 신호', link: '/ko/concepts/session-signals' },
          { text: '팬아웃의 상태와 레지스트리', link: '/ko/concepts/fanout' },
          { text: 'ask_user의 레이아웃 preview', link: '/ko/concepts/ask-preview' },
          { text: 'Pi와의 관계', link: '/ko/concepts/pi' },
        ],
      },
      {
        text: '가이드',
        items: [
          { text: '서브에이전트에 일 맡기기', link: '/ko/guide/delegate' },
          { text: 'goal로 끝까지 맡기기', link: '/ko/guide/goal' },
          { text: 'Cursor Cloud로 팬아웃하기', link: '/ko/guide/fanout' },
          { text: '파일 편집과 기록 탐색', link: '/ko/guide/edit-and-log' },
          { text: '옆 창에서 명령 실행', link: '/ko/guide/run' },
          { text: '사용자에게 묻기', link: '/ko/guide/ask' },
          { text: '플러그인 만들고 설치하기', link: '/ko/guide/plugins' },
          { text: '사용량과 상태 보기', link: '/ko/guide/status' },
          { text: '확장에서 쓰기', link: '/ko/guide/extending' },
        ],
      },
      {
        text: '레퍼런스',
        items: [
          { text: '명령', link: '/ko/reference/commands' },
          { text: '모델 도구', link: '/ko/reference/tools' },
          { text: 'CLI', link: '/ko/reference/cli' },
          { text: '설정 파일과 환경 변수', link: '/ko/reference/config' },
          { text: 'API: @calliopi/core', link: '/ko/reference/api/core' },
          { text: 'API: @calliopi/ui', link: '/ko/reference/api/ui' },
          { text: '패키지 README', collapsed: true, items: mirrorItems(PACKAGE_MIRRORS) },
        ],
      },
      {
        text: '개발',
        items: [...mirrorItems(DEV_MIRRORS), { text: 'Claude Code 클라우드 환경', link: '/ko/dev/cloud' }],
      },
    ],
    socialLinks: [{ icon: 'github', link: REPO }],
    // A mirrored page is edited in its source file (a package README), not in its docs/ stub. The pattern
    // runs in the browser without this module's scope: it reads what transformPageData stored.
    editLink: { pattern: ({ frontmatter }) => frontmatter.editUrl as string, text: 'GitHub에서 이 페이지 편집하기' },
    lastUpdated: { text: '마지막 수정' },
    outline: { level: [2, 3], label: '이 페이지의 내용' },
    docFooter: { prev: '이전', next: '다음' },
    darkModeSwitchLabel: '다크 모드',
    lightModeSwitchTitle: '라이트 모드로 바꾸기',
    darkModeSwitchTitle: '다크 모드로 바꾸기',
    sidebarMenuLabel: '메뉴',
    returnToTopLabel: '맨 위로',
    langMenuLabel: '언어',
    notFound: { title: '페이지를 찾을 수 없습니다', quote: '주소가 바뀌었거나 없는 페이지입니다.', linkText: '홈으로' },
    search: {
      provider: 'local',
      options: {
        locales: {
          ko: {
            translations: {
              button: { buttonText: '검색', buttonAriaLabel: '검색' },
              modal: {
                displayDetails: '자세히 보기',
                resetButtonTitle: '검색어 지우기',
                backButtonTitle: '닫기',
                noResultsText: '결과가 없습니다',
                footer: { selectText: '선택', navigateText: '이동', closeText: '닫기' },
              },
            },
          },
        },
      },
    },
  },
});
