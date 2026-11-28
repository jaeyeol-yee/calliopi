import assert from 'node:assert/strict';
import test from 'node:test';
import { grade, summarize } from '#bench/run.ts';
import { TASKS, prompt } from '#bench/tasks.ts';
import { fromXml } from '#lib/layout/xml.ts';
import { normalize, skeleton } from '#lib/layout/tree.ts';

test('every task describes options whose expected skeleton is reachable', () => {
  // Hand-written XML for each expectation must parse to exactly that skeleton.
  const xml: Record<string, string> = {
    'login/a': '<col title="Sign in"><input>Email</input><input>Password</input><button>Sign in</button></col>',
    'members/a': '<col><table><tr><th>Name</th></tr></table></col>',
    'search/a': '<col><row><input flex="3">Search</input><button>Go</button></row><list><item>Alpha</item><item>Beta</item><item>Gamma</item></list></col>',
  };
  for (const [k, src] of Object.entries(xml)) {
    const [t, o] = k.split('/');
    const want = TASKS.find((x) => x.id === t)!.options.find((x) => x.id === o)!.skeleton;
    assert.equal(skeleton(normalize(fromXml(src).tree!)), want, k);
  }
  assert.equal(new Set(TASKS.map((t) => t.id)).size, TASKS.length);
  assert.match(prompt(TASKS[0]!), /Option id "a", label "Sidebar"/);
});

test('grade: first invalid, then valid; structure and words per option', () => {
  const t = TASKS.find((x) => x.id === 'login')!;
  const req = (a: string) => ({ questions: [{ id: 'layout', title: 'Layout', prompt: 'Which?', choice: 'one', options: [{ id: 'a', label: 'Single', preview: a }, { id: 'b', label: 'Split', preview: '<row><placeholder flex="2">illustration</placeholder><col flex="3" title="Sign in"><input>Email</input><input>Password</input><button>Sign in</button></col></row>' }] }] });
  const events = [
    { type: 'tool_execution_start', toolName: 'ask_user', args: req('<col><oops/></col>') },
    { type: 'tool_execution_end', toolName: 'ask_user', result: { content: [{ text: '{"status":"invalid"}' }] } },
    { type: 'tool_execution_start', toolName: 'ask_user', args: req('<col title="Sign in"><input>Email</input><button>Sign in</button></col>') },
    { type: 'turn_end' },
    { type: 'message_end', message: { role: 'assistant', usage: { cost: { total: 0.01 } } } },
  ];
  const g = grade(t, 'xml', events);
  assert.deepEqual([g.firstValid, g.valid, g.structure, g.words, g.turns, g.cost], [false, true, false, false, 1, 0.01]);
  assert.deepEqual(g.perOption.map((o) => [o.id, o.structure, o.missing]), [['a', false, ['Password']], ['b', true, []]]);
  const s = summarize([{ model: 'm', format: 'xml', task: 'login', rep: 0, ms: 1000, exit: 0, timedOut: false, ...g }]);
  assert.match(s, /\| m \| xml \| 1 \| 100% \| 0% \| 100% \| 0% \| 0% \|/);
  assert.match(s, /xml login\/a: 1/);
});
