// Login status of each provider's CLI, from the CLI's own status command. Nothing is read or
// refreshed here: each CLI answers for its own login.
//
// Only the logged-in answer is recognized (a JSON field, or a line of text). Anything else is
// "not confirmed", with the first line of the output: from outside, a logged-out answer and one a
// newer CLI words differently look the same, so the panel never claims "logged out".
//
//   claude  claude auth status                  JSON, loggedIn: true (authMethod, subscriptionType)
//   codex   codex login status                  text on stderr, "Logged in using …" (`codex doctor --json` takes ~10 s)
//   cursor  cursor-agent status --format json   JSON, isAuthenticated: true
//   agy     agy usage --json                    JSON, status: "SUCCESS" (agy has no status command)
import { isRecord } from '#lib/usage/shared.ts';
import { onPath } from '#lib/usage/which.ts';
import type { ProviderId, UsageEnv } from '#lib/usage/types.ts';

export type AuthState = 'ok' | 'unconfirmed' | 'missing' | 'timeout';

export interface CliStatus {
  id: ProviderId;
  label: string;
  /** The CLI's command name, e.g. "cursor-agent". */
  command: string;
  version?: string;
  auth: AuthState;
  /** ok: how it is logged in, e.g. "claude.ai Max", "ChatGPT". */
  detail?: string;
  /** unconfirmed: the first line the CLI printed, with emails and tokens masked. */
  output?: string;
  /** How to log in, shown when not confirmed. */
  login: string;
  checkedAt: number;
}

interface CliCheck {
  id: ProviderId;
  label: string;
  command: string;
  args: string[];
  login: string;
  /** The logged-in answer → its detail; undefined when the output is not that answer. */
  loggedIn(stdout: string): { detail?: string } | undefined;
}

const json = (text: string): Record<string, unknown> | undefined => {
  try { const value: unknown = JSON.parse(text); return isRecord(value) ? value : undefined; } catch { return undefined; }
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function claudeLogin(stdout: string): { detail?: string } | undefined {
  const body = json(stdout);
  if (body?.loggedIn !== true) return undefined;
  if (body.authMethod === 'claude.ai') return { detail: `claude.ai${typeof body.subscriptionType === 'string' ? ` ${capital(body.subscriptionType)}` : ''}` };
  if (body.authMethod === 'api_key') return { detail: `API 키${typeof body.apiKeySource === 'string' ? ` (${body.apiKeySource})` : ''}` };
  return { detail: typeof body.authMethod === 'string' ? body.authMethod : undefined };
}

export function codexLogin(stdout: string): { detail?: string } | undefined {
  const line = /^Logged in using (.+)$/m.exec(stdout)?.[1]?.trim();
  if (!line) return undefined;
  // "an API key - sk-…" would print part of the key: name the kind only.
  return { detail: /api key/i.test(line) ? 'API 키' : line.split(' - ')[0] };
}

export function cursorLogin(stdout: string): { detail?: string } | undefined {
  return json(stdout)?.isAuthenticated === true ? { detail: 'Cursor 계정' } : undefined;
}

export function agyLogin(stdout: string): { detail?: string } | undefined {
  return json(stdout)?.status === 'SUCCESS' ? { detail: 'Google 계정' } : undefined;
}

export const CLI_CHECKS: Readonly<Record<ProviderId, CliCheck>> = {
  claude: { id: 'claude', label: 'Claude Code', command: 'claude', args: ['auth', 'status'], login: 'claude auth login', loggedIn: claudeLogin },
  codex: { id: 'codex', label: 'Codex', command: 'codex', args: ['login', 'status'], login: 'codex login', loggedIn: codexLogin },
  cursor: { id: 'cursor', label: 'Cursor Agent', command: 'cursor-agent', args: ['status', '--format', 'json'], login: 'cursor-agent login', loggedIn: cursorLogin },
  agy: { id: 'agy', label: 'Antigravity', command: 'agy', args: ['usage', '--json'], login: 'agy (처음 실행할 때 로그인)', loggedIn: agyLogin },
};

/** First non-empty line, emails and long tokens masked, at most 80 characters. */
export function firstLine(text: string): string | undefined {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean);
  if (!line) return undefined;
  const masked = line.replace(/[\w.%+-]+@[\w.-]+\.\w+/g, '<email>').replace(/\b(sk-|eyJ)[\w.-]{8,}/g, '<token>');
  return masked.length > 80 ? `${masked.slice(0, 79)}…` : masked;
}

/** "2.1.334 (Claude Code)" → "2.1.334"; otherwise the first line. */
export const versionOf = (stdout: string) => /\d+(?:\.\d+)+(?:-[\w.]+)?/.exec(stdout)?.[0] ?? firstLine(stdout);

export async function checkCli(id: ProviderId, env: UsageEnv): Promise<CliStatus> {
  const check = CLI_CHECKS[id];
  const base = { id, label: check.label, command: check.command, login: check.login };
  if (!onPath(env, check.command)) return { ...base, auth: 'missing', checkedAt: env.now() };
  const [version, status] = await Promise.all([env.run(check.command, ['--version']), env.run(check.command, check.args)]);
  const common = { ...base, version: version.code === 0 ? versionOf(version.stdout) : undefined, checkedAt: env.now() };
  // Capture reports -1 when the program was killed: the command is on PATH, so it timed out.
  if (status.code === -1) return { ...common, auth: 'timeout' };
  // stdout first; some CLIs (codex) print their answer on stderr.
  const login = status.code === 0 ? check.loggedIn(status.stdout) ?? check.loggedIn(status.stderr) : undefined;
  if (login) return { ...common, auth: 'ok', detail: login.detail };
  return { ...common, auth: 'unconfirmed', output: firstLine(status.stdout) ?? firstLine(status.stderr) };
}

/** Every requested CLI at once; one failing never hides the others. */
export function checkClis(ids: readonly ProviderId[], env: UsageEnv): Promise<CliStatus[]> {
  return Promise.all(ids.map((id) => checkCli(id, env)));
}
