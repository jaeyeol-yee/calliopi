import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { main } from '#lib/commands.ts';
import { lint } from '#lib/lint/index.ts';
import { KINDS } from '#lib/scaffold.ts';
import { io, tmp } from '#test/helpers.ts';

test('create: every client and every component kind lints clean', async () => {
  const cwd = tmp();
  const c = io(cwd, { PATH: '' });
  assert.equal(await main(['create', 'kit', '--with', KINDS.join(',')], c), 0, c.stderr.join('\n'));
  const r = lint(path.join(cwd, 'kit'), { env: { PATH: '' }, external: false });
  assert.deepEqual(r.findings.filter((f) => f.severity !== 'info'), []);
  assert.deepEqual(r.clients, ['pi', 'claude', 'codex', 'cursor']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cwd, 'kit', 'package.json'), 'utf8')).pi.extensions, ['./extensions']);
});

test('create: one client, bad names, non-empty target, dry run', async () => {
  const cwd = tmp();
  assert.equal(await main(['create', 'solo', '--client', 'claude'], io(cwd)), 0);
  assert.ok(!fs.existsSync(path.join(cwd, 'solo', 'package.json')));
  assert.ok(fs.existsSync(path.join(cwd, 'solo', 'plugin.json')));
  const e = io(cwd);
  assert.equal(await main(['create', 'Bad_Name'], e), 1);
  assert.match(e.stderr[0]!, /lowercase/);
  assert.equal(await main(['create', 'solo'], io(cwd)), 1);
  assert.equal(await main(['create', 'dry', '--dry-run'], io(cwd)), 0);
  assert.ok(!fs.existsSync(path.join(cwd, 'dry')));
});

test('add: component files, merged JSON, Pi extension listing', async () => {
  const cwd = tmp();
  await main(['create', 'kit'], io(cwd));
  const root = path.join(cwd, 'kit');
  assert.equal(await main(['add', 'skill', 'second', root], io(cwd)), 0);
  assert.equal(await main(['add', 'mcp', 'one', root], io(cwd)), 0);
  assert.equal(await main(['add', 'mcp', 'two', root], io(cwd)), 0);
  const mcp = JSON.parse(fs.readFileSync(path.join(root, 'mcp.json'), 'utf8'));
  assert.deepEqual(Object.keys(mcp.mcpServers), ['one', 'two']);
  assert.equal(await main(['add', 'pi-extension', 'tool', root], io(cwd)), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).pi.extensions, ['./extensions']);
  const r = lint(root, { env: { PATH: '' }, external: false });
  assert.deepEqual(r.findings.filter((f) => f.severity !== 'info'), []);
  assert.equal(await main(['add', 'widget', 'x', root], io(cwd)), 1);
  assert.equal(await main(['add', 'skill', 'x', tmp()], io(cwd)), 1);
});
