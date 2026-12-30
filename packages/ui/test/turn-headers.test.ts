import test from 'node:test';
import assert from 'node:assert/strict';
import { Markdown, visibleWidth } from '@earendil-works/pi-tui';
import { DEFAULT_CONFIG, LiveTurns, clockText, durationText, firstText, headerLines, headerMarkdown, persistedHeaders, stampForms, stampedRule, withHeader } from '#lib/turn-headers.ts';

const id = (s: string) => s;
const theme = { heading: id, link: id, linkUrl: id, code: id, codeBlock: id, codeBlockBorder: id, quote: id, quoteBorder: id, hr: id, listBullet: id, bold: id, italic: id, strikethrough: id, underline: id } as never;
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');
/** Render like Pi: padding 1 on each side, so the transformer's availableWidth is width - 2. */
const render = (md: string, width: number) => new Markdown(md, 1, 0, theme).render(width).map((l) => strip(l).trimEnd());

test('icons are not emoji (terminals must not swap in colour emoji)', () => {
  for (const icon of [DEFAULT_CONFIG.userIcon, DEFAULT_CONFIG.assistantIcon]) assert.equal(/\p{Emoji}/u.test(icon), false, icon);
});

test('full style: rules span the whole content width above and below the header line', () => {
  const width = 50;
  const lines = render(withHeader(headerMarkdown('◉', '사용자', width - 2, 'full'), 'PR 머지하고 archive 처리하죠'), width);
  assert.deepEqual(lines.slice(0, 5), [` ${'─'.repeat(48)}`, ' ◉ 사용자', ` ${'─'.repeat(48)}`, '', ' PR 머지하고 archive 처리하죠']);
});

test('compact style: one line, exactly the content width, including wide (Korean) labels', () => {
  for (const width of [30, 80, 133]) {
    const [first] = render(headerMarkdown('◉', '사용자', width - 2, 'compact'), width);
    assert.match(first, /^ ── ◉ 사용자 ─+$/);
    assert.equal(visibleWidth(first), width - 1); // left pad + content
  }
});

test('labels cannot inject Markdown structure', () => {
  const md = headerMarkdown('*', '# **x** [y](z)', 40, 'full');
  const lines = render(md, 42);
  // no heading, no bold, no link: the label stays literal text on the header line
  assert.match(lines[1], /^ \* # \*\*x\*\* \[?y\]?\(z\)$/);
  assert.equal(lines.length, 3);
});

test('persisted, first mode: only the first non-empty assistant text after each user message', () => {
  const user = (id: string) => ({ id, type: 'message', message: { role: 'user', content: 'q' } });
  const asst = (id: string, ...blocks: object[]) => ({ id, type: 'message', message: { role: 'assistant', content: blocks } });
  const map = persistedHeaders([
    user('u1'),
    asst('a1', { type: 'toolCall' }), // tool call first: no text yet
    { id: 't1', type: 'message', message: { role: 'toolResult', content: [] } },
    asst('a2', { type: 'thinking', thinking: 'hm' }, { type: 'text', text: '  answer one ' }),
    asst('a3', { type: 'text', text: 'more narration' }),
    { id: 'c1', type: 'custom', customType: 'x' },
    user('u2'),
    asst('a4', { type: 'text', text: 'answer two' }),
  ], 'first');
  assert.deepEqual([...map], [['a2', 'answer one'], ['a4', 'answer two']]);
  assert.equal(firstText({ content: [{ type: 'text', text: '   ' }, { type: 'text', text: 'x' }] }), 'x');
});

test('live, first mode: header follows the streaming first text, not later messages of the same turn', () => {
  const live = new LiveTurns('first');
  const msg = (text?: string) => ({ role: 'assistant', content: text ? [{ type: 'text', text }] : [{ type: 'toolCall' }] });
  live.user();
  live.assistantStart(msg()); // turn opens with a tool call
  live.assistantEnd(msg());
  live.assistantStart(msg('Let me'));
  assert.equal(live.matches('Let me'), true);
  assert.equal(live.matches('Let me check the'), true, 'render one update ahead of the event');
  live.assistant(msg('Let me check the file.'));
  assert.equal(live.matches('Let me check'), true, 'render one update behind');
  live.assistantEnd(msg('Let me check the file.'));
  live.assistantStart(msg('Done.'));
  live.assistantEnd(msg('Done.'));
  assert.equal(live.matches('Done.'), false, 'second message of the same turn');
  assert.equal(live.matches('Let me check the file.'), true, 'earlier header still matches on re-render (resize)');
  live.user();
  live.assistantStart(msg('Second answer'));
  live.assistantEnd(msg('Second answer'));
  assert.equal(live.matches('Second answer'), true);
  assert.equal(live.matches(''), false);
});

test('every mode (default): each assistant message (model turn) with text gets one header', () => {
  const user = (id: string) => ({ id, type: 'message', message: { role: 'user', content: 'q' } });
  const asst = (id: string, ...blocks: object[]) => ({ id, type: 'message', message: { role: 'assistant', content: blocks } });
  const map = persistedHeaders([
    user('u1'),
    asst('a1', { type: 'toolCall' }),                                     // tool only: nothing to put a header on
    asst('a2', { type: 'text', text: 'first' }, { type: 'text', text: 'same message, second block' }),
    asst('a3', { type: 'text', text: 'narration between tools' }),
    asst('a4', { type: 'thinking', thinking: '…' }, { type: 'toolCall' }),
  ]);
  assert.deepEqual([...map], [['a2', 'first'], ['a3', 'narration between tools']]);
  assert.equal(DEFAULT_CONFIG.assistantHeaders, 'every');

  const live = new LiveTurns();
  const msg = (...texts: string[]) => ({ role: 'assistant', content: texts.length ? texts.map((text) => ({ type: 'text', text })) : [{ type: 'toolCall' }] });
  live.user();
  live.assistantStart(msg()); live.assistantEnd(msg());
  live.assistantStart(msg('one')); live.assistantEnd(msg('one', 'one-b'));
  live.assistantStart(msg('two')); live.assistantEnd(msg('two'));
  assert.equal(live.matches('one'), true);
  assert.equal(live.matches('one-b'), false, 'only the first text block of a message');
  assert.equal(live.matches('two'), true, 'next model turn gets its own header');
});

test('header time: local clock, the date only when not today, Korean durations', () => {
  const now = new Date(2026, 11, 2, 18, 0, 0).getTime();
  assert.equal(clockText(new Date(2026, 11, 2, 9, 5, 7).getTime(), now), '09:05:07');
  assert.equal(clockText(new Date(2026, 11, 1, 23, 59, 59).getTime(), now), '12/01 23:59:59');
  assert.equal(clockText(new Date(2025, 11, 2, 9, 0, 0).getTime(), now), '12/02 09:00:00', 'same day, another year');
  for (const [ms, text] of [[0, '0.0초'], [849, '0.8초'], [9999, '9.9초'], [12_400, '12초'], [65_000, '1분 05초'], [3_720_000, '1시간 02분']] as const) {
    assert.equal(durationText(ms), text, String(ms));
  }
  assert.deepEqual(stampForms(new Date(2026, 11, 2, 17, 42, 15).getTime(), 12_000, now), ['17:42:15 · 12초', '17:42:15']);
  assert.deepEqual(stampForms(new Date(2026, 11, 2, 17, 42, 15).getTime(), undefined, now), ['17:42:15']);
  assert.deepEqual(stampForms(undefined), []);
  assert.deepEqual(stampForms(Number.NaN), []);
});

test('header time sits inside the rule at its right end; narrower rules drop the duration, then the time', () => {
  const forms = ['17:42:15 · 12초', '17:42:15'];
  assert.equal(stampedRule(30, forms), `${'─'.repeat(30 - 18)} 17:42:15 · 12초 ─`);
  for (const n of [40, 30, 21, 20, 14, 13, 5, 0]) assert.equal(visibleWidth(stampedRule(n, forms)), n, `width ${n}`);
  assert.match(stampedRule(20, forms), /^─+ 17:42:15 ─$/, 'no room for the duration');
  assert.equal(stampedRule(13, forms), '─'.repeat(13), 'no room for the time');
  assert.doesNotMatch(stampedRule(30, forms), / {2}/, 'copying the rule never yields a run of spaces');
});

test('headerLines with a time: full puts it on the top rule, compact at the end of its line, widths unchanged', () => {
  const W = 50, forms = ['17:42:15 · 12초', '17:42:15'];
  const full = headerLines('⛭', 'Pi', W, 'full', 1, undefined, forms);
  assert.equal(full.length, 3);
  assert.equal(full[0], ` ${'─'.repeat(48 - 18)} 17:42:15 · 12초 ─`);
  assert.deepEqual(full.slice(1), [' ⛭ Pi', ` ${'─'.repeat(48)}`]);
  const compact = headerLines('◉', '사용자', W, 'compact', 1, undefined, forms);
  assert.equal(compact.length, 1);
  assert.match(compact[0]!, /^ ── ◉ 사용자 ─+ 17:42:15 · 12초 ─$/);
  for (const l of [full[0]!, full[2]!, compact[0]!]) assert.equal(visibleWidth(l), W - 1, l); // rules: left pad + content width, as before
  assert.deepEqual(headerLines('⛭', 'Pi', W, 'full'), [` ${'─'.repeat(48)}`, ' ⛭ Pi', ` ${'─'.repeat(48)}`], 'no time: as before');
});
