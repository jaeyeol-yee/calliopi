// The question screen as pure state + drawing, so it can be tested without a terminal. The Pi
// component feeds it actions and draws its lines; free text is typed in a pi-tui Editor whose lines
// are passed in.
//
//   one question:   options, then "Type an answer" (unless allowText is false)
//   several:        a tab per question and a Submit tab; Tab/←→ move between them
//   preview:        next to the options when the screen is wide, below them when narrow;
//                   ctrl+o shows the focused preview alone, as wide as the screen
//   comment:        c adds a remark to the current question's answer; it stays with the choice
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import { draw, plain, type Paint } from '#lib/layout/render.ts';
import type { Answer, Question } from '#lib/request.ts';

export type Action = 'up' | 'down' | 'left' | 'right' | 'tab' | 'backtab' | 'enter' | 'space' | 'escape' | 'expand' | 'comment';

export type State = {
  questions: Question[];
  tab: number;
  cursor: number[];
  picked: Set<string>[];
  text: string[];
  comment: string[];
  /** Typing into the editor: a free-text answer or a comment for the current question. */
  editing: false | 'answer' | 'comment';
  /** ctrl+o: the focused preview alone. */
  expanded: boolean;
  scroll: number;
  done?: { answers: Record<string, Answer> } | 'cancelled';
};

export const init = (questions: Question[]): State => ({
  questions, tab: 0, cursor: questions.map(() => 0), picked: questions.map(() => new Set()), text: questions.map(() => ''),
  comment: questions.map(() => ''), editing: false, expanded: false, scroll: 0,
});

const multi = (s: State) => s.questions.length > 1;
const onSubmitTab = (s: State) => multi(s) && s.tab === s.questions.length;
const rows = (q: Question) => q.options.length + (q.allowText ? 1 : 0);
const isTextRow = (q: Question, i: number) => q.allowText && i === q.options.length;

export const answered = (s: State, i: number) => s.picked[i]!.size > 0 || s.text[i]!.trim() !== '';

export function answers(s: State): Record<string, Answer> {
  return Object.fromEntries(s.questions.map((q, i) => {
    const options = q.options.filter((o) => s.picked[i]!.has(o.id)).map((o) => o.id);
    const text = s.text[i]!.trim();
    const comment = s.comment[i]!.trim();
    return [q.id, { options, ...(text ? { text } : {}), ...(comment ? { comment } : {}) }];
  }));
}

function next(s: State): State {
  if (!multi(s)) return { ...s, done: { answers: answers(s) } };
  return { ...s, tab: s.tab + 1, editing: false, expanded: false, scroll: 0 };
}

/** Apply one action. Text typed while editing goes to `submitText`, not here. */
export function step(s: State, a: Action): State {
  if (s.done) return s;
  if (s.expanded) {
    if (a === 'escape' || a === 'expand' || a === 'enter') return { ...s, expanded: false, scroll: 0 };
    if (a === 'down') return { ...s, scroll: s.scroll + 1 };
    if (a === 'up') return { ...s, scroll: Math.max(0, s.scroll - 1) };
    return s;
  }
  if (s.editing) return a === 'escape' ? { ...s, editing: false } : s;
  const last = s.questions.length - (multi(s) ? 0 : 1);
  switch (a) {
    case 'tab': case 'right': return multi(s) ? { ...s, tab: Math.min(last, s.tab + 1), scroll: 0 } : s;
    case 'backtab': case 'left': return multi(s) ? { ...s, tab: Math.max(0, s.tab - 1), scroll: 0 } : s;
    case 'escape': return { ...s, done: 'cancelled' };
  }
  if (onSubmitTab(s)) return a === 'enter' && s.questions.every((_, i) => answered(s, i)) ? { ...s, done: { answers: answers(s) } } : s;
  const q = s.questions[s.tab]!;
  const cur = s.cursor[s.tab]!;
  const setCursor = (c: number) => ({ ...s, cursor: s.cursor.map((v, i) => (i === s.tab ? c : v)) });
  switch (a) {
    case 'up': return setCursor(Math.max(0, cur - 1));
    case 'down': return setCursor(Math.min(rows(q) - 1, cur + 1));
    case 'expand': return q.options[cur]?.preview ? { ...s, expanded: true, scroll: 0 } : s;
    case 'comment': return { ...s, editing: 'comment' };
    case 'space': {
      if (q.choice !== 'many' || isTextRow(q, cur)) return s;
      const picked = s.picked.map((p, i) => (i === s.tab ? new Set(p) : p));
      const mine = picked[s.tab]!;
      const id = q.options[cur]!.id;
      if (mine.has(id)) mine.delete(id); else mine.add(id);
      return { ...s, picked };
    }
    case 'enter': {
      if (isTextRow(q, cur)) return { ...s, editing: 'answer' };
      if (q.choice === 'many') return answered(s, s.tab) ? next(s) : step(s, 'space');
      const picked = s.picked.map((p, i) => (i === s.tab ? new Set([q.options[cur]!.id]) : p));
      const text = s.text.map((t, i) => (i === s.tab ? '' : t));
      return next({ ...s, picked, text });
    }
  }
  return s;
}

/** The editor was submitted: a comment (stays on the question; empty clears it) or a typed answer. */
export function submitText(s: State, value: string): State {
  const v = value.trim();
  if (s.editing === 'comment') return { ...s, comment: s.comment.map((c, i) => (i === s.tab ? v : c)), editing: false };
  if (!v) return { ...s, editing: false };
  const text = s.text.map((t, i) => (i === s.tab ? v : t));
  const q = s.questions[s.tab]!;
  const picked = q.choice === 'one' ? s.picked.map((p, i) => (i === s.tab ? new Set<string>() : p)) : s.picked;
  return next({ ...s, text, picked, editing: false });
}

// ---------------------------------------------------------------- drawing
export const WIDE = 100;
export const MAX_PREVIEW = 18;

const fit = (l: string, w: number) => { const v = visibleWidth(l); return v > w ? truncateToWidth(l, w, '…') : l + ' '.repeat(w - v); };
const wrapped = (prefix: string, text: string, w: number) => {
  const pw = visibleWidth(prefix);
  return wrapTextWithAnsi(text, Math.max(1, w - pw)).map((l, i) => fit((i ? ' '.repeat(pw) : prefix) + l, w));
};

function optionLines(s: State, w: number, paint: Paint): string[] {
  const q = s.questions[s.tab]!;
  const cur = s.cursor[s.tab]!;
  const out: string[] = [];
  q.options.forEach((o, i) => {
    const focus = i === cur;
    const mark = q.choice === 'many' ? (s.picked[s.tab]!.has(o.id) ? '[x] ' : '[ ] ') : s.picked[s.tab]!.has(o.id) ? '● ' : '';
    const line = wrapped(`${focus ? '> ' : '  '}${i + 1}. ${mark}`, o.label, w);
    out.push(...line.map((l) => (focus ? paint('accent', l) : l)));
    if (o.detail) out.push(...wrapped('       ', paint('muted', o.detail), w));
  });
  if (q.allowText) {
    const i = q.options.length;
    const focus = cur === i;
    const typed = s.text[s.tab]!.trim();
    const l = fit(`${focus ? '> ' : '  '}${i + 1}. ${typed ? `✎ ${typed}` : 'Type an answer…'}`, w);
    out.push(focus ? paint('accent', l) : paint(typed ? 'normal' : 'muted', l));
  }
  const comment = s.comment[s.tab]!.trim();
  if (comment) out.push(...wrapped('  💬 ', paint('accent', comment), w));
  return out;
}

function previewBox(s: State, w: number, h: number, paint: Paint): string[] {
  const q = s.questions[s.tab]!;
  const o = q.options[s.cursor[s.tab]!];
  const inner = Math.max(1, w - 4);
  let body = o?.preview ? draw(o.preview, inner, paint) : [];
  const more = body.length > h ? body.length - h + 1 : 0;
  if (more) body = [...body.slice(0, h - 1), fit(paint('dim', `… ${more} more lines · ctrl+o`), inner)];
  while (body.length < h) body.push(' '.repeat(inner));
  if (!o?.preview) body[Math.floor((h - 1) / 2)] = fit(paint('dim', 'no preview'), inner);
  const title = ` ${truncateToWidth(o?.label ?? '', Math.max(1, w - 18), '…')} `;
  const hint = ' ctrl+o ';
  const top = paint('border', `┌${title}${'─'.repeat(Math.max(0, w - 2 - visibleWidth(title)))}┐`);
  const bottom = paint('border', `└${'─'.repeat(Math.max(0, w - 2 - hint.length))}${hint}┘`);
  return [top, ...body.map((l) => `${paint('border', '│')} ${l} ${paint('border', '│')}`), bottom];
}

/** Lines for the whole screen at `width`. `editor` are the pi-tui Editor's lines while typing. */
export function render(s: State, width: number, paint: Paint = plain, editor: string[] = []): string[] {
  const w = Math.max(20, width);
  const out: string[] = [paint('border', '─'.repeat(w))];
  if (multi(s)) {
    const tabs = [...s.questions.map((q, i) => `${answered(s, i) ? '✓' : ' '} ${q.title}`), '  Submit']
      .map((t, i) => (i === s.tab ? paint('accent', `[${t.trim()}]`) : ` ${t.trim()} `));
    out.push(fit(` ${tabs.join(' ')}`, w), '');
  }
  if (onSubmitTab(s)) {
    out.push(...wrapped(' ', paint('strong', 'Review your answers'), w), '');
    s.questions.forEach((q, i) => {
      const a = answers(s)[q.id]!;
      const said = [...q.options.filter((o) => a.options.includes(o.id)).map((o) => o.label), ...(a.text ? [`"${a.text}"`] : [])].join(', ');
      out.push(...wrapped(`  ${q.title}: `, said || paint('warning', '(not answered)'), w));
      if (a.comment) out.push(...wrapped('     💬 ', paint('muted', a.comment), w));
    });
    const ready = s.questions.every((_, i) => answered(s, i));
    out.push('', ...wrapped(' ', paint('dim', ready ? 'Enter submit · ←/Tab back · Esc cancel' : 'Answer every question first · ←/Tab back · Esc cancel'), w), paint('border', '─'.repeat(w)));
    return out.map((l) => fit(l, w));
  }
  const q = s.questions[s.tab]!;
  if (s.expanded) {
    const o = q.options[s.cursor[s.tab]!]!;
    const body = draw(o.preview!, w - 2, paint);
    out.push(...wrapped(' ', paint('strong', o.label), w), '');
    out.push(...body.slice(s.scroll, s.scroll + 40).map((l) => ` ${l} `));
    out.push('', ...wrapped(' ', paint('dim', `↑↓ scroll · Esc/ctrl+o back${body.length > 40 ? ` · line ${s.scroll + 1}/${body.length}` : ''}`), w), paint('border', '─'.repeat(w)));
    return out.map((l) => fit(l, w));
  }
  out.push(...wrapped(' ', paint('strong', q.prompt), w), '');
  const previews = q.options.filter((o) => o.preview);
  if (!previews.length) out.push(...optionLines(s, w - 1, paint).map((l) => ` ${l}`));
  else if (w >= WIDE) {
    const left = Math.min(40, Math.floor(w * 0.4));
    const right = w - left - 2;
    const h = Math.min(MAX_PREVIEW, Math.max(...previews.map((o) => draw(o.preview!, right - 4).length)));
    const list = optionLines(s, left, paint);
    const box = previewBox(s, right, h, paint);
    const n = Math.max(list.length, box.length);
    for (let i = 0; i < n; i++) out.push(`${fit(list[i] ?? '', left)}  ${box[i] ?? ' '.repeat(right)}`);
  } else {
    out.push(...optionLines(s, w - 1, paint).map((l) => ` ${l}`), '');
    const h = Math.min(MAX_PREVIEW - 6, Math.max(...previews.map((o) => draw(o.preview!, w - 4).length)));
    out.push(...previewBox(s, w, h, paint));
  }
  if (s.editing) out.push('', ...wrapped(' ', paint('muted', s.editing === 'comment' ? `Comment on "${q.title}" (empty clears it):` : 'Your answer:'), w), ...editor.map((l) => fit(` ${l}`, w)));
  const keys = s.editing ? (s.editing === 'comment' ? 'Enter save · Esc back' : 'Enter submit · Esc back')
    : ['↑↓ move', q.choice === 'many' ? 'Space toggle · Enter next' : 'Enter choose', 'c comment', previews.length ? 'ctrl+o preview' : '', multi(s) ? 'Tab next question' : '', 'Esc cancel'].filter(Boolean).join(' · ');
  out.push('', ...wrapped(' ', paint('dim', keys), w), paint('border', '─'.repeat(w)));
  return out.map((l) => fit(l, w));
}
