// Calliopi documentation site. Korean first; the pages live in docs/, internal records in notes/ stay out.
// Package READMEs and other repository documents are mirrored as pages (see site-map.ts).
import path from 'node:path';
import { defineConfig, type DefaultTheme } from 'vitepress';
import { transformerTwoslash } from '@shikijs/vitepress-twoslash';
import llmstxt from 'vitepress-plugin-llms';
import { DEV_MIRRORS, PACKAGE_MIRRORS, REPO, REWRITES, ROOT, expandIncludes, githubSlug, pageFile, pageSource, resolveLink } from './site-map.ts';

type Env = { relativePath?: string };

// Where the site is served. Local builds and PR artifacts use "/"; the Pages deploy sets both
// (DOCS_BASE=/calliopi/, SITE_URL=https://jaeyeol-yee.github.io/calliopi/).
const BASE = (process.env.DOCS_BASE ?? '/').replace(/\/?$/, '/');
const SITE_URL = (process.env.SITE_URL ?? `https://jaeyeol-yee.github.io${BASE}`).replace(/\/?$/, '/');
const DESCRIPTION = 'Pi 위에 얹는 모듈형 로컬 하네스';

const mirrorItems = (mirrors: typeof PACKAGE_MIRRORS): DefaultTheme.SidebarItem[] => mirrors.map((m) => ({ text: m.title, link: `/${m.page}` }));

export default defineConfig({
  lang: 'ko-KR',
  title: 'Calliopi',
  description: DESCRIPTION,
  base: BASE,
  sitemap: { hostname: SITE_URL },
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['README.md'],
  rewrites: { ...REWRITES },
  head: [
    ['meta', { name: 'theme-color', content: '#b5563a' }],
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${BASE}favicon.svg` }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'Calliopi' }],
    ['meta', { property: 'og:image', content: `${SITE_URL}og.png` }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    ['meta', { property: 'og:image:alt', content: 'Calliopi: Pi 위에 얹는 모듈형 로컬 하네스' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ],
  // Per page: its title, description and address, so a shared link shows that page.
  transformHead({ pageData, title, description }) {
    const url = `${SITE_URL}${pageData.relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')}`;
    return [
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description || DESCRIPTION }],
      ['meta', { property: 'og:url', content: url }],
      ['meta', { property: 'og:locale', content: pageData.relativePath.startsWith('en/') ? 'en_US' : 'ko_KR' }],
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
    // llms.txt, llms-full.txt and a .md next to every page. The plugin adds the base path itself: give it the origin.
    // The English pages repeat part of the Korean ones: leave them out so nothing is in there twice.
    llmstxt({ domain: new URL(SITE_URL).origin, ignoreFiles: ['en/**'] })],
  },

  // Korean at the root; English at /en/ covers the overview and setup, and links to the Korean manuals.
  locales: {
    root: { label: '한국어', lang: 'ko-KR' },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      description: 'A modular local harness on top of Pi',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/en/guide/what-is', activeMatch: '^/en/guide/' },
          { text: 'Reference (Korean)', link: '/reference/commands' },
        ],
        sidebar: [
          {
            text: 'Getting started',
            items: [
              { text: 'What is Calliopi?', link: '/en/guide/what-is' },
              { text: 'Install and check', link: '/en/guide/getting-started' },
            ],
          },
          {
            text: 'In Korean',
            items: [
              { text: 'Commands', link: '/reference/commands' },
              { text: 'Model tools', link: '/reference/tools' },
              { text: 'Using it from an extension', link: '/guide/extending' },
              { text: 'Contributing', link: '/dev/contributing' },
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
    // Most pages exist in Korean only: switching the language goes to that language's home.
    i18nRouting: false,
    nav: [
      { text: '시작하기', link: '/start/what-is', activeMatch: '^/start/' },
      { text: '개념', link: '/concepts/architecture', activeMatch: '^/concepts/' },
      { text: '가이드', link: '/guide/delegate', activeMatch: '^/guide/' },
      { text: '레퍼런스', link: '/reference/commands', activeMatch: '^/(reference|packages)/' },
      { text: '개발', link: '/dev/contributing', activeMatch: '^/dev/' },
    ],
    sidebar: [
      {
        text: '시작하기',
        items: [
          { text: 'Calliopi란', link: '/start/what-is' },
          { text: '설치와 검사', link: '/start/install' },
          { text: '빠른 시작', link: '/start/quickstart' },
        ],
      },
      {
        text: '개념',
        items: [
          { text: '패키지 구조', link: '/concepts/architecture' },
          { text: '서브에이전트와 goal', link: '/concepts/subagents' },
          { text: '세션 신호', link: '/concepts/session-signals' },
          { text: '팬아웃의 상태와 레지스트리', link: '/concepts/fanout' },
          { text: 'ask_user의 레이아웃 preview', link: '/concepts/ask-preview' },
          { text: 'Pi와의 관계', link: '/concepts/pi' },
        ],
      },
      {
        text: '가이드',
        items: [
          { text: '서브에이전트에 일 맡기기', link: '/guide/delegate' },
          { text: 'goal로 끝까지 맡기기', link: '/guide/goal' },
          { text: 'Cursor Cloud로 팬아웃하기', link: '/guide/fanout' },
          { text: '파일 편집과 기록 탐색', link: '/guide/edit-and-log' },
          { text: '옆 pane에서 명령 실행', link: '/guide/run' },
          { text: '사용자에게 묻기', link: '/guide/ask' },
          { text: '플러그인 만들고 설치하기', link: '/guide/plugins' },
          { text: '사용량과 상태 보기', link: '/guide/status' },
          { text: '확장에서 쓰기', link: '/guide/extending' },
        ],
      },
      {
        text: '레퍼런스',
        items: [
          { text: '명령', link: '/reference/commands' },
          { text: '모델 도구', link: '/reference/tools' },
          { text: 'CLI', link: '/reference/cli' },
          { text: '설정 파일과 환경 변수', link: '/reference/config' },
          { text: 'API: @calliopi/core', link: '/reference/api/core' },
          { text: 'API: @calliopi/ui', link: '/reference/api/ui' },
          { text: '패키지 README', collapsed: true, items: mirrorItems(PACKAGE_MIRRORS) },
        ],
      },
      {
        text: '개발',
        items: [...mirrorItems(DEV_MIRRORS), { text: 'Claude Code 클라우드 환경', link: '/dev/cloud' }],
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
          root: {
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
