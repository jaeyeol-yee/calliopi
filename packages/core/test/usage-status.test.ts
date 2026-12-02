import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Capture } from '#lib/capture.ts';
import { agy, mapAgyUsage } from '#lib/usage/agy.ts';
import { defaultEnv, type UsageEnv } from '#lib/usage/index.ts';
import { agyLogin, checkCli, checkClis, claudeLogin, codexLogin, cursorLogin, firstLine, versionOf } from '#lib/usage/status.ts';
import { onPath } from '#lib/usage/which.ts';

const NOW = Date.UTC(2026, 11, 2);

// Recorded answers of logged-in CLIs on a real machine (personal fields dropped).
const AGY_USAGE = JSON.stringify({
  conversation_id: '', status: 'SUCCESS', response: 'Gemini Models\tWeekly Limit Remaining\t100%\t2026-12-09T10:01:56Z\n',
  command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.625, reset_time: '2026-12-09T10:01:56Z' }] }] } },
});
const CLAUDE_STATUS = JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'max' });
const CLAUDE_API_KEY = JSON.stringify({ loggedIn: true, authMethod: 'api_key', apiKeySource: 'ANTHROPIC_API_KEY' });
const CURSOR_STATUS = JSON.stringify({ status: 'authenticated', isAuthenticated: true, hasAccessToken: true, userInfo: { email: 'me@example.com' } });

/** A fake machine: commands on PATH (/bin), and their answers by command line. */
function machine(answers: Record<string, { code?: number; stdout?: string; stderr?: string }>, installed: string[]): UsageEnv {
  const run: Capture = async (command, args) => {
    const answer = answers[[command, ...args].join(' ')];
    return answer ? { code: answer.code ?? 0, stdout: answer.stdout ?? '', stderr: answer.stderr ?? '' } : { code: 1, stdout: '', stderr: 'unknown command' };
  };
  return defaultEnv({ run, home: '/h', env: { PATH: '/usr/bin:/bin' }, now: () => NOW, exists: (p) => installed.some((c) => p === `/bin/${c}`), readFile: () => undefined });
}

test('onPath looks through each PATH directory', () => {
  const env = { env: { PATH: '/a::/b' }, exists: (p: string) => p === '/b/agy' };
  assert.equal(onPath(env, 'agy'), '/b/agy');
  assert.equal(onPath(env, 'codex'), undefined);
  assert.equal(onPath({ env: {}, exists: () => true }, 'agy'), undefined, 'no PATH: nothing is found');
});

test('Antigravity usage: remaining fraction to used percent, weekly window; group names only when several', async () => {
  assert.deepEqual(mapAgyUsage(JSON.parse(AGY_USAGE) as Record<string, unknown>), [
    { label: '주간', used: 37.5, limit: 100, unit: 'percent', resetsAt: Date.parse('2026-12-09T10:01:56Z'), periodMs: 7 * 86_400_000 },
  ]);
  const two = { command: { data: { groups: [
    { name: 'Gemini', buckets: [{ window: 'weekly', remaining_fraction: 1 }] },
    { name: 'Claude', buckets: [{ window: 'odd', name: 'Limit', remaining_fraction: 0 }, { window: 'weekly' }] },
  ] } } };
  assert.deepEqual(mapAgyUsage(two).map((m) => [m.label, m.used]), [['Gemini 주간', 0], ['Claude Limit', 100]]);

  const ok = await agy.fetch(machine({ 'agy usage --json': { stdout: AGY_USAGE } }, ['agy']));
  assert.equal(ok.error, undefined);
  assert.equal(ok.metrics.length, 1);
  const missing = await agy.fetch(machine({}, []));
  assert.equal(missing.missing, true);
  const loggedOut = await agy.fetch(machine({ 'agy usage --json': { code: 1, stdout: '', stderr: 'authentication required' } }, ['agy']));
  assert.match(loggedOut.error!, /로그인을 확인하지 못했습니다/);
  assert.equal(loggedOut.missing, undefined);
});

test('login answers: only the logged-in form counts, with how it is logged in', () => {
  assert.deepEqual(claudeLogin(CLAUDE_STATUS), { detail: 'claude.ai Max' });
  assert.deepEqual(claudeLogin(CLAUDE_API_KEY), { detail: 'API 키 (ANTHROPIC_API_KEY)' });
  assert.equal(claudeLogin(JSON.stringify({ loggedIn: false })), undefined);
  assert.equal(claudeLogin('Not logged in'), undefined);
  assert.deepEqual(codexLogin('Logged in using ChatGPT\n'), { detail: 'ChatGPT' });
  assert.deepEqual(codexLogin('Logged in using an API key - sk-proj-***abcd'), { detail: 'API 키' }, 'never part of the key');
  assert.equal(codexLogin('Not logged in'), undefined);
  assert.deepEqual(cursorLogin(CURSOR_STATUS), { detail: 'Cursor 계정' });
  assert.equal(cursorLogin(JSON.stringify({ isAuthenticated: false })), undefined);
  assert.deepEqual(agyLogin(AGY_USAGE), { detail: 'Google 계정' });
  assert.equal(agyLogin('{"status":"ERROR"}'), undefined);
});

test('checkCli: logged in, not confirmed (with the masked first line), not installed, timed out', async () => {
  const env = machine({
    'claude --version': { stdout: '2.1.334 (Claude Code)\n' }, 'claude auth status': { stdout: CLAUDE_STATUS },
    'codex --version': { stdout: 'codex-cli 0.172.0\n' }, 'codex login status': { code: 1, stderr: '\nNot logged in as me@example.com\n' },
    'agy --version': { stdout: '1.5.22\n' }, 'agy usage --json': { code: -1 },
  }, ['claude', 'codex', 'agy']);
  const [claude, codex, cursor, agyStatus] = await checkClis(['claude', 'codex', 'cursor', 'agy'], env);
  assert.deepEqual({ auth: claude!.auth, version: claude!.version, detail: claude!.detail }, { auth: 'ok', version: '2.1.334', detail: 'claude.ai Max' });
  assert.deepEqual({ auth: codex!.auth, version: codex!.version, output: codex!.output }, { auth: 'unconfirmed', version: '0.172.0', output: 'Not logged in as <email>' });
  assert.equal(codex!.login, 'codex login');
  assert.equal(cursor!.auth, 'missing');
  assert.equal(cursor!.command, 'cursor-agent');
  assert.equal(agyStatus!.auth, 'timeout');
  // A zero exit with an answer in another shape is not a login either.
  const reworded = await checkCli('claude', machine({ 'claude auth status': { stdout: 'Logged in (new format)' } }, ['claude']));
  assert.equal(reworded.auth, 'unconfirmed');
  assert.equal(reworded.version, undefined, 'no --version answer: no version');
  // codex answers on stderr.
  const stderr = await checkCli('codex', machine({ 'codex login status': { stderr: 'Logged in using ChatGPT\n' } }, ['codex']));
  assert.deepEqual([stderr.auth, stderr.detail], ['ok', 'ChatGPT']);
});

test('firstLine and versionOf', () => {
  assert.equal(firstLine('\n  token eyJhbGciOiJIUzI1NiJ9.x.y here\n'), 'token <token> here');
  assert.equal(firstLine('x'.repeat(100))!.length, 80);
  assert.equal(firstLine(' \n '), undefined);
  assert.equal(versionOf('2026.11.22-e9042b2\n'), '2026.11.22-e9042b2');
  assert.equal(versionOf('nightly\n'), 'nightly');
});
