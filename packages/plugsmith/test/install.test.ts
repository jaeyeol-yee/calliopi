import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { main } from '#lib/commands.ts';
import { readJournal } from '#lib/journal.ts';
import { tree, io, tmp, good } from '#test/helpers.ts';
import { detect } from '#lib/clients/detect.ts';

const read = (f: string) => fs.readFileSync(f, 'utf8');

test('pi: install replaces the same package in place, uninstall restores bytes', async () => {
  const home = tmp();
  const dev = tree(good());
  const settings = path.join(home, '.pi', 'agent', 'settings.json');
  const original = `{\n  "defaultModel": "x",\n  "packages": ["npm:other", { "source": "npm:demo@1.0.0", "skills": [] }, "npm:z"]\n}\n`;
  tree({ '.pi/agent/settings.json': original }, home);
  const env = { HOME: home, PATH: '' };

  const dry = io(dev, env);
  assert.equal(await main(['install', '--client', 'pi', '--dry-run'], dry), 0);
  assert.match(dry.stdout.join(''), /replace npm:demo@1.0.0 with/);
  assert.equal(read(settings), original);

  const refused = io(dev, env, false);
  assert.equal(await main(['install', '--client', 'pi'], refused), 1);
  assert.equal(refused.asked.length, 1);
  assert.equal(read(settings), original);

  assert.equal(await main(['install', '--client', 'pi', '--yes'], io(dev, env)), 0);
  const after = JSON.parse(read(settings));
  assert.deepEqual(after.packages, ['npm:other', { source: dev, skills: [] }, 'npm:z']);
  assert.equal(after.defaultModel, 'x');
  assert.equal(readJournal(env).length, 1);
  assert.ok(fs.readdirSync(path.join(home, '.pi', 'agent', 'plugsmith', 'backups')).length);

  // Installing again is a no-op and keeps the record of what was replaced.
  const again = io(dev, env);
  assert.equal(await main(['install', '--client', 'pi', '--yes'], again), 0);
  assert.match(again.stdout.join(''), /already in place/);

  const st = io(dev, env);
  await main(['status', '--client', 'pi'], st);
  assert.match(st.stdout.join(''), /installed by plugsmith/);

  assert.equal(await main(['uninstall', '--yes'], io(dev, env)), 0);
  assert.equal(read(settings), original);
  assert.equal(readJournal(env).length, 0);
});

test('pi: --local writes the project file; uninstall refuses to clobber later edits', async () => {
  const home = tmp();
  const dev = tree(good());
  const proj = tmp();
  const env = { HOME: home, PATH: '' };
  assert.equal(await main(['install', dev, '--client', 'pi', '--local', '--yes'], io(proj, env)), 0);
  const file = path.join(proj, '.pi', 'settings.json');
  assert.deepEqual(JSON.parse(read(file)).packages, [dev]);
  fs.writeFileSync(file, '{"packages": []}\n');
  const u = io(proj, env);
  assert.equal(await main(['uninstall', dev, '--yes'], u), 1);
  assert.match(u.stdout.join(''), /changed after plugsmith wrote it/);
  assert.equal(read(file), '{"packages": []}\n');
});

test('install stops on lint errors unless --force', async () => {
  const home = tmp();
  const dev = tree({ ...good(), 'skills/hello/SKILL.md': '---\nname: other\n---\n' });
  const env = { HOME: home, PATH: '' };
  const c = io(dev, env);
  assert.equal(await main(['install', '--client', 'pi', '--yes'], c), 1);
  assert.match(c.stderr.join(''), /lint found/);
  assert.equal(await main(['install', '--client', 'pi', '--yes', '--force'], io(dev, env)), 0);
});

test('cursor: copies into plugins/local, reload copies again, uninstall restores a prior copy', async () => {
  const home = tmp();
  const dev = tree(good());
  const local = path.join(home, '.cursor', 'plugins', 'local', 'demo');
  tree({ 'plugin.json': '{"name":"demo","version":"0.9.0"}\n' }, local);
  tree({ 'x.txt': 'x' }, path.join(home, '.cursor', 'plugins', 'cache', 'mkt', 'demo'));
  const env = { HOME: home, PATH: '' };
  const c = io(dev, env);
  assert.equal(await main(['install', '--client', 'cursor', '--yes'], c), 0);
  assert.match(c.stdout.join(''), /demo@mkt is installed from a marketplace/);
  assert.ok(fs.existsSync(path.join(local, 'skills', 'hello', 'SKILL.md')));
  fs.writeFileSync(path.join(dev, 'skills', 'hello', 'extra.md'), 'new');
  assert.equal(await main(['reload', '--client', 'cursor'], io(dev, env)), 0);
  assert.ok(fs.existsSync(path.join(local, 'skills', 'hello', 'extra.md')));
  const st = io(dev, env);
  await main(['status', '--client', 'cursor', '--json'], st);
  const cur = JSON.parse(st.stdout[0]!).clients[0];
  assert.deepEqual(cur.copies.map((x: any) => [x.id, x.dev]), [['demo@local', true], ['demo@mkt', false]]);
  assert.deepEqual(cur.notes.filter((n: string) => /gone/.test(n)), []);
  assert.equal(await main(['uninstall', '--yes'], io(dev, env)), 0);
  assert.equal(read(path.join(local, 'plugin.json')), '{"name":"demo","version":"0.9.0"}\n');
  assert.ok(!fs.existsSync(path.join(local, 'skills')));
});

test('claude and codex without a CLI are skipped with a hint', async () => {
  const dev = tree(good());
  const c = io(dev, { HOME: tmp(), PATH: '' });
  assert.equal(await main(['install', '--client', 'claude,codex', '--yes'], c), 1);
  assert.match(c.stdout.join(''), /claude --plugin-dir/);
  assert.match(c.stdout.join(''), /codex not on PATH/);
});

// Real CLIs in throwaway homes. Slow; run with PLUGSMITH_IT=1.
const it = process.env.PLUGSMITH_IT === '1';

test('claude round trip with the real CLI', { skip: !it || !detect('claude').found }, async () => {
  const home = tmp();
  const env = { HOME: home, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: path.join(home, '.claude') };
  const dev = tree(good());
  const settingsFile = path.join(home, '.claude', 'settings.json');
  assert.equal(await main(['install', '--client', 'claude', '--yes'], io(dev, env)), 0);
  const st = io(dev, env);
  await main(['status', '--client', 'claude', '--json'], st);
  const copies = JSON.parse(st.stdout[0]!).clients[0].copies;
  assert.deepEqual(copies.map((x: any) => [x.id, x.enabled, x.dev]), [['demo@demo', true, true]]);
  // The plugin is its own marketplace: the file is in the plugin, nothing is linked elsewhere.
  assert.ok(fs.existsSync(path.join(dev, '.claude-plugin', 'marketplace.json')));
  assert.equal(await main(['uninstall', '--yes'], io(dev, env)), 0);
  const after = io(dev, env);
  await main(['status', '--client', 'claude', '--json'], after);
  assert.deepEqual(JSON.parse(after.stdout[0]!).clients[0].copies, []);
  assert.ok(!fs.existsSync(settingsFile) || !read(settingsFile).includes('"demo@demo": true'));
  assert.ok(!fs.existsSync(path.join(dev, '.claude-plugin', 'marketplace.json')), 'uninstall removes the marketplace file it wrote');
});

test('codex round trip with the real CLI', { skip: !it || !(process.env.PLUGSMITH_CODEX_BIN || detect('codex').found) }, async () => {
  const home = tmp();
  const env = { HOME: home, PATH: process.env.PATH, CODEX_HOME: path.join(home, '.codex'), PLUGSMITH_CODEX_BIN: process.env.PLUGSMITH_CODEX_BIN };
  fs.mkdirSync(env.CODEX_HOME, { recursive: true });
  const dev = tree(good());
  assert.equal(await main(['install', '--client', 'codex', '--yes'], io(dev, env)), 0);
  assert.match(read(path.join(home, '.codex', 'config.toml')), /\[plugins\."demo@demo"\]/);
  assert.ok(fs.existsSync(path.join(dev, '.agents', 'plugins', 'marketplace.json')));
  assert.equal(await main(['uninstall', '--yes'], io(dev, env)), 0);
  assert.doesNotMatch(read(path.join(home, '.codex', 'config.toml')), /demo@demo|marketplaces\.demo/);
  assert.ok(!fs.existsSync(path.join(dev, '.agents', 'plugins', 'marketplace.json')));
});

test('selfMarket: writes a marketplace file, reuses one that lists the plugin, refuses another source', async () => {
  const { selfMarket } = await import('#lib/install.ts');
  const root = tree(good());
  const fresh = selfMarket(root, 'claude', 'demo');
  assert.equal(fresh.market, 'demo');
  assert.deepEqual(JSON.parse(fresh.write!).plugins, [{ name: 'demo', source: './' }]);
  tree({ '.claude-plugin/marketplace.json': { name: 'mine', owner: { name: 'x' }, plugins: [{ name: 'demo', source: './' }] } }, root);
  assert.deepEqual(selfMarket(root, 'claude', 'demo'), { market: 'mine' });
  tree({ '.claude-plugin/marketplace.json': { name: 'mine', plugins: [{ name: 'demo', source: './plugins/demo' }] } }, root);
  assert.match(selfMarket(root, 'claude', 'demo').problem!, /another source/);
  tree({ '.agents/plugins/marketplace.json': { name: 'm', plugins: [{ name: 'other', source: { source: 'local', path: './x' } }] } }, root);
  const added = JSON.parse(selfMarket(root, 'codex', 'demo').write!);
  assert.deepEqual(added.plugins.map((e: any) => [e.name, e.source.path]), [['other', './x'], ['demo', './']]);
});
