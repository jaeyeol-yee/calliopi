// The ask_user request: questions with options, and option previews in one of two formats. The
// parameter schema uses only objects, arrays, strings, numbers, booleans and enums: no recursion,
// no oneOf, so every provider accepts it. Everything else is checked here, the same for every model.
import { Type, type TSchema } from 'typebox';
import { asContainer, check, normalize, type Node, type Problem } from '#lib/layout/tree.ts';
import { fromXml } from '#lib/layout/xml.ts';
import { fromNodes } from '#lib/layout/nodes.ts';

export type PreviewFormat = 'xml' | 'json';
export const TOOL = 'ask_user';

export type Option = { id: string; label: string; detail?: string; preview?: Node };
export type Question = { id: string; title: string; prompt: string; choice: 'one' | 'many'; allowText: boolean; options: Option[] };

export const LIMITS = { questions: 4, options: 6, minOptions: 2, title: 12, prompt: 300, label: 60, detail: 200 } as const;

const ID = Type.String({ description: 'Short id, unique among its siblings; answers are keyed by ids' });

const FLAT_NODE = Type.Object({
  id: Type.String({ description: 'Unique id of this node' }),
  parent: Type.Optional(Type.Union([Type.String(), Type.Null()], { description: 'id of the row/col that contains this node; null for the one outermost row/col' })),
  type: Type.Union(['row', 'col', 'text', 'list', 'table', 'field', 'button', 'input', 'placeholder', 'divider', 'spacer'].map((t) => Type.Literal(t))),
  flex: Type.Optional(Type.Number({ description: '1, 2 or 3: share of the parent row\'s width' })),
  gap: Type.Optional(Type.Number({ description: 'row/col: 0, 1 or 2 cells between children' })),
  title: Type.Optional(Type.String({ description: 'row/col: title on a border' })),
  border: Type.Optional(Type.Boolean()),
  text: Type.Optional(Type.String({ description: 'text, button, input, placeholder: the words; field: the value' })),
  label: Type.Optional(Type.String({ description: 'field: the label' })),
  style: Type.Optional(Type.String({ description: 'text: normal, title, muted, accent or strong' })),
  align: Type.Optional(Type.String({ description: 'text: left, center or right' })),
  items: Type.Optional(Type.Array(Type.String(), { description: 'list: the items' })),
  ordered: Type.Optional(Type.Boolean()),
  columns: Type.Optional(Type.Array(Type.String(), { description: 'table: header cells' })),
  rows: Type.Optional(Type.Array(Type.Array(Type.String()), { description: 'table: body rows' })),
  height: Type.Optional(Type.Number({ description: 'placeholder: 1-8 lines; spacer: 1-3' })),
});

/**
 * Types only: counts and lengths are checked by readRequest, so every problem comes back in the
 * same JSON result instead of Pi's schema-validation text.
 */
export function parameters(format: PreviewFormat): TSchema {
  const preview = format === 'xml'
    ? Type.Optional(Type.String({ description: 'Layout preview of this option as XML; see the tool description' }))
    : Type.Optional(Type.Object({ nodes: Type.Array(FLAT_NODE) }, { description: 'Layout preview of this option as a flat node list; see the tool description' }));
  return Type.Object({
    questions: Type.Array(Type.Object({
      id: ID,
      title: Type.String({ description: `Tab label, at most ${LIMITS.title} characters` }),
      prompt: Type.String({ description: 'The question as the user reads it' }),
      choice: Type.Union([Type.Literal('one'), Type.Literal('many')], { description: 'one: pick a single option; many: pick any number' }),
      allowText: Type.Optional(Type.Boolean({ description: 'Offer a free-text answer as well (default true)' })),
      options: Type.Array(Type.Object({
        id: ID,
        label: Type.String({ description: 'Option name, a few words' }),
        detail: Type.Optional(Type.String({ description: 'One sentence on what choosing it means' })),
        preview,
      }), { description: `${LIMITS.minOptions}-${LIMITS.options} options` }),
    }), { description: `1-${LIMITS.questions} questions` }),
  });
}

const COMMON_GUIDE = [
  'Ask the user one to four questions with choices, and wait for the answers. Use it when a decision is the user\'s to make and the options are known.',
  'Each question has 2-6 options. choice "one" takes a single option, "many" any number; the user can also type an answer unless allowText is false.',
  'An option may carry a preview: a small layout drawn in the terminal next to the options, for choices that differ in how something looks (screen layouts, cards, forms, tables). Leave it out where a picture adds nothing.',
  'Layouts are boxes in rows and columns: you give the structure and words, the terminal draws borders and fits widths. flex 1-3 sets how a row shares its width.',
  'The result is JSON: {"status": "answered" | "cancelled" | "unavailable" | "invalid", "answers": {questionId: {"options": [optionId…], "text"?: string, "comment"?: string}}, "errors"?: [...]}. text is an answer the user typed instead of choosing; comment is a remark the user added to the answer, so act on it together with the answer. On "invalid", fix what the errors name and call again.',
];

const XML_GUIDE = [
  'preview is XML with one outermost element, usually a <row> or <col>:',
  '  <row> / <col> (attributes flex, gap, title, border) hold other elements side by side / top to bottom.',
  '  <text style="title|muted|accent|strong" align="left|center|right">words</text>, <list><item>…</item></list>, <table><tr><th>…</th></tr><tr><td>…</td></tr></table>,',
  '  align also works on <list>, <button> and <placeholder>.',
  '  <field label="Price">9,900</field>, <button>Save</button>, <input>Email</input>, <placeholder height="3">chart</placeholder>, <divider/>, <spacer size="1"/>.',
  'Example: <row><col flex="1" title="Nav"><list><item>Home</item><item>Reports</item></list></col><col flex="3"><text style="title">Active users 1,284</text><placeholder>line chart</placeholder></col></row>',
];

const JSON_GUIDE = [
  'preview is {"nodes": [...]}, a flat list; each node has id, type and parent (the id of the row/col holding it; null for the one outermost node, usually a row or col). Siblings appear in list order.',
  '  type row / col (fields flex, gap, title, border) holds other nodes side by side / top to bottom.',
  '  text (text, style title|muted|accent|strong, align left|center|right), list (items), table (columns, rows), field (label, text), button (text), input (text), placeholder (text, height), divider, spacer (height).',
  '  align also works on list, button and placeholder.',
  'Example: {"nodes":[{"id":"r","parent":null,"type":"row"},{"id":"nav","parent":"r","type":"col","flex":1,"title":"Nav"},{"id":"l","parent":"nav","type":"list","items":["Home","Reports"]},{"id":"m","parent":"r","type":"col","flex":3},{"id":"t","parent":"m","type":"text","text":"Active users 1,284","style":"title"},{"id":"c","parent":"m","type":"placeholder","text":"line chart"}]}',
];

export function description(format: PreviewFormat): string {
  return [...COMMON_GUIDE, ...(format === 'xml' ? XML_GUIDE : JSON_GUIDE)].join('\n');
}

export const PROMPT_SNIPPET = 'Ask the user questions with choices (optionally with layout previews) and wait for the answers';

/** Check a request and build the questions; every problem is reported, with its path. */
export function readRequest(params: any, format: PreviewFormat): { questions?: Question[]; problems: Problem[] } {
  const problems: Problem[] = [];
  const p = (at: string, message: string) => problems.push({ at, message });
  const qs = params?.questions;
  if (!Array.isArray(qs) || !qs.length) return { problems: [{ at: 'questions', message: `questions must be a list of 1-${LIMITS.questions}` }] };
  if (qs.length > LIMITS.questions) p('questions', `${qs.length} questions; at most ${LIMITS.questions}`);
  const questions: Question[] = [];
  const qids = new Set<string>();
  for (const [qi, q] of qs.entries()) {
    const at = `questions[${qi}]`;
    if (typeof q?.id !== 'string' || !q.id) p(`${at}.id`, 'id is required');
    else if (qids.has(q.id)) p(`${at}.id`, `id "${q.id}" is used twice`); else qids.add(q.id);
    if (typeof q?.title !== 'string' || !q.title) p(`${at}.title`, 'title is required');
    else if (q.title.length > LIMITS.title) p(`${at}.title`, `title is ${q.title.length} characters; at most ${LIMITS.title}`);
    if (typeof q?.prompt !== 'string' || !q.prompt.trim()) p(`${at}.prompt`, 'prompt is required');
    if (q?.choice !== 'one' && q?.choice !== 'many') p(`${at}.choice`, 'choice must be "one" or "many"');
    const os = q?.options;
    if (!Array.isArray(os) || os.length < LIMITS.minOptions || os.length > LIMITS.options) { p(`${at}.options`, `options must be a list of ${LIMITS.minOptions}-${LIMITS.options}`); continue; }
    const options: Option[] = [];
    const oids = new Set<string>();
    for (const [oi, o] of os.entries()) {
      const oat = `${at}.options[${oi}]`;
      if (typeof o?.id !== 'string' || !o.id) p(`${oat}.id`, 'id is required');
      else if (oids.has(o.id)) p(`${oat}.id`, `id "${o.id}" is used twice`); else oids.add(o.id);
      if (typeof o?.label !== 'string' || !o.label.trim()) p(`${oat}.label`, 'label is required');
      const opt: Option = { id: String(o?.id ?? ''), label: String(o?.label ?? '').trim(), ...(typeof o?.detail === 'string' && o.detail.trim() ? { detail: o.detail.trim() } : {}) };
      if (o?.preview !== undefined && o.preview !== null && o.preview !== '') {
        const built = format === 'xml'
          ? (typeof o.preview === 'string' ? fromXml(o.preview) : { problems: [{ at: '', message: 'preview must be an XML string' }] })
          : fromNodes(o.preview);
        const tree = built.tree && asContainer(built.tree);
        const all = [...built.problems, ...(tree && !built.problems.length ? check(tree) : [])];
        for (const x of all) p(`${oat}.preview${x.at ? ` ${x.at}` : ''}`, x.message);
        if (tree && !all.length) opt.preview = normalize(tree);
      }
      options.push(opt);
    }
    questions.push({ id: String(q?.id ?? ''), title: String(q?.title ?? ''), prompt: String(q?.prompt ?? '').trim(), choice: q?.choice === 'many' ? 'many' : 'one', allowText: q?.allowText !== false, options });
  }
  return problems.length ? { problems } : { questions, problems };
}

/** options/text are the answer; comment is a remark the user attached to it. */
export type Answer = { options: string[]; text?: string; comment?: string };
export type Result =
  | { status: 'answered'; answers: Record<string, Answer> }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: string }
  | { status: 'invalid'; errors: Problem[] };
