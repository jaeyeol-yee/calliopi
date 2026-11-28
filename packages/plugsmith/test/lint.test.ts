import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { lintPlugin, lint } from '#lib/lint/index.ts';
import { readPlugin } from '#lib/model.ts';
import { claudeNameProblem } from '#lib/lint/clients.ts';
import { main } from '#lib/commands.ts';
import { tree, io, SKILL, CORE_SCHEMA } from '#test/helpers.ts';

/** A plugin that passes every layer for all four clients. */
export const good = () => ({
  'plugin.json': { $schema: CORE_SCHEMA, name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.' },
  '.claude-plugin/plugin.json': { name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.', author: { name: 'T' } },
  '.cursor-plugin/plugin.json': { name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.' },
  'package.json': { name: 'demo', version: '1.0.0', description: 'Demo plugin for tests.', keywords: ['pi-package'], pi: { skills: ['./skills'] } },
  'skills/hello/SKILL.md': SKILL('hello'),
});

const rules = (files: Record<string, string | object>, clients?: any) => {
  const p = readPlugin(tree(files));
  return lintPlugin(p, clients).map((f) => `${f.severity}:${f.rule}`);
};
const has = (list: string[], item: string) => assert.ok(list.includes(item), `expected ${item} in ${JSON.stringify(list)}`);
const lacks = (list: string[], prefix: string) => assert.ok(!list.some((r) => r.includes(prefix)), `unexpected ${prefix} in ${JSON.stringify(list)}`);

test('a good plugin has no errors or warnings', () => {
  const r = rules(good());
  assert.deepEqual(r.filter((x) => !x.startsWith('info:')), []);
});

test('core: $schema, name, unknown fields, mcp, hooks, symlink escape', () => {
  has(rules({ ...good(), 'plugin.json': { name: 'demo' } }), 'error:core.schema');
  has(rules({ ...good(), 'plugin.json': { $schema: 'https://agent-plugins.org/schemas/9.9.9/plugin.schema.json', name: 'demo' } }), 'error:core.schema');
  has(rules({ ...good(), 'plugin.json': { $schema: CORE_SCHEMA, name: 'Bad--Name' } }), 'error:core.name');
  has(rules({ ...good(), 'plugin.json': { $schema: CORE_SCHEMA, name: 'demo', version: '1.0.0', skills: './x' } }), 'warning:core.unknown-field');
  has(rules({ ...good(), 'plugin.json': { $schema: CORE_SCHEMA, name: 'demo', version: 1 } }), 'error:core.manifest');
  has(rules({ ...good(), 'plugin.json': '{ nope' }), 'error:core.manifest-json');
  has(rules({ ...good(), 'mcp.json': { mcpServers: {} } }), 'error:core.mcp-schema');
  const mcp = (server: object) => ({ $schema: 'https://agent-plugins.org/schemas/1.1.0/mcp.schema.json', mcpServers: { s: server } });
  has(rules({ ...good(), 'mcp.json': mcp({ type: 'stdio', command: '../x' }) }), 'error:core.mcp-path');
  has(rules({ ...good(), 'mcp.json': mcp({ type: 'stdio', command: './bin/missing' }) }), 'error:core.mcp-path');
  lacks(rules({ ...good(), 'mcp.json': mcp({ type: 'stdio', command: 'node', args: ['x'] }) }), 'core.mcp');
  has(rules({ ...good(), 'hooks.json': { hooks: {} } }), 'error:core.hooks-schema');
  has(rules({ ...good(), 'mcp.json/x': 'dir' }), 'error:core.location-kind');
  const root = tree(good());
  fs.symlinkSync('/etc', path.join(root, 'skills', 'escape'));
  has(lintPlugin(readPlugin(root)).map((f) => `${f.severity}:${f.rule}`), 'error:core.symlink-escape');
  has(rules({ 'package.json': { name: 'x', keywords: ['pi-package'] }, 'skills/a/SKILL.md': SKILL('a') }, ['pi', 'codex']), 'warning:core.missing');
});

test('skills: name, directory, description, links', () => {
  has(rules({ ...good(), 'skills/hello/SKILL.md': SKILL('Hello') }), 'error:skills.name');
  has(rules({ ...good(), 'skills/hello/SKILL.md': SKILL('other') }), 'error:skills.name-dir');
  has(rules({ ...good(), 'skills/hello/SKILL.md': '---\nname: hello\n---\nx' }), 'error:skills.description');
  has(rules({ ...good(), 'skills/hello/SKILL.md': SKILL('hello', 'x'.repeat(1025)) }), 'error:skills.description');
  has(rules({ ...good(), 'skills/hello/SKILL.md': SKILL('hello', 'short') }), 'warning:skills.description-short');
  has(rules({ ...good(), 'skills/hello/SKILL.md': 'no frontmatter' }), 'error:skills.frontmatter');
  has(rules({ ...good(), 'skills/hello/SKILL.md': `${SKILL('hello')}\nSee [ref](references/x.md).\n` }), 'error:skills.reference-missing');
  has(rules({ ...good(), 'skills/hello/SKILL.md': `${SKILL('hello')}\nSee [ref](../../../x.md).\n` }), 'error:skills.reference-escape');
  lacks(rules({ ...good(), 'skills/hello/SKILL.md': `${SKILL('hello')}\nStrip \`[#1](url)\` links.\n\`\`\`\n[a](b)\n\`\`\`\n` }), 'skills.reference');
  lacks(rules({ ...good(), 'skills/hello/SKILL.md': `${SKILL('hello')}\nSee [ref](references/x.md).\n`, 'skills/hello/references/x.md': 'x' }), 'skills.reference');
});

test('pi: package.json, manifest paths, host dependencies', () => {
  has(rules({ ...good(), 'package.json': { name: 'demo', version: '1.0.0', pi: { skills: ['./nope'] } } }, ['pi']), 'error:pi.path');
  has(rules({ ...good(), 'package.json': { name: 'demo', version: '1.0.0', pi: { skills: './skills' } } }, ['pi']), 'error:pi.manifest');
  has(rules({ ...good(), 'package.json': { name: 'demo', pi: {} } }, ['pi']), 'warning:pi.keyword');
  has(rules({ ...good(), 'package.json': { name: 'demo', keywords: ['pi-package'], pi: {}, dependencies: { typebox: '^1' } } }, ['pi']), 'error:pi.host-dependency');
  has(rules({ ...good(), 'package.json': { name: 'demo', keywords: ['pi-package'], pi: {}, peerDependencies: { typebox: '^1' } } }, ['pi']), 'warning:pi.host-peer-range');
  lacks(rules({ ...good(), 'package.json': { name: 'demo', keywords: ['pi-package'], pi: { extensions: ['./ext/*.ts', '!./ext/old.ts'] } } }, ['pi']), 'pi.path');
});

test('claude: name, layout, paths, version pin', () => {
  assert.equal(claudeNameProblem('claude-tools')?.severity, 'error');
  assert.equal(claudeNameProblem('official-claude-x')?.severity, 'error');
  assert.equal(claudeNameProblem('mcp-for-claude')?.severity, 'warning');
  assert.equal(claudeNameProblem('Deploy_Tools')?.severity, 'warning');
  assert.equal(claudeNameProblem('deploy-tools'), undefined);
  has(rules({ ...good(), '.claude-plugin/skills/a/SKILL.md': SKILL('a') }, ['claude']), 'error:claude.layout');
  has(rules({ ...good(), '.claude-plugin/plugin.json': { name: 'demo', agents: ['./agents/'] } }, ['claude']), 'error:claude.agents');
  has(rules({ ...good(), '.claude-plugin/plugin.json': { name: 'demo', skills: 'extra' } }, ['claude']), 'error:claude.path');
  has(rules({ ...good(), '.claude-plugin/plugin.json': { name: 'demo', commands: './cmd\\x.md' } }, ['claude']), 'error:claude.path');
  has(rules(good(), ['claude']), 'info:cross.claude-version-pin');
});

test('codex and cursor layers', () => {
  const withOpenai = (openai: object) => ({ ...good(), 'plugin.json': { $schema: CORE_SCHEMA, name: 'demo', version: '1.0.0', extensions: { 'com.openai': openai } } });
  has(rules(withOpenai({ apps: './.app.json' }), ['codex']), 'error:codex.path');
  has(rules(withOpenai({ interface: { defaultPrompt: 'x' } }), ['codex']), 'error:codex.interface');
  has(rules({ ...withOpenai({}), '.codex-plugin/plugin.json': { name: 'demo' } }, ['codex']), 'warning:codex.overlay-ignored');
  has(rules({ ...good(), '.cursor-plugin/plugin.json': { name: 'Demo' } }, ['cursor']), 'error:cursor.name');
  has(rules({ ...good(), 'rules/a.mdc': 'no frontmatter' }, ['cursor']), 'error:cursor.rule');
  has(rules({ ...good(), 'rules/a.mdc': '---\nalwaysApply: yes please\n---\nx' }, ['cursor']), 'error:cursor.rule');
  const mcp = { $schema: 'https://agent-plugins.org/schemas/1.1.0/mcp.schema.json', mcpServers: { s: { type: 'stdio', command: 'node', cwd: '${PLUGIN_ROOT}' } } };
  has(rules({ ...good(), 'mcp.json': mcp }, ['cursor']), 'warning:cursor.mcp-placeholder');
});

test('cross: names, versions, marketplace entry, duplicates', () => {
  has(rules({ ...good(), 'package.json': { name: 'demo', version: '2.0.0', keywords: ['pi-package'], pi: {} } }), 'error:cross.version');
  has(rules({ ...good(), '.claude-plugin/plugin.json': { name: 'other', version: '1.0.0', description: 'Demo plugin for tests.' } }), 'warning:cross.name');
  lacks(rules({ ...good(), 'package.json': { name: '@me/demo', version: '1.0.0', description: 'Demo plugin for tests.', keywords: ['pi-package'], pi: {} } }), 'cross.name');
  const repo = tree({ '.git/HEAD': 'x', '.claude-plugin/marketplace.json': { name: 'm', plugins: [{ name: 'renamed', source: './plugins/demo' }] } });
  tree(good(), path.join(repo, 'plugins', 'demo'));
  has(lintPlugin(readPlugin(path.join(repo, 'plugins', 'demo'))).map((f) => `${f.severity}:${f.rule}`), 'warning:cross.marketplace-name');
  has(rules({ ...good(), 'commands/hello.md': 'x' }), 'info:dup.command-skill');
});

test('lint command: exit codes and JSON', async () => {
  const root = tree(good());
  const c = io(root, { PATH: '' });
  assert.equal(await main(['lint', '--json'], c), 0);
  const r = JSON.parse(c.stdout[0]!);
  assert.deepEqual(r.clients, ['pi', 'claude', 'codex', 'cursor']);
  assert.equal(r.external[0].ran, false);
  const bad = tree({ ...good(), 'skills/hello/SKILL.md': SKILL('hello', 'short') });
  assert.equal(await main(['lint', bad], io(bad, { PATH: '' })), 0);
  assert.equal(await main(['lint', bad, '--strict'], io(bad, { PATH: '' })), 1);
  assert.equal(lint(bad, { env: { PATH: '' } }).counts.warning, 1);
});
