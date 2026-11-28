import assert from 'node:assert/strict';
import test from 'node:test';
import { fromXml, parseXml } from '#lib/layout/xml.ts';
import { fromNodes } from '#lib/layout/nodes.ts';
import { asContainer, check, clean, normalize, skeleton, texts } from '#lib/layout/tree.ts';
import { readRequest } from '#lib/request.ts';

const DASH_XML = `<row>
  <col flex="1" title="Nav"><list><item>Home</item><item>Reports</item><item>Settings</item></list></col>
  <col flex='3'>
    <text style="title">Active users  1,284</text>
    <row>
      <col title="Signups"><text>312</text></col>
      <col title="Churn"><text>2.1%</text></col>
    </row>
  </col>
</row>`;

const DASH_NODES = { nodes: [
  { id: 'root', parent: null, type: 'row' },
  { id: 'nav', parent: 'root', type: 'col', flex: 1, title: 'Nav' },
  { id: 'nav-l', parent: 'nav', type: 'list', items: ['Home', 'Reports', 'Settings'] },
  { id: 'main', parent: 'root', type: 'col', flex: 3 },
  { id: 'kpi', parent: 'main', type: 'text', text: 'Active users  1,284', style: 'title' },
  { id: 'cards', parent: 'main', type: 'row' },
  { id: 'c1', parent: 'cards', type: 'col', title: 'Signups' },
  { id: 'c1v', parent: 'c1', type: 'text', text: '312' },
  { id: 'c2', parent: 'cards', type: 'col', title: 'Churn' },
  { id: 'c2v', parent: 'c2', type: 'text', text: '2.1%' },
] };

const EXPECTED = 'row(col["nav"](list#3),col[f3](text,row(col["signups"](text),col["churn"](text))))';

test('XML and flat nodes build the same tree', () => {
  const x = fromXml(DASH_XML);
  const j = fromNodes(DASH_NODES);
  assert.deepEqual(x.problems, []);
  assert.deepEqual(j.problems, []);
  assert.equal(skeleton(normalize(x.tree!)), EXPECTED);
  assert.equal(skeleton(normalize(j.tree!)), EXPECTED);
  assert.deepEqual(check(x.tree!), []);
  assert.ok(texts(x.tree!).includes('2.1%'));
});

test('XML errors carry line:column', () => {
  assert.deepEqual(fromXml('<row>\n  <col><text>a</text>\n</row>').problems, [{ at: 'line 3:1', message: '</row> closes <col> (opened at line 2:3)' }]);
  assert.match(fromXml('<row><box/></row>').problems[0]!.message, /unknown element <box>/);
  assert.match(fromXml('<row><text size="2">a</text></row>').problems[0]!.message, /no attribute size/);
  assert.match(fromXml('<row flex="5"><text>a</text></row>').problems[0]!.message, /flex must be one of 1, 2, 3/);
  assert.match(fromXml('<!DOCTYPE x><row/>').problems[0]!.message, /not allowed/);
  assert.match(fromXml('<row><text>a & b</text></row>').problems[0]!.message, /&amp;/);
  assert.match(fromXml('<text>a</text><text>b</text>').problems[0]!.message, /one outermost/);
  assert.equal(fromXml('<row><text>a &amp; b &lt;c&gt;</text></row>').tree!.children![0]!.text, 'a & b <c>');
  assert.throws(() => parseXml('<row'), /not closed/);
});

test('flat nodes: missing parent, leaf parent, two roots, cycle, unknown field', () => {
  const bad = (nodes: object[]) => fromNodes({ nodes }).problems.map((p) => p.message).join(' | ');
  assert.match(bad([{ id: 'r', parent: null, type: 'row' }, { id: 't', parent: 'x', type: 'text', text: 'a' }]), /parent "x" is not a node id/);
  assert.match(bad([{ id: 'r', parent: null, type: 'row' }, { id: 't', parent: 'r', type: 'text', text: 'a' }, { id: 'u', parent: 't', type: 'text', text: 'b' }]), /only row and col nodes have children/);
  assert.match(bad([{ id: 'a', type: 'row' }, { id: 'b', type: 'col' }]), /2 nodes have no parent/);
  assert.match(bad([{ id: 'r', parent: null, type: 'row' }, { id: 'a', parent: 'b', type: 'col' }, { id: 'b', parent: 'a', type: 'col' }]), /not reachable/);
  assert.match(bad([{ id: 'r', parent: null, type: 'row', items: ['x'] }]), /a row node has no items/);
  assert.deepEqual(fromNodes({ nodes: [{ id: 'r', parent: null, type: 'row', title: null, items: null }, { id: 't', parent: 'r', type: 'text', text: 'a' }] }).problems, []);
});

test('check: limits and required content', () => {
  const t = fromXml('<row><list></list><table><tr><td>a</td></tr><tr><td>b</td><td>c</td></tr></table></row>').tree!;
  const m = check(t).map((p) => p.message);
  assert.ok(m.some((x) => /needs at least one <item>/.test(x)));
  assert.ok(m.some((x) => /every table row needs 1 cells/.test(x)));
  assert.deepEqual(check(asContainer(fromXml('<table><tr><th>a</th></tr></table>').tree!)), []);
  assert.deepEqual(fromXml('<row><placeholder align="center">x</placeholder></row>').problems, []);
  const deep = '<row>'.repeat(7) + '<text>a</text>' + '</row>'.repeat(7);
  assert.ok(check(fromXml(deep).tree!).some((p) => /nested 7 deep/.test(p.message)));
});

test('clean removes escapes and control characters', () => {
  assert.equal(clean('a\x1b[31mred\x1b[0m\tb\x07\u202e'), 'ared  b');
  assert.equal(clean('\x1b]8;;http://x\x07link\x1b]8;;\x07'), 'link');
});

test('normalize collapses untitled single-child wrappers', () => {
  assert.equal(skeleton(normalize(fromXml('<col><row><col flex="2"><text>a</text></col><text>b</text></row></col>').tree!)), 'row(text[f2],text)');
});

test('readRequest: paths for every problem, previews in either format', () => {
  const q = (preview: unknown) => ({ questions: [{ id: 'layout', title: 'Layout', prompt: 'Which?', choice: 'one', options: [{ id: 'a', label: 'A', preview }, { id: 'b', label: 'B' }] }] });
  assert.deepEqual(readRequest(q(DASH_XML), 'xml').problems, []);
  assert.deepEqual(readRequest(q(DASH_NODES), 'json').problems, []);
  assert.equal(skeleton(readRequest(q(DASH_XML), 'xml').questions![0]!.options[0]!.preview!), EXPECTED);
  const bad = readRequest(q('<row><box/></row>'), 'xml').problems;
  assert.equal(bad[0]!.at, 'questions[0].options[0].preview line 1:6');
  const many = readRequest({ questions: [{ id: 'x', title: 'A very long title', prompt: '', choice: 'some', options: [{ id: 'a', label: 'A' }] }] }, 'xml').problems.map((p) => p.at);
  assert.deepEqual(many, ['questions[0].title', 'questions[0].prompt', 'questions[0].choice', 'questions[0].options']);
});
