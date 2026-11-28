// Scripted model for extension tests: `faux/eval` plays the calls in $PLUGSMITH_FAUX (JSON) in order.
// "$SKILL" in a string argument becomes $PLUGSMITH_FAUX_SKILL. Loaded with pi -e; no API key, no cost.
import fs from 'node:fs';
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from '@earendil-works/pi-ai';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

type Call = { text: string } | { tool: string; args?: Record<string, unknown> };

export default function (pi: ExtensionAPI) {
  const file = process.env.PLUGSMITH_FAUX;
  const raw = file ? fs.readFileSync(file, 'utf8').replaceAll('$SKILL', process.env.PLUGSMITH_FAUX_SKILL ?? '') : '[]';
  const calls: Call[] = JSON.parse(raw);
  const faux = fauxProvider({ provider: 'faux', models: [{ id: 'eval', name: 'eval', reasoning: false }] });
  faux.setResponses(Array.from({ length: calls.length + 1 }, (_, i) => () => {
    const c = calls[i];
    if (!c) return fauxAssistantMessage('(no more scripted calls)');
    if ('tool' in c) return fauxAssistantMessage([fauxToolCall(c.tool, (c.args ?? {}) as Parameters<typeof fauxToolCall>[1])], { stopReason: 'toolUse' });
    return fauxAssistantMessage([fauxText(c.text)], { stopReason: 'stop' });
  }));
  pi.registerProvider(faux.provider);
}
