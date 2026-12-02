// Calliopi documentation site. Korean first; the pages live in docs/, internal records in notes/ stay out.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';

const REPO = 'https://github.com/jaeyeol-yee/calliopi';
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(DOCS, '..');

/**
 * A relative link from a page to a file outside docs/ (a script, a package README, notes/) has no
 * page on the site: point it at the file on GitHub instead, so the same Markdown works in both places.
 * Links inside docs/ stay as they are and VitePress checks them (dead links fail the build).
 */
export function repoLink(href: string, page: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:|^#|^\//i.test(href)) return undefined; // URL, anchor, site-absolute
  const [file, hash = ''] = href.split('#', 2) as [string, string?];
  if (!file) return undefined;
  const target = path.resolve(path.dirname(path.join(DOCS, page)), file);
  if (target === DOCS || target.startsWith(DOCS + path.sep)) return undefined;
  const fromRoot = path.relative(ROOT, target).split(path.sep).join('/');
  if (fromRoot.startsWith('..')) return undefined; // outside the repository: leave it to the dead-link check
  return `${REPO}/blob/main/${fromRoot}${hash ? `#${hash}` : ''}`;
}

export default defineConfig({
  lang: 'ko-KR',
  title: 'Calliopi',
  description: 'Pi 위에 얹는 모듈형 로컬 하네스',
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['README.md'],
  head: [['meta', { name: 'theme-color', content: '#b5563a' }]],

  markdown: {
    config(md) {
      const render = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
      md.renderer.rules.link_open = (tokens, idx, options, env: { relativePath?: string }, self) => {
        const token = tokens[idx]!;
        const href = token.attrGet('href');
        const github = href && env.relativePath ? repoLink(href, env.relativePath) : undefined;
        if (github) {
          token.attrSet('href', github);
          token.attrSet('target', '_blank');
          token.attrSet('rel', 'noreferrer');
        }
        return render(tokens, idx, options, env, self);
      };
    },
  },

  themeConfig: {
    nav: [
      { text: '가이드', link: '/guide/what-is', activeMatch: '/guide/' },
      { text: '개발', link: '/cloud' },
    ],
    sidebar: [
      {
        text: '가이드',
        items: [
          { text: 'Calliopi란', link: '/guide/what-is' },
          { text: '시작하기', link: '/guide/getting-started' },
        ],
      },
      {
        text: '개발',
        items: [
          { text: 'Claude Code 클라우드 환경', link: '/cloud' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: REPO }],
    editLink: { pattern: `${REPO}/edit/main/docs/:path`, text: 'GitHub에서 이 페이지 편집하기' },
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
});
