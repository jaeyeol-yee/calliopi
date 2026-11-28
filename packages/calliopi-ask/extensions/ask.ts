// ask_user: any model asks the user questions with choices and layout previews; the answer comes
// back as JSON. Everything after the call is decided here, not by the model:
//
//   TUI         the question screen (lib/screen.ts) in Pi's custom UI
//   RPC         one select dialog per question (no previews), plus an input for typed answers
//   -p / json   {"status":"unavailable"}: nobody is there to answer
//   subagent    {"status":"unavailable"}: the child's screen is not watched; ask through finish
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Editor, type EditorTheme, Key, matchesKey, Text } from '@earendil-works/pi-tui';
import { description, parameters, readRequest, PROMPT_SNIPPET, TOOL, type Answer, type Question, type Result } from '#lib/request.ts';
import { init, render, step, submitText, type Action, type State } from '#lib/screen.ts';
import type { Paint } from '#lib/layout/render.ts';

/** Set by calliopi-agents in a child Pi. */
const CHILD_ENV = 'CALLIOPI_AGENT_DIR';

const KEYS: [Parameters<typeof matchesKey>[1], Action][] = [
  [Key.up, 'up'], [Key.down, 'down'], [Key.left, 'left'], [Key.right, 'right'],
  [Key.shift('tab'), 'backtab'], [Key.tab, 'tab'], [Key.enter, 'enter'], [Key.space, 'space'],
  [Key.escape, 'escape'], [Key.ctrl('o'), 'expand'],
];

const out = (r: Result, questions?: Question[]) => ({ content: [{ type: 'text' as const, text: JSON.stringify(r) }], details: { result: r, questions } });

async function askRpc(ctx: any, questions: Question[]): Promise<Result> {
  const answers: Record<string, Answer> = {};
  for (const q of questions) {
    const other = q.allowText ? 'Type an answer…' : undefined;
    const labels = [...q.options.map((o) => o.label), ...(other ? [other] : [])];
    if (q.choice === 'one') {
      const pick = await ctx.ui.select(q.prompt, labels);
      if (pick === undefined) return { status: 'cancelled' };
      if (pick === other) {
        const text = await ctx.ui.input(q.prompt, '');
        if (text === undefined) return { status: 'cancelled' };
        answers[q.id] = { options: [], text: text.trim() };
      } else answers[q.id] = { options: [q.options[labels.indexOf(pick)]!.id] };
    } else {
      // No multi-select dialog in RPC: ask once per option.
      const picked: string[] = [];
      for (const o of q.options) {
        const yes = await ctx.ui.confirm(q.prompt, `Include "${o.label}"?`);
        if (yes) picked.push(o.id);
      }
      const text = other ? (await ctx.ui.input(`${q.prompt} (anything else? leave empty to skip)`, ''))?.trim() : undefined;
      answers[q.id] = { options: picked, ...(text ? { text } : {}) };
    }
    const comment = (await ctx.ui.input(`${q.title}: comment (optional, leave empty to skip)`, ''))?.trim();
    if (comment) answers[q.id]!.comment = comment;
  }
  return { status: 'answered', answers };
}

export default function ask(pi: ExtensionAPI) {
  pi.registerTool({
    name: TOOL,
    label: 'Ask user',
    description: description('xml'),
    promptSnippet: PROMPT_SNIPPET,
    parameters: parameters('xml') as any,
    executionMode: 'sequential',
    async execute(_id, params, _signal, _update, ctx) {
      const req = readRequest(params, 'xml');
      if (req.problems.length) return out({ status: 'invalid', errors: req.problems });
      const questions = req.questions!;
      if (process.env[CHILD_ENV]) return out({ status: 'unavailable', reason: 'this is a subagent; nobody watches its screen. Put the question in your finish report so the parent can ask.' }, questions);
      if (ctx.mode === 'rpc' && ctx.hasUI) return out(await askRpc(ctx, questions), questions);
      if (ctx.mode !== 'tui') return out({ status: 'unavailable', reason: 'no user to answer (non-interactive run). Decide yourself and say what you assumed.' }, questions);
      const result = await ctx.ui.custom<Result>((tui, theme, _kb, done) => {
        let state: State = init(questions);
        let cache: { width: number; lines: string[] } | undefined;
        const paint: Paint = (style, text) => {
          switch (style) {
            case 'title': return theme.bold(theme.fg('accent', text));
            case 'strong': return theme.bold(text);
            case 'accent': return theme.fg('accent', text);
            case 'muted': return theme.fg('muted', text);
            case 'dim': return theme.fg('dim', text);
            case 'border': return theme.fg('border', text);
            case 'warning': return theme.fg('warning', text);
            default: return text;
          }
        };
        const editorTheme: EditorTheme = {
          borderColor: (s) => theme.fg('accent', s),
          selectList: { selectedPrefix: (t) => theme.fg('accent', t), selectedText: (t) => theme.fg('accent', t), description: (t) => theme.fg('muted', t), scrollInfo: (t) => theme.fg('dim', t), noMatch: (t) => theme.fg('warning', t) },
        };
        const editor = new Editor(tui, editorTheme);
        const refresh = () => { cache = undefined; tui.requestRender(); };
        const settle = () => {
          if (!state.done) return;
          done(state.done === 'cancelled' ? { status: 'cancelled' } : { status: 'answered', answers: state.done.answers });
        };
        editor.onSubmit = (value) => { state = submitText(state, value); editor.setText(''); refresh(); settle(); };
        const openEditor = (prev: State) => { if (state.editing === 'comment' && !prev.editing) editor.setText(state.comment[state.tab] ?? ''); };
        return {
          render(width: number) {
            if (cache?.width === width) return cache.lines;
            const lines = render(state, width, paint, state.editing ? editor.render(Math.max(10, width - 2)) : []);
            cache = { width, lines };
            return lines;
          },
          invalidate() { cache = undefined; },
          handleInput(data: string) {
            if (state.editing && !matchesKey(data, Key.escape)) { editor.handleInput(data); refresh(); return; }
            const action = data === 'c' ? 'comment' : KEYS.find(([k]) => matchesKey(data, k))?.[1];
            if (!action) return;
            if (state.editing && action === 'escape') editor.setText('');
            const prev = state;
            state = step(state, action);
            openEditor(prev);
            refresh();
            settle();
          },
        };
      });
      return out(result, questions);
    },
    renderCall(args: any, theme) {
      const qs = Array.isArray(args?.questions) ? args.questions : [];
      const head = theme.fg('toolTitle', theme.bold('ask_user ')) + theme.fg('muted', qs.map((q: any) => q?.title).filter(Boolean).join(' · '));
      return new Text(head, 0, 0);
    },
    renderResult(result: any, _opts, theme) {
      const r = result.details?.result as Result | undefined;
      const qs = (result.details?.questions ?? []) as Question[];
      if (!r) return new Text(result.content?.[0]?.text ?? '', 0, 0);
      if (r.status === 'cancelled') return new Text(theme.fg('warning', 'Cancelled'), 0, 0);
      if (r.status === 'unavailable') return new Text(theme.fg('warning', `Not asked: ${r.reason}`), 0, 0);
      if (r.status === 'invalid') return new Text(theme.fg('error', `Invalid request (${r.errors.length}): `) + theme.fg('muted', r.errors.slice(0, 3).map((e) => `${e.at}: ${e.message}`).join('; ')), 0, 0);
      const lines = qs.map((q) => {
        const a = r.answers[q.id];
        const said = [...q.options.filter((o) => a?.options.includes(o.id)).map((o) => o.label), ...(a?.text ? [`"${a.text}"`] : [])].join(', ');
        return `${theme.fg('success', '✓ ')}${theme.fg('muted', `${q.title}: `)}${theme.fg('accent', said || '—')}${a?.comment ? theme.fg('muted', `  💬 ${a.comment}`) : ''}`;
      });
      return new Text(lines.join('\n'), 0, 0);
    },
  });
}
