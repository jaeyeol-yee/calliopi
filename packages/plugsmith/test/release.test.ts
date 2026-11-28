import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { main } from '#lib/commands.ts';
import { lint } from '#lib/lint/index.ts';
import { changelogHas, declared } from '#lib/pack.ts';
import { readPlugin } from '#lib/model.ts';
import { tree, io, good, CORE_SCHEMA } from '#test/helpers.ts';

const json = (root: string, f: string) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

test('sync aligns every manifest with plugin.json and then lint is clean', async () => {
  const root = tree({
    ...good(),
    'plugin.json': { $schema: CORE_SCHEMA, name: 'demo', version: '1.2.0', description: 'New description here.', repository: 'https://g/x' },
    'package.json': { name: '@me/old', version: '1.0.0', description: 'old', keywords: ['pi-package'], pi: { skills: ['./skills'] }, repository: { type: 'git', url: 'https://old' } },
  });
  assert.ok(lint(root, { env: { PATH: '' }, external: false }).counts.error > 0);
  const dry = io(root);
  assert.equal(await main(['sync', '--dry-run'], dry), 0);
  assert.match(dry.stdout.join(''), /package.json: version "1.0.0" → "1.2.0"/);
  assert.equal(json(root, 'package.json').version, '1.0.0');
  assert.equal(await main(['sync', '--yes'], io(root)), 0);
  assert.equal(json(root, 'package.json').name, '@me/demo');
  assert.deepEqual(json(root, 'package.json').repository, { type: 'git', url: 'https://g/x' });
  assert.equal(json(root, '.claude-plugin/plugin.json').version, '1.2.0');
  assert.equal(json(root, '.cursor-plugin/plugin.json').description, 'New description here.');
  const r = lint(root, { env: { PATH: '' }, external: false });
  assert.deepEqual(r.findings.filter((f) => f.severity !== 'info'), []);
  const again = io(root);
  await main(['sync', '--yes'], again);
  assert.match(again.stdout.join(''), /already agree/);
});

test('sync creates plugin.json from the Claude manifest', async () => {
  const root = tree({ '.claude-plugin/plugin.json': { name: 'solo', version: '2.0.0', description: 'Solo plugin.' } });
  assert.equal(await main(['sync', '--yes'], io(root)), 0);
  assert.equal(json(root, 'plugin.json').$schema, CORE_SCHEMA);
  assert.equal(json(root, 'plugin.json').version, '2.0.0');
});

test('pack: changelog entry, declared files npm would not ship', async () => {
  assert.ok(changelogHas('## [1.2.0] - x', '1.2.0'));
  assert.ok(changelogHas('## v1.2.0', '1.2.0'));
  assert.ok(!changelogHas('## 1.2.01', '1.2.0'));
  const root = tree({ ...good(), 'CHANGELOG.md': '# Changelog\n\n## 0.9.0\n' });
  assert.ok(declared(readPlugin(root)).includes('skills/hello/SKILL.md'));
  const c = io(root);
  assert.equal(await main(['pack', '--json'], c), 1);
  const rules = JSON.parse(c.stdout[0]!).findings.map((f: any) => f.rule);
  assert.ok(rules.includes('pack.changelog-entry'), rules.join());
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '## [1.0.0]\n');
  const pkg = json(root, 'package.json');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ ...pkg, files: ['plugin.json'] }));
  const m = io(root);
  assert.equal(await main(['pack', '--json'], m), 1);
  const missing = JSON.parse(m.stdout[0]!).findings.filter((f: any) => f.rule === 'pack.missing').map((f: any) => f.message);
  assert.ok(missing.some((x: string) => x.startsWith('skills')), missing.join());
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg));
  const ok = io(root);
  assert.equal(await main(['pack'], ok), 0, ok.stdout.join(''));
});

test('sync --client writes the manifests a client lacks, declaring only what exists', async () => {
  const root = tree({
    '.claude-plugin/plugin.json': { name: 'kit', version: '0.3.0', description: 'Kit.', license: 'MIT', keywords: ['git'] },
    '.codex-plugin/plugin.json': { name: 'old-name', version: '0.3.0' },
    'skills/a/SKILL.md': '---\nname: a\ndescription: Does a things when asked about a.\n---\nx\n',
  });
  assert.equal(await main(['sync', '--client', 'pi,claude,codex,cursor', '--yes'], io(root)), 0);
  const pkg = json(root, 'package.json');
  assert.deepEqual([pkg.name, pkg.version, pkg.pi, pkg.keywords, pkg.peerDependencies], ['kit', '0.3.0', { skills: ['./skills'] }, ['pi-package', 'git'], undefined]);
  assert.deepEqual(pkg.files, ['plugin.json', '.claude-plugin', '.codex-plugin', 'skills']);
  assert.equal(json(root, 'plugin.json').name, 'kit');
  assert.equal(json(root, '.codex-plugin/plugin.json').name, 'kit');
  // A later sync from plugin.json keeps Pi's keyword.
  const core = json(root, 'plugin.json');
  fs.writeFileSync(path.join(root, 'plugin.json'), JSON.stringify({ ...core, keywords: ['git', 'cli'] }));
  assert.equal(await main(['sync', '--yes'], io(root)), 0);
  assert.deepEqual(json(root, 'package.json').keywords, ['pi-package', 'git', 'cli']);
  const r = lint(root, { env: { PATH: '' }, external: false });
  assert.deepEqual(r.findings.filter((f) => f.severity === 'error'), []);
});
