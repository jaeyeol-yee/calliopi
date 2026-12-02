// Antigravity usage from the agy CLI's own quota report: `agy usage --json`. No credential is read
// here; agy uses its cached login. Its envelope (as of agy 1.5):
//   { status: "SUCCESS", command: { name: "usage", data: { groups: [{ name, buckets: [
//     { id, name, window: "weekly", remaining_fraction: 1, reset_time: "…Z" }] }] } } }
// Models in a group share a limit; the report gives what remains, so used = 1 − remaining.
import { DAY, isRecord, num, toEpochMs } from '#lib/usage/shared.ts';
import { onPath } from '#lib/usage/which.ts';
import { UsageError, type UsageEnv, type UsageMetric, type UsageSnapshot, type UsageStrategy } from '#lib/usage/types.ts';

const WINDOWS: Record<string, { label: string; ms: number }> = { weekly: { label: '주간', ms: 7 * DAY }, daily: { label: '일간', ms: DAY } };

export function mapAgyUsage(body: Record<string, unknown>): UsageMetric[] {
  const command = isRecord(body.command) ? body.command : undefined;
  const data = isRecord(command?.data) ? command.data : undefined;
  const groups = Array.isArray(data?.groups) ? data.groups.filter(isRecord) : [];
  return groups.flatMap((group) => (Array.isArray(group.buckets) ? group.buckets.filter(isRecord) : []).flatMap((bucket) => {
    const remaining = num(bucket.remaining_fraction);
    if (remaining === undefined) return [];
    const window = typeof bucket.window === 'string' ? WINDOWS[bucket.window] : undefined;
    const name = window?.label ?? (typeof bucket.name === 'string' ? bucket.name : '한도');
    const label = groups.length > 1 && typeof group.name === 'string' ? `${group.name} ${name}` : name;
    const used = Math.round(Math.min(1, Math.max(0, 1 - remaining)) * 1000) / 10;
    return [{ label, used, limit: 100, unit: 'percent' as const, resetsAt: toEpochMs(bucket.reset_time), periodMs: window?.ms }];
  }));
}

export const agy: UsageStrategy = {
  id: 'agy',
  label: 'Antigravity',
  async fetch(env: UsageEnv): Promise<UsageSnapshot> {
    const base = { id: 'agy' as const, label: 'Antigravity', metrics: [], fetchedAt: env.now() };
    if (!onPath(env, 'agy')) return { ...base, missing: true, error: 'Antigravity CLI(agy)가 설치되어 있지 않습니다.' };
    try {
      const result = await env.run('agy', ['usage', '--json']);
      if (result.code === -1) throw new UsageError('agy가 응답하지 않습니다.');
      let body: unknown;
      try { body = JSON.parse(result.stdout); } catch { /* not the JSON report */ }
      if (!isRecord(body) || body.status !== 'SUCCESS') throw new UsageError('agy 로그인을 확인하지 못했습니다. 터미널에서 agy를 한 번 실행해 로그인하세요.');
      return { ...base, metrics: mapAgyUsage(body), source: 'agy usage' };
    } catch (error) {
      return { ...base, error: error instanceof UsageError ? error.message : String(error) };
    }
  },
};
