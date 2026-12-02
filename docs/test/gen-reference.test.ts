import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandsPage, extensionFiles, parameterRows, prose, schemaType, toolsPage, type Registered } from '#scripts/gen-reference.ts';

test('extension entry files as Pi finds them: top-level .ts and <dir>/index.ts of the manifest dirs', () => {
  const files = extensionFiles();
  assert.ok(files.includes('packages/calliopi-fanout/extensions/index.ts'));
  assert.ok(files.includes('packages/ui/extensions/usage.ts'));
  assert.ok(!files.some((f) => f.includes('/runtime/')), 'subdirectories without index.ts are not entries');
});

test('schema types and parameter rows, nested properties flattened', () => {
  assert.equal(schemaType({ type: 'string' }), 'string');
  assert.equal(schemaType({ anyOf: [{ const: 'one' }, { const: 'many' }] }), '"one" \\| "many"');
  assert.equal(schemaType({ type: 'array', items: { type: 'object' } }), 'object[]');
  const rows = parameterRows({ type: 'object', required: ['tasks'], properties: {
    tasks: { type: 'array', description: 'Up to 4', items: { type: 'object', required: ['task'], properties: { task: { type: 'string' }, role: { type: 'string' } } } },
    background: { type: 'boolean', description: 'Default true' },
  } });
  assert.deepEqual(rows, [
    '| `tasks` | `object[]` | 필수 | Up to 4 |',
    '| `tasks[].task` | `string` | 필수 |  |',
    '| `tasks[].role` | `string` | 선택 |  |',
    '| `background` | `boolean` | 선택 | Default true |',
  ]);
});

test('source text is safe for Vue: tags and braces escaped outside code spans', () => {
  assert.equal(prose('use <row> and {{x}} or `<row>`'), 'use &lt;row&gt; and &#123;&#123;x&#125;&#125; or `<row>`');
});

test('pages: commands sorted with their package, tools with the model-facing text quoted', () => {
  const registered: Registered[] = [
    { pkg: 'ui', file: 'packages/ui/extensions/usage.ts', commands: [{ name: 'cl-usage', description: '사용량 | 상태' }], tools: [] },
    { pkg: 'core', file: 'packages/core/extensions/web-fetch.ts', commands: [{ name: 'cl-a', description: 'a' }],
      tools: [{ name: 'web_fetch', description: 'Fetch a page.\nSecond line <b>.', parameters: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } } }] },
  ];
  const commands = commandsPage(registered);
  assert.ok(commands.indexOf('`/cl-a`') < commands.indexOf('`/cl-usage`'));
  assert.match(commands, /\| `\/cl-usage` \| 사용량 \\\| 상태 \| \[ui\]\(\.\.\/packages\/ui\.md\) \|/);
  const tools = toolsPage(registered);
  assert.match(tools, /## `web_fetch`\n\n패키지: \[core\]/);
  assert.match(tools, /> Fetch a page\.\n> Second line &lt;b&gt;\./);
  assert.match(tools, /\| `url` \| `string` \| 필수 \|/);
});
