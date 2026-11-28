// Test extension: fills the footer slot with fixed text, as branch-status does with a PR.
import { FooterComponent, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { FooterSlot } from '#lib/ui-override/footer-slot.ts';

export default function (pi: ExtensionAPI) {
  const slot = new FooterSlot(FooterComponent as never);
  pi.on('session_start', (_e, ctx) => { if (ctx.mode === 'tui') { slot.mount(ctx.ui); slot.set('t', 'onto o/r#4 open'); } });
  pi.on('session_shutdown', () => slot.unmount());
}
