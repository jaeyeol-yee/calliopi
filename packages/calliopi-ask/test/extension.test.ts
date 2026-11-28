import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const PI = spawnSync('pi', ['--version'], { encoding: 'utf8' }).status === 0 ? 'pi' : undefined;
const EXT = path.join(import.meta.dirname, '..', 'extensions', 'ask.ts');
const FAUX = path.join(import.meta.dirname, 'faux.ts');

const ask = { questions: [{ id: 'layout', title: 'Layout', prompt: 'Which?', choice: 'one', options: [{ id: 'a', label: 'A', preview: '<row><text>a</text></row>' }, { id: 'b', label: 'B' }] }] };

/** Run pi -p with a scripted model that calls ask_user with `args`; return the tool result JSON. */
function result(args: object, env: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-ext-'));
  const script = path.join(dir, 'faux.json');
  fs.writeFileSync(script, JSON.stringify([{ tool: 'ask_user', args }, { text: 'done' }]));
  const r = spawnSync(PI!, ['-p', '--mode', 'json', '--no-session', '--no-extensions', '--no-skills', '--no-context-files', '--no-mcp', '--no-approve',
    '-e', EXT, '-e', FAUX, '--model', 'faux/eval', 'go'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PI_OFFLINE: '1', PLUGSMITH_FAUX: script, CALLIOPI_AGENT_DIR: '', ...env }, timeout: 60_000 });
  const end = r.stdout.split('\n').filter((l) => l.includes('"tool_execution_end"')).map((l) => JSON.parse(l))[0];
  assert.ok(end, r.stderr);
  return JSON.parse(end.result.content[0].text);
}

test('pi -p: nobody to answer', { skip: !PI }, () => {
  const r = result(ask);
  assert.equal(r.status, 'unavailable');
  assert.match(r.reason, /non-interactive/);
});

test('a subagent child does not ask', { skip: !PI }, () => {
  const r = result(ask, { CALLIOPI_AGENT_DIR: '/tmp/x' });
  assert.equal(r.status, 'unavailable');
  assert.match(r.reason, /subagent/);
});

test('an invalid request comes back with paths', { skip: !PI }, () => {
  const r = result({ questions: [{ ...ask.questions[0], title: 'A far too long title', options: [{ id: 'a', label: 'A', preview: '<row><box/></row>' }] }] });
  assert.equal(r.status, 'invalid');
  assert.deepEqual(r.errors.map((e: any) => e.at), ['questions[0].title', 'questions[0].options']);
});
