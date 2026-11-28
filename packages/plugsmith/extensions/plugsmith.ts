// /cl-plugsmith: the plugsmith CLI inside Pi. Output goes to the transcript; confirmations use Pi's dialog.
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { main } from '#lib/commands.ts';
import { words } from '#lib/args.ts';

export default function plugsmith(pi: ExtensionAPI) {
  pi.registerCommand('cl-plugsmith', {
    description: '플러그인 개발 도구: create · add · lint · doctor · install · uninstall · reload · status · sync · pack · eval (Pi, Claude Code, Codex, Cursor). 인자 없이: 도움말',
    handler: async (args, ctx) => {
      const lines: string[] = [];
      const argv = words(args);
      const code = await main(argv, {
        cwd: ctx.cwd,
        env: process.env,
        out: (t) => lines.push(t),
        err: (t) => lines.push(t),
        confirm: async (title, body) => ctx.hasUI ? ctx.ui.confirm(title, body) : false,
        reload: () => ctx.reload(),
      });
      const text = lines.join('\n').trim() || `(exit ${code})`;
      pi.sendMessage({ customType: 'calliopi-plugsmith', content: `\`plugsmith ${args.trim()}\` → exit ${code}\n\n\`\`\`\n${text}\n\`\`\``, display: true }, { triggerTurn: false });
    },
  });
}
