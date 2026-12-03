import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleWidth } from '@earendil-works/pi-tui';
import type { CliStatus } from '@calliopi/core/usage';
import { EachLoad, authCell, panelLines, parseArgs, renderStatus, tabTitle } from '#lib/usage-panel.ts';

test('panel frame and /cl-usage arguments', () => {
  const panel = panelLines(['a', '한글'], 20, 'r 새로고침');
  assert.equal(panel.length, 4);
  for (const line of panel) assert.equal(visibleWidth(line), 20, line);
  assert.match(panel[0]!, /^╭─ 사용량 ─+╮$/);
  assert.deepEqual(parseArgs('cursor claude'), { ids: ['claude', 'cursor'], unknown: [], tab: 'usage' });
  assert.deepEqual(parseArgs('gemini'), { ids: [], unknown: ['gemini'], tab: 'usage' });
  assert.deepEqual(parseArgs('doctor agy'), { ids: ['agy'], unknown: [], tab: 'status' });
  assert.equal(parseArgs('status').tab, 'status');
});

test('tabs in the top edge: the active one marked', () => {
  const paint = { border: (s: string) => s, title: (s: string) => `[${s}]`, dim: (s: string) => s };
  assert.equal(tabTitle('usage', paint), '[사용량] │ 상태');
  assert.equal(tabTitle('status', paint), '사용량 │ [상태]');
  const panel = panelLines([], 30, '', paint, tabTitle('status', paint));
  assert.match(panel[0]!, /^╭─ 사용량 │ \[상태\] ─+╮$/);
  assert.equal(visibleWidth(panel[0]!), 30);
});

const status = (over: Partial<CliStatus>): CliStatus => ({ id: 'claude', label: 'Claude Code', command: 'claude', login: 'claude auth login', auth: 'ok', checkedAt: 0, ...over });

test('status tab: one row per CLI, columns lined up, every login state worded', () => {
  const rows = [
    status({ version: '2.1.334', detail: 'claude.ai Max' }),
    status({ id: 'codex', label: 'Codex', command: 'codex', login: 'codex login', auth: 'unconfirmed', version: '0.172.0', output: 'Not logged in' }),
    status({ id: 'cursor', label: 'Cursor Agent', command: 'cursor-agent', auth: 'missing' }),
    status({ id: 'agy', label: 'Antigravity', command: 'agy', auth: 'timeout', version: '1.5.22' }),
  ];
  const lines = renderStatus(rows, 120);
  assert.deepEqual(lines, [
    'CLI           버전     인증',
    'Claude Code   2.1.334  ✓ claude.ai Max',
    'Codex         0.172.0  ✗ 로그인 확인 안 됨 · codex login · "Not logged in"',
    'Cursor Agent  —        — 설치되어 있지 않음 (cursor-agent)',
    'Antigravity   1.5.22   ⚠ 응답 없음 · agy',
  ]);
  for (const line of renderStatus(rows, 30)) assert.ok(visibleWidth(line) <= 30, line);
  assert.equal(authCell(status({ detail: undefined })), '✓ 로그인됨');
});

test('status tab: a CLI still being checked says so instead of a login state', () => {
  const lines = renderStatus([status({ version: '2.1.334' }), status({ id: 'codex', label: 'Codex', auth: 'unconfirmed' })], 120, undefined, new Set(['codex']));
  assert.equal(lines[1], 'Claude Code  2.1.334  ✓ 로그인됨');
  assert.equal(lines[2], 'Codex        —        … 확인 중');
});

test('EachLoad: each provider is shown as it answers, in provider order, and a refresh keeps old values', async () => {
  const gates = new Map<string, (v: string) => void>();
  let renders = 0;
  let calls = 0;
  const load = new EachLoad<string>(['claude', 'codex'], (id) => { calls++; return new Promise((resolve) => gates.set(id, resolve)); }, () => renders++, () => 42);
  const rows = () => load.rows((id) => `…${id}`);
  load.start();
  assert.deepEqual(rows(), ['…claude', '…codex']);
  assert.deepEqual([...load.waiting()], ['claude', 'codex']);
  load.start(); // ignored while loading
  assert.equal(calls, 2);

  gates.get('codex')!('codex v1');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(rows(), ['…claude', 'codex v1'], 'the fast one shows without waiting for the slow one');
  assert.equal(load.done, 1);
  assert.equal(load.fetchedAt, 0);

  gates.get('claude')!('claude v1');
  await new Promise((r) => setImmediate(r));
  assert.equal(load.loading, false);
  assert.equal(load.fetchedAt, 42);

  load.start();
  assert.deepEqual([...load.waiting()], [], 'old values stay on screen while refreshing');
  assert.deepEqual(rows(), ['claude v1', 'codex v1']);
  assert.ok(renders >= 4);
});

test('EachLoad: a rejected provider stops loading without hiding the others', async () => {
  const load = new EachLoad<string>(['claude', 'codex'], async (id) => { if (id === 'codex') throw new Error('boom'); return id; }, () => {});
  load.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(load.loading, false);
  assert.deepEqual(load.rows(() => '-'), ['claude', '-']);
});
