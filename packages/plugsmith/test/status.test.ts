import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { main } from '#lib/commands.ts';
import { codexPlugins, piCopies, piSourceName } from '#lib/clients/state.ts';
import { tree, io, tmp, good } from '#test/helpers.ts';

test('pi copies: npm, local and disabled entries', () => {
  const home = tmp();
  const dev = tree(good());
  const agent = path.join(home, '.pi', 'agent');
  tree({ 'settings.json': { packages: ['npm:demo@1.0.0', { source: dev, extensions: [], skills: [], prompts: [], themes: [] }, 'npm:other'] } }, agent);
  const env = { HOME: home, PATH: '' };
  const list = piCopies('demo', env, home);
  assert.deepEqual(list.map((c) => [c.id, c.enabled, c.version]), [['npm:demo@1.0.0', true, '1.0.0'], [dev, false, '1.0.0']]);
  assert.equal(piSourceName('npm:@s/n@2', '/x/settings.json', env), '@s/n');
});

test('codex config.toml plugin tables', () => {
  const home = tmp();
  tree({ 'config.toml': '[features]\napps = true\n\n[plugins."demo@m"]\nenabled = false\n\n[plugins."x@y"]\nenabled = true\n' }, path.join(home, '.codex'));
  assert.deepEqual(codexPlugins({ HOME: home }), [{ id: 'demo@m', enabled: false }, { id: 'x@y', enabled: true }]);
});

test('status reports copies and conflicts', async () => {
  const home = tmp();
  const dev = tree(good());
  tree({ 'settings.json': { packages: ['npm:demo', dev] } }, path.join(home, '.pi', 'agent'));
  fs.mkdirSync(path.join(home, '.cursor', 'plugins', 'local', 'demo'), { recursive: true });
  const c = io(dev, { HOME: home, PATH: '' });
  assert.equal(await main(['status', '--json'], c), 0);
  const r = JSON.parse(c.stdout[0]!);
  const pi = r.clients.find((x: any) => x.client === 'pi');
  assert.deepEqual(pi.copies.map((x: any) => x.dev), [false, true]);
  assert.match(pi.notes[0], /2 copies enabled/);
  assert.equal(r.clients.find((x: any) => x.client === 'cursor').copies[0].id, 'demo@local');
});
