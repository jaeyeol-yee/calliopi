import assert from 'node:assert/strict';
import test from 'node:test';
import { visibleWidth } from '@earendil-works/pi-tui';
import { readRequest } from '#lib/request.ts';
import { init, render, step, submitText, type Action, type State } from '#lib/screen.ts';

const DASH = '<row><col flex="1" title="Nav"><list><item>Home</item><item>Reports</item><item>Settings</item></list></col><col flex="3"><text style="title">Active users 1,284</text></col></row>';
const TABS = '<col><row><button>Home</button><button>Reports</button></row><placeholder>line chart</placeholder></col>';

const request = (extra: object[] = []) => readRequest({ questions: [
  { id: 'layout', title: 'Layout', prompt: '대시보드 레이아웃을 어떻게 할까요?', choice: 'one', options: [{ id: 'a', label: 'Sidebar', detail: '왼쪽 내비게이션', preview: DASH }, { id: 'b', label: 'Top tabs', preview: TABS }] },
  ...extra,
] }, 'xml').questions!;
const many = { id: 'data', title: 'Data', prompt: 'Which metrics?', choice: 'many', allowText: false, options: [{ id: 'u', label: 'Users' }, { id: 'r', label: 'Revenue' }, { id: 'o', label: 'Orders' }] };
const run = (s: State, ...as: Action[]) => as.reduce(step, s);

test('one question: Enter on an option answers at once', () => {
  const s = run(init(request()), 'down', 'enter');
  assert.deepEqual(s.done, { answers: { layout: { options: ['b'] } } });
  assert.equal(run(init(request()), 'escape').done, 'cancelled');
});

test('free text replaces the choice for a one-choice question', () => {
  let s = run(init(request()), 'down', 'down', 'enter');
  assert.equal(s.editing, 'answer');
  assert.equal(step(s, 'escape').editing, false);
  s = submitText(s, '  둘 다 아님  ');
  assert.deepEqual(s.done, { answers: { layout: { options: [], text: '둘 다 아님' } } });
  assert.equal(submitText(run(init(request()), 'down', 'down', 'enter'), '   ').editing, false);
});

test('several questions: tabs, multi-select, review, submit only when all are answered', () => {
  let s = init(request([many]));
  s = run(s, 'enter');                               // layout → a, moves to Data
  assert.equal(s.tab, 1);
  s = run(s, 'space', 'down', 'space', 'down');      // users, revenue
  s = run(s, 'enter');                               // Enter with picks: next tab (Submit)
  assert.equal(s.tab, 2);
  s = step(s, 'enter');
  assert.deepEqual(s.done, { answers: { layout: { options: ['a'] }, data: { options: ['u', 'r'] } } });
  // Submit refuses while a question has no answer.
  const blank = run(init(request([many])), 'tab', 'tab', 'enter');
  assert.equal(blank.done, undefined);
  assert.match(render(blank, 60).join('\n'), /Answer every question first/);
});

test('ctrl+o shows the focused preview alone and scrolls; options without a preview ignore it', () => {
  const s = run(init(request()), 'expand');
  assert.equal(s.expanded, true);
  assert.match(render(s, 80).join('\n'), /Sidebar[\s\S]*┌ Nav/);
  assert.equal(run(s, 'down', 'down', 'up').scroll, 1);
  assert.equal(step(s, 'escape').expanded, false);
  assert.equal(run(init(request([many])), 'tab', 'expand').expanded, false);
});

test('wide screens put the preview beside the options, narrow ones below; every line fits', () => {
  const s = init(request([many]));
  const wide = render(s, 110);
  const row = wide.find((l) => l.includes('1. Sidebar'))!;
  assert.match(row, /1\. Sidebar\s+┌ Sidebar/);
  const narrow = render(s, 60);
  const at = (re: RegExp) => narrow.findIndex((l) => re.test(l));
  assert.ok(at(/┌ Sidebar/) > at(/Type an answer/));
  for (const w of [20, 37, 60, 99, 100, 140]) for (const l of render(s, w)) assert.equal(visibleWidth(l), Math.max(20, w), `${w}: ${l}`);
  // The preview area keeps one height across options, so moving does not shift the screen.
  assert.equal(render(step(s, 'down'), 110).length, wide.length);
  assert.equal(render(step(s, 'down'), 60).length, narrow.length);
});

test('comments stay with the choice; empty clears; they show on the screen and in the review', () => {
  let s = step(init(request([many])), 'comment');
  assert.equal(s.editing, 'comment');
  s = submitText(s, '  차트는 막대그래프로 ');
  assert.equal(s.editing, false);
  assert.equal(s.tab, 0);                                  // a comment does not move on
  assert.match(render(s, 70).join('\n'), /💬 차트는 막대그래프로/);
  s = run(s, 'down', 'enter', 'space', 'enter');           // Top tabs, Users
  assert.match(render(s, 70).join('\n'), /Layout: Top tabs[\s\S]*💬 차트는 막대그래프로/);
  s = step(s, 'enter');
  assert.deepEqual(s.done, { answers: { layout: { options: ['b'], comment: '차트는 막대그래프로' }, data: { options: ['u'] } } });
  const cleared = submitText(step(submitText(step(init(request()), 'comment'), 'x'), 'comment'), '');
  assert.equal(cleared.comment[0], '');
  // A typed answer and a comment can go together.
  const both = submitText(run(submitText(step(init(request()), 'comment'), 'note'), 'down', 'down', 'enter'), 'neither');
  assert.deepEqual(both.done, { answers: { layout: { options: [], text: 'neither', comment: 'note' } } });
});
