// Bench-only Pi extension: registers ask_user with previews in $ASK_FORMAT (xml | json). A valid
// request is answered with the first option of each question; an invalid one gets its errors back so
// the model can fix it, at most $ASK_MAX_CALLS calls. Nothing is shown; the runner reads the calls
// from pi's json output.
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { description, parameters, readRequest, PROMPT_SNIPPET, TOOL, type PreviewFormat } from '#lib/request.ts';

export default function (pi: ExtensionAPI) {
  const format = (process.env.ASK_FORMAT === 'json' ? 'json' : 'xml') as PreviewFormat;
  const max = Number(process.env.ASK_MAX_CALLS ?? 3);
  let calls = 0;
  pi.registerTool({
    name: TOOL,
    label: 'Ask user',
    description: description(format),
    promptSnippet: PROMPT_SNIPPET,
    parameters: parameters(format) as any,
    executionMode: 'sequential',
    async execute(_id, params) {
      calls++;
      const r = readRequest(params, format);
      const text = (o: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(o) }], details: o });
      if (r.problems.length) {
        if (calls >= max) return text({ status: 'unavailable', reason: 'too many invalid requests; continue without asking' });
        return text({ status: 'invalid', errors: r.problems });
      }
      return text({ status: 'answered', answers: Object.fromEntries(r.questions!.map((q) => [q.id, { options: [q.options[0]!.id] }])) });
    },
  });
}
