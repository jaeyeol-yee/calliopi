// The preview layout as one tree, whatever format the model wrote it in (XML or a flat JSON node
// list). Checked here once: kinds, attributes, children and limits. Text is cleaned of control
// characters and terminal escapes before it can reach the screen.

export const CONTAINERS = ['row', 'col'] as const;
export const LEAVES = ['text', 'list', 'table', 'field', 'button', 'input', 'placeholder', 'divider', 'spacer'] as const;
export type Kind = typeof CONTAINERS[number] | typeof LEAVES[number];

export type Style = 'normal' | 'title' | 'muted' | 'accent' | 'strong';
export type Align = 'left' | 'center' | 'right';

export type Node = {
  kind: Kind;
  /** Where the node came from, for error messages ("line 3:14" or "nodes[4]"). */
  at: string;
  flex?: 1 | 2 | 3;
  gap?: 0 | 1 | 2;
  title?: string;
  border?: boolean;
  style?: Style;
  align?: Align;
  /** text, field value, button, input and placeholder label */
  text?: string;
  /** field */
  label?: string;
  /** list */
  items?: string[];
  ordered?: boolean;
  /** table: first row is the header */
  header?: string[];
  rows?: string[][];
  /** placeholder height, spacer size */
  size?: number;
  children?: Node[];
};

export type Problem = { at: string; message: string };

export const LIMITS = { depth: 6, nodes: 60, children: 8, chars: 2000, listItems: 10, columns: 5, rows: 8, title: 24, item: 80, text: 200 } as const;

/** Strip ANSI/OSC escapes and control characters; tabs become spaces. */
export function clean(s: string): string {
  return s
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b./g, '')
    .replace(/\t/g, '  ')
    .replace(/[\x00-\x08\x0b-\x1f\x7f\u0080-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
}

const ENUMS = {
  flex: [1, 2, 3], gap: [0, 1, 2], style: ['normal', 'title', 'muted', 'accent', 'strong'], align: ['left', 'center', 'right'],
} as const;

export const isEnum = <K extends keyof typeof ENUMS>(k: K, v: unknown): v is typeof ENUMS[K][number] => (ENUMS[k] as readonly unknown[]).includes(v);
export const enumText = (k: keyof typeof ENUMS) => ENUMS[k].join(', ');

/** Check a built tree. Returns problems; an empty list means it can be rendered. */
export function check(root: Node): Problem[] {
  const out: Problem[] = [];
  const p = (n: Node, message: string) => out.push({ at: n.at, message });
  let count = 0, chars = 0;
  const len = (n: Node, what: string, s: string | undefined, max: number) => {
    if (s === undefined) return;
    chars += s.length;
    if (s.length > max) p(n, `${what} is ${s.length} characters; at most ${max}`);
  };
  const walk = (n: Node, depth: number) => {
    count++;
    if (depth > LIMITS.depth) p(n, `nested ${depth} deep; at most ${LIMITS.depth}`);
    len(n, 'title', n.title, LIMITS.title);
    len(n, 'text', n.text, LIMITS.text);
    len(n, 'label', n.label, LIMITS.title);
    for (const i of n.items ?? []) len(n, 'list item', i, LIMITS.item);
    for (const r of [n.header ?? [], ...(n.rows ?? [])]) for (const c of r) len(n, 'table cell', c, 40);
    switch (n.kind) {
      case 'row': case 'col':
        if (!n.children?.length) p(n, `<${n.kind}> needs at least one child`);
        if ((n.children?.length ?? 0) > LIMITS.children) p(n, `<${n.kind}> has ${n.children!.length} children; at most ${LIMITS.children}`);
        break;
      case 'text': if (!n.text) p(n, '<text> needs text'); break;
      case 'button': case 'placeholder': if (!n.text) p(n, `<${n.kind}> needs a label`); break;
      case 'field': if (!n.label) p(n, '<field> needs a label'); break;
      case 'list':
        if (!n.items?.length) p(n, '<list> needs at least one <item>');
        else if (n.items.length > LIMITS.listItems) p(n, `<list> has ${n.items.length} items; at most ${LIMITS.listItems}`);
        break;
      case 'table': {
        const cols = n.header?.length ?? n.rows?.[0]?.length ?? 0;
        if (!cols) p(n, '<table> needs a header row or at least one row');
        if (cols > LIMITS.columns) p(n, `<table> has ${cols} columns; at most ${LIMITS.columns}`);
        if ((n.rows?.length ?? 0) > LIMITS.rows) p(n, `<table> has ${n.rows!.length} rows; at most ${LIMITS.rows}`);
        for (const r of n.rows ?? []) if (r.length !== cols) { p(n, `every table row needs ${cols} cells`); break; }
        break;
      }
      case 'placeholder': break;
      case 'spacer': if (n.size !== undefined && ![1, 2, 3].includes(n.size)) p(n, 'spacer size must be 1, 2 or 3'); break;
    }
    if (n.kind === 'placeholder' && n.size !== undefined && !(Number.isInteger(n.size) && n.size >= 1 && n.size <= 8)) p(n, 'placeholder height must be 1-8');
    for (const c of n.children ?? []) walk(c, depth + 1);
  };
  walk(root, 1);
  if (count > LIMITS.nodes) p(root, `${count} elements; at most ${LIMITS.nodes}`);
  if (chars > LIMITS.chars) p(root, `${chars} characters of text; at most ${LIMITS.chars}`);
  return out;
}

/** A preview may be a single element; anything but a row or col is taken as a col holding it. */
export function asContainer(root: Node): Node {
  return (CONTAINERS as readonly string[]).includes(root.kind) ? root : { kind: 'col', at: root.at, children: [root] };
}

/** A short canonical form: kinds, nesting, flex and titles. Used to compare layouts. */
export function skeleton(n: Node): string {
  const attrs = [n.flex && n.flex !== 1 ? `f${n.flex}` : '', n.title ? `"${n.title.trim().toLowerCase()}"` : ''].filter(Boolean).join(',');
  const head = attrs ? `${n.kind}[${attrs}]` : n.kind;
  if (n.kind === 'list') return `${head}#${n.items?.length ?? 0}`;
  return n.children?.length ? `${head}(${n.children.map(skeleton).join(',')})` : head;
}

/** Every string in the tree, for "does the preview mention X" checks. */
export function texts(n: Node): string[] {
  return [n.title, n.text, n.label, ...(n.items ?? []), ...(n.header ?? []), ...(n.rows ?? []).flat(), ...(n.children ?? []).flatMap(texts)].filter((s): s is string => Boolean(s));
}

/**
 * Collapse wrappers that carry nothing: a row/col with one child and no title or border is replaced
 * by its child (keeping the wrapper's flex when the child has none).
 */
export function normalize(n: Node): Node {
  const children = n.children?.map(normalize);
  const self = children ? { ...n, children } : n;
  if ((self.kind === 'row' || self.kind === 'col') && children?.length === 1 && !self.title && !self.border) {
    const only = children[0]!;
    return { ...only, flex: only.flex ?? self.flex };
  }
  return self;
}
