import assert from 'node:assert/strict';
import test from 'node:test';
import { parseArgs } from '#lib/args.ts';
import { doctor, type Diagnosis } from '#lib/doctor.ts';
import { readPlugin } from '#lib/model.ts';
import { main } from '#lib/commands.ts';
import { tree, io, good, SKILL } from '#test/helpers.ts';

const run = (files: Record<string, string | object>) => {
  const list = doctor(readPlugin(tree(files)));
  return Object.fromEntries(list.map((d) => [d.client, d])) as Record<string, Diagnosis>;
};
const rules = (d: Diagnosis) => d.findings.map((f) => `${f.severity}:${f.rule}`);

test('doctor: a good plugin is usable in every client, Grok Bot included', () => {
  const r = run(good());
  for (const c of ['pi', 'claude', 'codex', 'cursor', 'grokbot']) assert.equal(r[c]!.verdict, 'ok', `${c}: ${JSON.stringify(r[c])}`);
  assert.equal(r.cursor!.manifest, '.cursor-plugin/plugin.json');
  assert.deepEqual(r.pi!.loads, ['skills (1)']);
  assert.equal(r.grokbot!.manifest, '.cursor-plugin/plugin.json');
  assert.ok(r.grokbot!.notes.some((n) => /\.claude-plugin\/plugin\.json and plugin\.json are not read/.test(n)));
});

test('doctor: Grok Bot reads the first manifest and does not fall back', () => {
  const r = run({ ...good(), '.cursor-plugin/plugin.json': '{ nope' });
  assert.equal(r.grokbot!.verdict, 'no');
  assert.deepEqual(rules(r.grokbot!), ['error:grokbot.manifest-json']);
});

test('doctor: Cursor and Grok Bot reading a fallback manifest is a maybe', () => {
  const files = { ...good() } as Record<string, string | object>;
  delete files['.cursor-plugin/plugin.json'];
  const r = run(files);
  assert.equal(r.cursor!.manifest, 'plugin.json');
  assert.equal(r.cursor!.verdict, 'maybe');
  assert.ok(r.cursor!.notes.some((n) => /^fallback: no \.cursor-plugin\/plugin\.json/.test(n)));
  assert.equal(r.grokbot!.manifest, '.claude-plugin/plugin.json');
  assert.equal(r.grokbot!.verdict, 'maybe');
  assert.ok(r.grokbot!.notes.includes('fallback: no .cursor-plugin/plugin.json, Grok Bot reads .claude-plugin/plugin.json'));
  for (const c of ['pi', 'claude', 'codex']) assert.equal(r[c]!.verdict, 'ok', c);
  delete files['.claude-plugin/plugin.json'];
  assert.equal(run(files).grokbot!.manifest, 'plugin.json');
  assert.equal(run(files).grokbot!.verdict, 'maybe');
});

test('doctor: a fallback with problems is an issue, not a maybe', () => {
  const files = { ...good(), '.claude-plugin/plugin.json': { name: 'demo', version: '1.0.0', minClientVersions: { sand: 'never' } } } as Record<string, string | object>;
  delete files['.cursor-plugin/plugin.json'];
  assert.equal(run(files).grokbot!.verdict, 'issues');
});

test('doctor: Grok Bot checks a Claude manifest against its own schema', () => {
  const files = { ...good(), '.claude-plugin/plugin.json': { name: 'MyPlugin', version: '1.0.0', description: 'D', author: { name: 'T' } } } as Record<string, string | object>;
  delete files['.cursor-plugin/plugin.json'];
  const r = run(files);
  assert.equal(r.grokbot!.manifest, '.claude-plugin/plugin.json');
  assert.equal(r.grokbot!.verdict, 'no');
  assert.ok(r.grokbot!.findings.some((f) => /kebab-case/.test(f.message)));
  assert.notEqual(r.claude!.verdict, 'no');
});

test('doctor: Grok Bot manifest fields', () => {
  const cursor = (extra: object) => run({ ...good(), '.cursor-plugin/plugin.json': { name: 'demo', version: '1.0.0', ...extra } }).grokbot!;
  assert.equal(cursor({ displayName: 'Demo' }).verdict, 'ok');
  assert.ok(!cursor({ displayName: 'Demo' }).notes.some((n) => /displayName/.test(n)));
  assert.deepEqual(rules(cursor({ minClientVersions: { sand: 'never' } })), ['warning:grokbot.min-version']);
  assert.equal(cursor({ minClientVersions: { sand: 'never' } }).verdict, 'issues');
  assert.ok(cursor({ minClientVersions: { sand: '1.4.0' } }).notes.includes('needs Grok Bot 1.4.0 or later (minClientVersions.sand)'));
  assert.equal(cursor({ minClientVersions: { sand: 'soon' } }).verdict, 'no');
  assert.equal(cursor({ capabilities: ['canvas'] }).verdict, 'ok');
  assert.equal(cursor({ capabilities: ['voice'] }).verdict, 'no');
  assert.equal(cursor({ homepage: 'not a url' }).verdict, 'no');
  assert.equal(cursor({ author: { email: 'a@b.co' } }).verdict, 'no');
  assert.equal(cursor({ variables: { type: 'array' } }).verdict, 'no');
  assert.equal(cursor({ variables: { type: 'object', properties: { API_TOKEN: { type: 'string' } } } }).verdict, 'ok');
  assert.equal(cursor({ skills: 3 }).verdict, 'no');
  assert.equal(cursor({ somethingElse: true }).verdict, 'ok');
});

test('doctor: an Agent Plugins 1.1.0 plugin.json alone', () => {
  const r = run({ 'plugin.json': { $schema: 'https://agent-plugins.org/schemas/1.1.0/plugin.schema.json', name: 'demo', version: '1.0.0' }, 'skills/hello/SKILL.md': SKILL('hello') });
  assert.equal(r.codex!.verdict, 'no');
  assert.ok(rules(r.codex!).includes('error:codex.schema-version'));
  assert.equal(r.grokbot!.verdict, 'issues');
  assert.deepEqual(rules(r.grokbot!), ['warning:grokbot.schema-id']);
  assert.equal(r.cursor!.verdict, 'maybe');
  assert.equal(r.pi!.verdict, 'issues');
  assert.equal(r.claude!.verdict, 'issues');
});

test('doctor: Cursor reads only skills and MCP from an Agent Plugins plugin.json', () => {
  const files = { ...good(), 'rules/style.mdc': '---\ndescription: Style\n---\nUse tabs.\n' } as Record<string, string | object>;
  delete files['.cursor-plugin/plugin.json'];
  const r = run(files);
  assert.equal(r.cursor!.manifest, 'plugin.json');
  assert.equal(r.cursor!.verdict, 'issues');
  assert.deepEqual(r.cursor!.ignores, ['rules']);
  assert.deepEqual(run({ ...good(), 'rules/style.mdc': '---\ndescription: Style\n---\nUse tabs.\n' }).cursor!.ignores, []);
});

test('doctor: no manifests at all', () => {
  const r = run({ 'skills/hello/SKILL.md': SKILL('hello') });
  for (const c of ['codex', 'cursor', 'grokbot']) assert.equal(r[c]!.verdict, 'no', c);
  assert.equal(r.claude!.verdict, 'issues');
  assert.equal(r.pi!.verdict, 'issues');
  assert.deepEqual(r.pi!.loads, ['skills (1)']);
});

test('doctor: a broken manifest blocks only the clients that read it', () => {
  const r = run({ ...good(), '.claude-plugin/plugin.json': '{ nope' });
  assert.equal(r.claude!.verdict, 'no');
  assert.equal(r.cursor!.verdict, 'ok');
  assert.equal(r.grokbot!.verdict, 'ok');
  assert.equal(run({ ...good(), '.codex-plugin/plugin.json': { name: 'demo', version: '1.0.0' } }).codex!.manifest, 'plugin.json');
  const files = { ...good(), '.codex-plugin/plugin.json': { name: 'demo', version: '1.0.0' } } as Record<string, string | object>;
  delete files['plugin.json'];
  const fallback = run(files);
  assert.equal(fallback.codex!.manifest, '.codex-plugin/plugin.json');
  assert.equal(fallback.codex!.name, 'demo');
  assert.notEqual(fallback.codex!.verdict, 'no');
});

test('doctor: an error that does not stop loading is an issue, not a no', () => {
  const pkg = { ...good()['package.json'], dependencies: { '@earendil-works/pi-coding-agent': '1.7.0' } };
  const r = run({ ...good(), 'package.json': pkg });
  assert.equal(r.pi!.verdict, 'issues');
  assert.ok(rules(r.pi!).includes('error:pi.host-dependency'));
});

test('doctor: Agent Plugins mcp.json and hooks.json findings go to the clients that read them', () => {
  const r = run({ ...good(), 'mcp.json': { mcpServers: {} }, 'hooks.json': { hooks: {} } });
  assert.ok(rules(r.codex!).includes('warning:core.mcp-schema'));
  assert.ok(rules(r.codex!).includes('error:core.hooks-schema'));
  assert.ok(rules(r.cursor!).includes('warning:core.mcp-schema'));
  assert.ok(!rules(r.cursor!).includes('error:core.hooks-schema'));
  assert.deepEqual(rules(r.claude!).filter((x) => x.includes('core.')), []);
});

test('doctor: Codex refusing a 1.1.0 plugin.json shows as an error', () => {
  const r = run({ ...good(), 'plugin.json': { $schema: 'https://agent-plugins.org/schemas/1.1.0/plugin.schema.json', name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.' } });
  assert.equal(r.codex!.verdict, 'no');
  assert.ok(rules(r.codex!).includes('error:codex.schema-version'));
});

test('doctor: text output', async () => {
  const c = io(tree({ ...good(), '.cursor-plugin/plugin.json': { name: 'demo', version: '1.0.0', $schema: '' } }));
  assert.equal(await main(['doctor', '--client', 'cursor,grokbot,grokbot'], c), 0);
  const out = c.stdout.join('\n');
  assert.match(out, /^cursor +ok +\.cursor-plugin\/plugin\.json · demo · loads skills \(1\)$/m);
  assert.match(out, /^grokbot +ok +\.cursor-plugin\/plugin\.json/m);
  assert.equal(out.match(/^grokbot/gm)!.length, 1);
  assert.doesNotMatch(out, /schema-id/);
});

test('doctor: does not look for clients on this machine', async () => {
  const root = tree(good());
  const c = io(root, { PATH: '' });
  assert.equal(await main(['doctor', '--json'], c), 0);
  const out = JSON.parse(c.stdout[0]!);
  assert.deepEqual(out.clients.map((d: Diagnosis) => d.client), ['pi', 'claude', 'codex', 'cursor', 'grokbot']);
});

test('doctor: exit code, --client, --strict', async () => {
  const bad = tree({ ...good(), '.cursor-plugin/plugin.json': { name: 'Demo', version: '1.0.0' } });
  assert.equal(await main(['doctor'], io(bad)), 1);
  assert.equal(await main(['doctor', '--client', 'pi,grokbot'], io(bad)), 1);
  assert.equal(await main(['doctor', '--client', 'pi'], io(bad)), 0);
  const files = { ...good(), 'rules/style.mdc': '---\ndescription: Style\n---\nUse tabs.\n' } as Record<string, string | object>;
  delete files['.cursor-plugin/plugin.json'];
  const partial = tree(files);
  assert.equal(await main(['doctor', '--client', 'cursor'], io(partial)), 0);
  assert.equal(await main(['doctor', '--client', 'cursor', '--strict'], io(partial)), 1);
  const plain = { ...good() } as Record<string, string | object>;
  delete plain['.cursor-plugin/plugin.json'];
  const fallback = tree(plain);
  assert.equal(await main(['doctor', '--client', 'cursor,grokbot'], io(fallback)), 0);
  assert.equal(await main(['doctor', '--client', 'cursor,grokbot', '--strict'], io(fallback)), 1);
});

test('--client grokbot: doctor only', async () => {
  const o = parseArgs(['doctor', '--client', 'cursor,grokbot']);
  assert.deepEqual(o.targets, ['cursor', 'grokbot']);
  assert.deepEqual(o.clients, ['cursor']);
  const c = io(tree(good()));
  assert.equal(await main(['install', '--client', 'grokbot', '--yes'], c), 2);
  assert.match(c.stderr.join('\n'), /can only check this client/);
  assert.equal(await main(['lint', '--client', 'grokbot'], io(tree(good()))), 2);
});
