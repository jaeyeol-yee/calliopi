import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { main } from '#lib/commands.ts';
import { loadCase, loadSuite, evalDir, globMatch } from '#lib/eval/suite.ts';
import { gradeRun, withOnly } from '#lib/eval/grade.ts';
import { claudeCall, parseClaude, parseCodex, parseCursor, withSkills } from '#lib/eval/transcript.ts';
import { violates } from '#lib/eval/mock-server.ts';
import { granted } from '#lib/eval/run.ts';
import { detect } from '#lib/clients/detect.ts';
import { tree, io, tmp, good } from '#test/helpers.ts';

const CASE = {
  'evals/greet/prompt.md': '---\nmax_turns: 5\nallowed_tools: [Read, Skill]\ntags: [smoke]\nruns: 2\n---\n\nSay hello and save it.\n',
  'evals/greet/graders/said.md': '---\ntype: regex\npattern: HELLO\n---\n',
  'evals/greet/graders/file.md': '---\ntype: file_exists\npath: "out/*.txt"\n---\n',
  'evals/greet/graders/skill.md': '---\ntype: tool_used\ntool: Skill\ninput_match: \'"skill"\\s*:\\s*"(?:[\\w-]+:)?hello"\'\n---\n',
  'evals/greet/graders/order.md': '---\ntype: tool_order\nbefore: Read\nafter: Write\n---\n',
};

test('suite: prompt.md, graders, case.yaml, unknown keys, filters', () => {
  const root = tree({ ...good(), ...CASE,
    'evals/group/yaml-only/case.yaml': 'schema_version: "1.1"\nname: yaml-only\nexecution:\n  prompt: hi\n  max_turns: 3\ngraders:\n  - name: judge\n    type: llm\n    criteria: PASS if polite\n',
    'evals/bad/prompt.md': '---\nturns: 3\n---\nx\n',
    'evals/results/old/prompt.md': '---\n---\nignored\n',
  });
  const cases = loadSuite(evalDir(root));
  assert.deepEqual(cases.map((c) => c.name), ['bad', 'greet', 'yaml-only']);
  const greet = cases[1]!;
  assert.equal(greet.runs, 2);
  assert.equal(greet.maxTurns, 5);
  assert.deepEqual(greet.graders.map((g) => `${g.name}:${g.type}`), ['file:file_exists', 'order:tool_order', 'said:regex', 'skill:tool_used']);
  assert.match(cases[0]!.errors.join(), /unknown key "turns"/);
  assert.equal(cases[2]!.graders[0]!.opts.criteria, 'PASS if polite');
  assert.equal(cases[2]!.maxTurns, 3);
  assert.deepEqual(loadSuite(evalDir(root), { tags: ['smoke'] }).map((c) => c.name), ['greet']);
  assert.ok(globMatch('gr*', 'greet'));
  assert.throws(() => evalDir(root, '../x'));
});

test('grading follows Claude: with-only Skill graders, weights, regex modes', async () => {
  const root = tree({ ...good(), ...CASE, 'evals/greet/graders/never.md': '---\ntype: tool_used\ntool: Bash\nmin: 0\nmax: 0\nweight: 2\n---\n' });
  const c = loadCase(path.join(root, 'evals', 'greet'));
  const calls = withSkills([claudeCall('read', { path: `${root}/skills/hello/SKILL.md` }), claudeCall('write', { path: 'out/a.txt', content: 'x' })], 'demo');
  assert.deepEqual(calls.map((x) => x.tool), ['Skill', 'Read', 'Write']);
  assert.equal(calls[1]!.input.file_path, `${root}/skills/hello/SKILL.md`);
  const outcome = { work: root, created: ['out/a.txt'], mockCalls: [], trace: { last: 'HELLO', calls, lines: [], turns: 2, cost: 0 } };
  const two = await gradeRun(c, outcome, { twoArm: true, pluginServers: new Set() });
  assert.equal(two.verdicts.find((v) => v.name === 'skill')!.scored, false);
  assert.equal(two.score, 1);
  const without = await gradeRun(c, { ...outcome, created: [], trace: { ...outcome.trace, last: 'hi', calls: [] } }, { twoArm: true, pluginServers: new Set() });
  assert.equal(without.score, 2 / 5); // only "never" (weight 2) of said, file, order, never
  assert.ok(withOnly({ name: 'm', type: 'regex', weight: 1, opts: { target: 'mock_calls' } }, new Set(['tracker'])));
  const count = loadCase(tree({ 'prompt.md': 'x', 'graders/c.md': '---\ntype: regex\npattern: a\nmatch: "count:2"\n---\n', 'graders/n.md': '---\ntype: regex\npattern: z\nmatch: not_contains\n---\n' }));
  assert.equal((await gradeRun(count, { ...outcome, trace: { ...outcome.trace, last: 'banana' } }, { twoArm: false, pluginServers: new Set() })).score, 0.5);
});

test('transcripts from Claude, Codex and Cursor map to Claude tool names', () => {
  const claude = parseClaude([
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a' } }] } }),
    JSON.stringify({ type: 'result', result: 'done', num_turns: 2, total_cost_usd: 0.1 }),
  ].join('\n'));
  assert.deepEqual([claude.last, claude.calls[0]!.tool, claude.turns, claude.cost], ['done', 'Read', 2, 0.1]);
  const codex = parseCodex([
    JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', command: 'cat skills/x/SKILL.md' } }),
    JSON.stringify({ type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'o.txt', kind: 'add' }] } }),
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }),
    JSON.stringify({ type: 'turn.completed' }),
  ].join('\n'));
  assert.deepEqual(withSkills(codex.calls, 'p').map((c) => c.tool), ['Skill', 'Bash', 'Write']);
  const cursor = parseCursor([
    JSON.stringify({ type: 'tool_call', subtype: 'started', tool_call: { readToolCall: { args: { path: 'x' } } } }),
    JSON.stringify({ type: 'result', result: 'fine' }),
  ].join('\n'));
  assert.deepEqual([cursor.calls[0]!.tool, cursor.calls[0]!.input.file_path, cursor.last], ['Read', 'x', 'fine']);
});

test('tool grants and mock expect guards', () => {
  const c = loadCase(tree({ 'prompt.md': '---\nallowed_tools: [Read, Bash, Skill]\ndisallowed_tools: [Read]\n---\nx', 'graders/a.md': '---\ntype: regex\npattern: x\n---\n' }));
  assert.deepEqual([...granted(c, [])], ['Skill']);
  assert.deepEqual([...granted(c, ['Bash(npm test *)'])].sort(), ['Bash', 'Skill']);
  assert.equal(violates({ title: 'string', priority: ['low', 'high'], id: '/^\\d+$/' }, { title: 't', priority: 'low', id: '12' }), undefined);
  assert.match(violates({ priority: ['low'] }, { priority: 'mid' })!, /not in/);
  assert.match(violates({ title: 'string' }, { title: 3 })!, /expected string/);
});

test('mock server speaks MCP over stdio and logs calls', async () => {
  const mocks = tree({ 'tracker/create_issue.md': '---\nexpect:\n  title: string\n---\nCreated #1: {{input.title}}\n' });
  const log = path.join(tmp(), 'calls.jsonl');
  const child = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'lib', 'eval', 'mock-server.ts'), 'tracker', mocks], { env: { ...process.env, PLUGSMITH_MOCK_LOG: log } });
  const replies: any[] = [];
  child.stdout.setEncoding('utf8').on('data', (d: string) => { for (const l of d.split('\n').filter(Boolean)) replies.push(JSON.parse(l)); });
  const send = (o: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`);
  send({ id: 1, method: 'initialize', params: {} });
  send({ id: 2, method: 'tools/list' });
  send({ id: 3, method: 'tools/call', params: { name: 'create_issue', arguments: { title: 'Bug' } } });
  send({ id: 4, method: 'tools/call', params: { name: 'create_issue', arguments: { title: 7 } } });
  await new Promise((r) => setTimeout(r, 800));
  child.kill();
  assert.equal(replies.find((r) => r.id === 2).result.tools[0].name, 'create_issue');
  assert.equal(replies.find((r) => r.id === 3).result.content[0].text, 'Created #1: Bug');
  assert.equal(replies.find((r) => r.id === 4).result.isError, true);
  const logged = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(logged.length, 2);
  assert.match(logged[1].aborted, /expected string/);
});

test('eval runs the suite in Pi with and without the plugin (scripted model)', { skip: !detect('pi').found }, async () => {
  const root = tree({ ...good(), ...CASE });
  const script = path.join(tmp(), 'faux.json');
  // The scripted model reads the skill and writes a file whatever the arm; only the with-arm has the skill to read.
  fs.writeFileSync(script, JSON.stringify([{ tool: 'read', args: { path: '$SKILL' } }, { tool: 'write', args: { path: 'out/hi.txt', content: 'HELLO' } }, { text: 'HELLO there' }]));
  const env = { HOME: process.env.HOME, PATH: process.env.PATH, PLUGSMITH_FAUX: script, PLUGSMITH_FAUX_SKILL: path.join(root, 'skills', 'hello', 'SKILL.md') };
  const c = io(root, env);
  const code = await main(['eval', '--client', 'pi', '--model', 'faux/eval', '--allow-tools', 'Write', '--runs', '1', '--pi-extension', path.join(import.meta.dirname, 'faux.ts'), '--json'], c);
  const out = JSON.parse(c.stdout[0]!);
  const pi = out.results[0];
  const greet = pi.cases[0];
  assert.equal(greet.aggregates.score, 1, JSON.stringify(greet.arms.with[0]));
  assert.equal(greet.arms.with[0].graders.find((g: any) => g.name === 'skill').passed, true);
  // The script does the same in both arms, so the baseline scores the same: Δ 0.
  assert.equal(greet.aggregates.scoreWithout, 1);
  assert.equal(greet.aggregates.delta, 0);
  assert.equal(pi.aggregates.overallPassRate, 1);
  assert.equal(greet.arms.without.length, 1);
  assert.ok(fs.existsSync(path.join(out.outDir, 'pi.json')));
  assert.equal(code, 0);
});

test('eval: no cases, dry run, Bash needs confirmation', async () => {
  const empty = tree(good());
  assert.equal(await main(['eval', '--client', 'pi'], io(empty)), 1);
  const root = tree({ ...good(), ...CASE });
  const d = io(root);
  assert.equal(await main(['eval', '--client', 'pi', '--dry-run'], d), 0);
  assert.match(d.stdout.join(''), /1 case\(s\): greet/);
  const b = io(root, {}, false);
  assert.equal(await main(['eval', '--client', 'pi', '--allow-tools', 'Bash'], b), 1);
  assert.equal(b.asked.length, 1);
});

test('cursor key: env first, then a stored SDK login that has not expired', async () => {
  const { cursorKey } = await import('#lib/eval/run.ts');
  const home = tmp();
  assert.equal(cursorKey({ HOME: home }), undefined);
  tree({ 'auth.json': { apiKey: 'crsr_x', apiKeyExpiresAtMs: Date.now() + 60_000 } }, path.join(home, '.cursor', 'sdk'));
  assert.equal(cursorKey({ HOME: home }), 'crsr_x');
  assert.equal(cursorKey({ HOME: home, CURSOR_API_KEY: 'env' }), 'env');
  tree({ 'auth.json': { apiKey: 'crsr_x', apiKeyExpiresAtMs: 1 } }, path.join(home, '.cursor', 'sdk'));
  assert.equal(cursorKey({ HOME: home }), undefined);
});

// Real models, paid: PLUGSMITH_IT_MODELS=1. One case, one run per arm. The plugin's skill gives a
// codename no model guesses, so every client should score WITH 1, W/OUT 0 — and Claude's own
// `claude plugin eval` is the reference. Set PLUGSMITH_IT_PI_MODEL to choose Pi's model.
const paid = process.env.PLUGSMITH_IT_MODELS === '1';
test('same suite, same scores: claude plugin eval and plugsmith eval in Pi and Codex', { skip: !paid, timeout: 1_800_000 }, async () => {
  const root = tmp();
  fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'codename'), root, { recursive: true });
  const args = ['eval', '--runs', '1', '--trust-plugin', '--no-publish', '--claude-model', 'sonnet', '--pi-model', process.env.PLUGSMITH_IT_PI_MODEL ?? 'anthropic/claude-sonnet-5-5', '--json'];
  // claude prefers ANTHROPIC_API_KEY over its own login; run it on the login.
  const claudeEnv = { ...process.env, ANTHROPIC_API_KEY: undefined };
  const runs = [await main([...args, '--client', 'claude'], io(root, claudeEnv)), await main([...args, '--client', 'pi,codex'], io(root, process.env))];
  const results = fs.readdirSync(path.join(root, 'evals', 'results')).flatMap((d) => fs.readdirSync(path.join(root, 'evals', 'results', d)).filter((f) => /^(claude|pi|codex)\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(root, 'evals', 'results', d, f), 'utf8'))));
  const scores = results.map((r) => [r.client ?? 'claude', r.cases[0].aggregates.score, r.cases[0].aggregates.scoreWithout]).sort();
  assert.deepEqual(scores, [['claude', 1, 0], ['codex', 1, 0], ['pi', 1, 0]]);
  assert.deepEqual(runs, [0, 0]);
});
