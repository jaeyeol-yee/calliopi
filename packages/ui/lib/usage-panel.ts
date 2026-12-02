// /cl-usage panel pieces that need no Pi: the frame with its tabs, the argument parser and the
// status table.
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { PROVIDER_IDS, type CliStatus, type ProviderId } from '@calliopi/core/usage';

export type UsageTab = 'usage' | 'status';
export const TABS: readonly { id: UsageTab; label: string }[] = [{ id: 'usage', label: '사용량' }, { id: 'status', label: '상태' }];
/** Words that open the status tab: `/cl-usage doctor`, `/cl-usage status`. */
export const STATUS_WORDS = ['doctor', 'status'] as const;

export interface PanelPaint { border(s: string): string; title(s: string): string; dim?(s: string): string }
export const PLAIN_PANEL: PanelPaint = { border: (s) => s, title: (s) => s };

/** `/cl-usage claude cursor` → those providers; `doctor` (or `status`) opens the status tab; unknown names are reported. */
export function parseArgs(args: string): { ids: ProviderId[]; unknown: string[]; tab: UsageTab } {
  const words = args.trim().split(/\s+/).filter(Boolean);
  const ids = PROVIDER_IDS.filter((id) => words.includes(id));
  const isStatus = (w: string) => (STATUS_WORDS as readonly string[]).includes(w);
  return {
    ids,
    unknown: words.filter((w) => !PROVIDER_IDS.includes(w as ProviderId) && !isStatus(w)),
    tab: words.some(isStatus) ? 'status' : 'usage',
  };
}

/** Tab labels for the top edge: the active one in the title style, the others dimmed. */
export function tabTitle(active: UsageTab, paint: PanelPaint = PLAIN_PANEL): string {
  const dim = paint.dim ?? ((s: string) => s);
  return TABS.map((t) => (t.id === active ? paint.title(t.label) : dim(t.label))).join(paint.border(' │ '));
}

/** The panel: a frame around the body, with a title (the tabs) on top and key hints in the bottom edge. */
export function panelLines(body: string[], width: number, footer: string, paint: PanelPaint = PLAIN_PANEL, title = paint.title('사용량')): string[] {
  const border = paint.border;
  const inner = Math.max(10, width - 4);
  const edge = (left: string, text: string, right: string) => {
    const label = text ? ` ${text} ` : '';
    return border(left + '─') + label + border('─'.repeat(Math.max(0, width - 3 - visibleWidth(label))) + right);
  };
  return [
    edge('╭', title, '╮'),
    ...body.map((line) => {
      const fitted = truncateToWidth(line, inner);
      return `${border('│')} ${fitted}${' '.repeat(Math.max(0, inner - visibleWidth(fitted)))} ${border('│')}`;
    }),
    edge('╰', footer, '╯'),
  ];
}

export interface StatusPaint { title(s: string): string; dim(s: string): string; ok(s: string): string; warn(s: string): string; error(s: string): string }
export const PLAIN_STATUS: StatusPaint = { title: (s) => s, dim: (s) => s, ok: (s) => s, warn: (s) => s, error: (s) => s };

/** One cell: mark and words for a CLI's login state. */
export function authCell(s: CliStatus, paint: StatusPaint = PLAIN_STATUS): string {
  switch (s.auth) {
    case 'ok': return paint.ok('✓ ') + (s.detail ?? '로그인됨');
    case 'missing': return paint.dim(`— 설치되어 있지 않음 (${s.command})`);
    case 'timeout': return paint.warn('⚠ 응답 없음') + paint.dim(` · ${s.command}`);
    case 'unconfirmed': return paint.error('✗ 로그인 확인 안 됨') + paint.dim(` · ${s.login}${s.output ? ` · "${s.output}"` : ''}`);
  }
}

/**
 * The status tab: one row per CLI, columns lined up.
 *
 *   CLI          버전        인증
 *   Claude Code  2.1.334     ✓ claude.ai Max
 *   Antigravity  1.5.22      ✗ 로그인 확인 안 됨 · agy (처음 실행할 때 로그인) · "…"
 */
export function renderStatus(statuses: readonly CliStatus[], width: number, paint: StatusPaint = PLAIN_STATUS): string[] {
  const labelW = Math.max(3, ...statuses.map((s) => visibleWidth(s.label)));
  const versionW = Math.max(2, ...statuses.map((s) => visibleWidth(s.version ?? '')));
  const pad = (text: string, w: number) => text + ' '.repeat(Math.max(0, w - visibleWidth(text)));
  const row = (label: string, version: string, auth: string) => truncateToWidth(`${pad(label, labelW)}  ${pad(version, versionW)}  ${auth}`, width);
  return [
    paint.dim(row('CLI', '버전', '인증')),
    ...statuses.map((s) => row(paint.title(s.label), s.version ? s.version : paint.dim('—'), authCell(s, paint))),
  ];
}
