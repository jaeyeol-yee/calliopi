// /cl-usage: an overlay panel with two tabs.
//   사용량  subscription usage of Claude, Codex, Cursor and Antigravity as gauges. Each provider is a
//          strategy in @calliopi/core/usage; credentials come from logins already on this machine
//          (Pi's own first), read only.
//   상태    each provider CLI: installed, version, logged in (its own status command; see core/usage/status).
// `/cl-usage doctor` opens the status tab. Tab, ←/→ or 1/2 switch tabs; `r` refreshes the tab; Esc or q closes.
import fs from 'node:fs';
import path from 'node:path';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { matchesKey } from '@earendil-works/pi-tui';
import { PROVIDER_IDS, checkClis, defaultEnv, fetchUsage, type CliStatus, type ProviderId, type UsageSnapshot } from '@calliopi/core/usage';
import { renderGauges, type GaugePaint } from '#lib/gauge.ts';
import { STATUS_WORDS, TABS, panelLines, parseArgs, renderStatus, tabTitle, type StatusPaint, type UsageTab } from '#lib/usage-panel.ts';

// Global preference: <agentDir>/calliopi-ui.json → { "usage": { "providers": ["claude", "codex", "cursor", "agy"] } }
const configFile = () => path.join(getAgentDir(), 'calliopi-ui.json');

export function loadProviders(): ProviderId[] {
  try {
    const raw = (JSON.parse(fs.readFileSync(configFile(), 'utf8')) as { usage?: { providers?: unknown } }).usage?.providers;
    const picked = Array.isArray(raw) ? PROVIDER_IDS.filter((id) => raw.includes(id)) : [];
    return picked.length ? picked : PROVIDER_IDS;
  } catch { return PROVIDER_IDS; }
}

type Theme = ExtensionContext['ui']['theme'];
const gaugePaint = (theme: Theme): GaugePaint => ({
  title: (s) => theme.bold(s),
  border: (s) => theme.fg('borderMuted', s),
  dim: (s) => theme.fg('dim', s),
  error: (s) => theme.fg('error', s),
  fill: (s, level) => theme.fg(level === 'high' ? 'error' : level === 'warn' ? 'warning' : 'success', s),
  empty: (s) => theme.fg('borderMuted', s),
  pace: (s) => theme.fg('text', s),
});
const statusPaint = (theme: Theme): StatusPaint => ({
  title: (s) => theme.bold(s),
  dim: (s) => theme.fg('dim', s),
  ok: (s) => theme.fg('success', s),
  warn: (s) => theme.fg('warning', s),
  error: (s) => theme.fg('error', s),
});

/** One tab's data: loaded on first view, reloaded with `r`. */
interface TabData<T> { value?: T; loading: boolean; fetchedAt: number }

export default function (pi: ExtensionAPI) {
  pi.registerCommand('cl-usage', {
    description: 'Claude · Codex · Cursor · Antigravity 구독 사용량(gauge)과 CLI 상태(설치·버전·로그인) 탭. doctor: 상태 탭으로 열기. provider를 고를 수 있습니다: claude codex cursor agy',
    getArgumentCompletions: (prefix: string) => [...STATUS_WORDS, ...PROVIDER_IDS].filter((s) => s.startsWith(prefix)).map((s) => ({ value: s, label: s })),
    handler: async (args, ctx) => {
      const { ids: picked, unknown, tab: firstTab } = parseArgs(args);
      if (unknown.length) return ctx.ui.notify(`알 수 없는 인자: ${unknown.join(', ')} (doctor, ${PROVIDER_IDS.join(', ')})`, 'warning');
      const ids = picked.length ? picked : loadProviders();
      // A provider whose tool is not here stays out of a default list, but shows when asked for by name.
      const shown = (snapshots: UsageSnapshot[]) => (picked.length ? snapshots : snapshots.filter((s) => !s.missing));
      // Pi's own login comes first: Pi refreshes it, so it is never stale.
      const env = defaultEnv({ piToken: (provider) => ctx.modelRegistry.getApiKeyForProvider(provider) });

      if (ctx.mode !== 'tui') {
        if (firstTab === 'status') return ctx.ui.notify(renderStatus(await checkClis(ids, env), 100).join('\n'), 'info');
        const snapshots = shown(await fetchUsage(ids, env));
        return ctx.ui.notify(renderGauges(snapshots, 80, Date.now()).join('\n'), 'info');
      }

      await ctx.ui.custom<void>((tui, theme, _keys, done) => {
        let tab: UsageTab = firstTab;
        let closed = false;
        const usage: TabData<UsageSnapshot[]> = { loading: false, fetchedAt: 0 };
        const status: TabData<CliStatus[]> = { loading: false, fetchedAt: 0 };
        const load = <T>(data: TabData<T>, fetch: () => Promise<T>) => {
          if (data.loading) return;
          data.loading = true;
          tui.requestRender();
          void fetch().then((value) => { data.value = value; data.fetchedAt = Date.now(); })
            .finally(() => { data.loading = false; if (!closed) tui.requestRender(); });
        };
        const refresh = () => (tab === 'usage' ? load(usage, async () => shown(await fetchUsage(ids, env))) : load(status, () => checkClis(ids, env)));
        const current = () => (tab === 'usage' ? usage : status);
        const select = (next: UsageTab) => {
          if (next === tab) return;
          tab = next;
          if (!current().fetchedAt) refresh(); // first view of the tab
          tui.requestRender();
        };
        const step = (delta: number) => {
          const index = TABS.findIndex((t) => t.id === tab);
          select(TABS[(index + delta + TABS.length) % TABS.length]!.id);
        };
        refresh();
        // Reset countdowns move; redraw each minute while the panel is open.
        const timer = setInterval(() => tui.requestRender(), 60_000);
        timer.unref();
        const close = () => { closed = true; clearInterval(timer); done(); };
        return {
          render(width: number) {
            const inner = Math.max(10, width - 4);
            const data = current();
            const loadingLine = [theme.fg('dim', tab === 'usage' ? '불러오는 중…' : 'CLI 상태 확인 중…')];
            const body = tab === 'usage'
              ? (usage.value ? renderGauges(usage.value, inner, Date.now(), gaugePaint(theme)) : loadingLine)
              : (status.value ? renderStatus(status.value, inner, statusPaint(theme)) : loadingLine);
            const time = data.fetchedAt ? new Date(data.fetchedAt).toLocaleTimeString() : '';
            const footer = theme.fg('dim', `${data.loading ? '갱신 중…' : time ? `${time} 기준` : ''}  Tab 탭 전환 · r 새로고침 · Esc 닫기`.trim());
            const paint = { border: (x: string) => theme.fg('borderMuted', x), title: (x: string) => theme.fg('accent', theme.bold(x)), dim: (x: string) => theme.fg('dim', x) };
            return panelLines(['', ...body, ''], width, footer, paint, tabTitle(tab, paint));
          },
          handleInput(data: string) {
            if (matchesKey(data, 'escape') || data === 'q') close();
            else if (data === 'r') refresh();
            else if (matchesKey(data, 'tab') || matchesKey(data, 'right')) step(1);
            else if (matchesKey(data, 'shift+tab') || matchesKey(data, 'left')) step(-1);
            else if (data === '1' || data === '2') select(TABS[Number(data) - 1]!.id);
          },
          invalidate() {},
        };
      }, { overlay: true, overlayOptions: { anchor: 'center', width: '80%', minWidth: 60, maxHeight: '80%', margin: 1 } });
    },
  });
}
