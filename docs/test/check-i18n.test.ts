import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPairs, readSections } from '#scripts/check-i18n.ts';

const pair = { id: 'install', en: 'guide/install.md', ko: 'ko/guide/install.md', ordered: true };
const section = (id: string, title = id) => `<!-- i18n:${id} -->\n## ${title}\n\n`;
const check = (en: string, ko: string | undefined, ordered = true) =>
  checkPairs([{ ...pair, ordered }], (file) => file === pair.en ? en : ko);

const requirements = section('requirements');
const install = section('install');
const verify = section('verify-install');

test('translated titles and body edits do not affect the check', () => {
  assert.deepEqual(check(requirements + 'Use Node.\n\n' + install, section('requirements', '요구 사항') + section('install', '설치')), []);
});

test('report an ID added or removed on either side', () => {
  const issues = check(requirements + install, requirements + verify);
  assert.equal(issues.length, 2);
  assert.match(issues[0]!, /ko\/guide\/install\.md is missing IDs.*: install$/);
  assert.match(issues[1]!, /install: guide\/install\.md is missing IDs.*: verify-install$/);
});

test('check the relative order only for ordered pairs', () => {
  assert.match(check(requirements + install, install + requirements)[0]!, /section order differs/);
  assert.deepEqual(check(requirements + install, install + requirements, false), []);
});

test('reject duplicate IDs, empty pairs and missing files', () => {
  assert.match(check(install + install, install)[0]!, /guide\/install\.md:\d+: duplicate section ID: install/);
  assert.equal(check('# Install', '# 설치').length, 2);
  assert.match(check(install, undefined)[0]!, /missing page: ko\/guide\/install\.md/);
});

test('ignore frontmatter and fenced examples, but require real markers to precede a heading', () => {
  const markdown = ['---', '<!-- i18n:metadata -->', '---', '````md', section('example'), '```', section('still-in-code'), '````', '~~~md', section('another-example'), '~~~', install].join('\n');
  assert.deepEqual(readSections(markdown, 'install.md'), { ids: ['install'], issues: [] });
  assert.match(readSections('<!-- i18n:install -->\n\n## Install', 'install.md').issues[0]!, /immediately followed by a heading/);
  assert.match(readSections(section('Install'), 'install.md').issues[0]!, /invalid marker/);
});
