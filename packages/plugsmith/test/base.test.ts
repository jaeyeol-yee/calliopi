import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseArgs, words } from '#lib/args.ts';
import { detect, clientHome } from '#lib/clients/detect.ts';
import { main } from '#lib/commands.ts';
import { readPlugin, targets, nameFor, frontmatter } from '#lib/model.ts';
import { tree, io, tmp, SKILL, CORE_SCHEMA } from '#test/helpers.ts';

test('parseArgs splits command, path and options', () => {
  const o = parseArgs(['lint', './p', '--client', 'pi,claude', '--strict', '-y', '--judge-model=x']);
  assert.equal(o.command, 'lint');
  assert.deepEqual(o.positional, ['./p']);
  assert.deepEqual(o.clients, ['pi', 'claude']);
  assert.equal(o.strict, true);
  assert.equal(o.yes, true);
  assert.equal(o.flags['judge-model'], 'x');
  assert.throws(() => parseArgs(['lint', '--client', 'vim']), /unknown client/);
  assert.deepEqual(words(`create "my plugin" --with 'a b'`), ['create', 'my plugin', '--with', 'a b']);
});

test('detect: missing, broken and working CLIs', () => {
  const bin = tmp();
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "2.1.0 (Claude Code)"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'codex'), '#!/bin/sh\necho "No version is set for shim: codex" >&2; exit 1\n', { mode: 0o755 });
  const env = { PATH: bin, HOME: bin };
  assert.equal(detect('pi', env).state, 'missing');
  assert.deepEqual({ ...detect('claude', env), bin: undefined }, { client: 'claude', state: 'ok', bin: undefined, version: '2.1.0', home: path.join(bin, '.claude') });
  const codex = detect('codex', env);
  assert.equal(codex.state, 'broken');
  assert.match(codex.problem!, /No version is set/);
  assert.equal(clientHome('pi', { HOME: '/h', PI_CODING_AGENT_DIR: '/x' }), '/x');
  assert.equal(clientHome('codex', { HOME: '/h' }), '/h/.codex');
});

test('readPlugin finds manifests, skills and targets', () => {
  const root = tree({
    'plugin.json': { $schema: CORE_SCHEMA, name: 'demo', version: '1.0.0' },
    '.claude-plugin/plugin.json': { name: 'demo' },
    'package.json': { name: 'demo', version: '1.0.0', keywords: ['pi-package'], pi: { skills: ['./skills'] } },
    'skills/hello/SKILL.md': SKILL('hello'),
    'skills/deep/nested/SKILL.md': SKILL('nested'),
    'rules/a.mdc': '---\ndescription: a\n---\nA',
  });
  const p = readPlugin(root);
  assert.deepEqual(p.skills.map((s) => s.dir), ['hello']);
  assert.equal(p.skills[0]!.frontmatter!.name, 'hello');
  assert.deepEqual(targets(p), ['pi', 'claude', 'codex', 'cursor']);
  assert.equal(nameFor(p, 'claude'), 'demo');
  assert.deepEqual(p.files.rules, ['rules/a.mdc']);
  assert.equal(frontmatter('no front').error, 'no YAML frontmatter');
});

test('main: help, unknown command, clients --json', async () => {
  const c = io(tmp(), { PATH: '' });
  assert.equal(await main([], c), 0);
  assert.match(c.stdout.join(''), /Usage: plugsmith/);
  assert.equal(await main(['nope'], c), 2);
  const j = io(tmp(), { PATH: '' });
  assert.equal(await main(['clients', '--json'], j), 0);
  assert.deepEqual(JSON.parse(j.stdout[0]!).map((d: any) => d.state), ['missing', 'missing', 'missing', 'missing']);
});
