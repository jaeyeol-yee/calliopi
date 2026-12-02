import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleWidth } from '@earendil-works/pi-tui';
import type { CliStatus } from '@calliopi/core/usage';
import { authCell, panelLines, parseArgs, renderStatus, tabTitle } from '#lib/usage-panel.ts';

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
