// A small XML subset for preview layouts: elements, attributes (single or double quotes), text and
// the five predefined entities. No DTD, no other entities, no processing instructions, no CDATA, so
// none of XML's external-entity problems. Errors carry line:column.
import { clean, enumText, isEnum, type Node, type Problem } from '#lib/layout/tree.ts';

type El = { tag: string; attrs: Map<string, string>; children: (El | string)[]; line: number; col: number };

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

class XmlError extends Error {
  readonly at: string;
  constructor(at: string, message: string) { super(message); this.at = at; }
}

/** Parse to elements. Throws XmlError. */
export function parseXml(src: string): El {
  let i = 0;
  const pos = (k = i) => { const before = src.slice(0, k); const line = before.split('\n').length; return { line, col: k - before.lastIndexOf('\n') }; };
  const at = (k = i) => { const p = pos(k); return `line ${p.line}:${p.col}`; };
  const fail = (message: string, k = i): never => { throw new XmlError(at(k), message); };
  const decode = (s: string, k: number) => s.replace(/&([a-z]+|#\d+|#x[0-9a-f]+);|&/gi, (m, name: string | undefined) => {
    if (!name) fail('a bare "&" must be written &amp;', k);
    if (name![0] === '#') { const cp = name![1] === 'x' || name![1] === 'X' ? parseInt(name!.slice(2), 16) : parseInt(name!.slice(1), 10); return String.fromCodePoint(cp); }
    if (!(name! in ENTITIES)) fail(`unknown entity &${name};`, k);
    return ENTITIES[name!]!;
  });
  const ws = () => { while (i < src.length && /\s/.test(src[i]!)) i++; };
  const name = () => { const m = /^[A-Za-z][\w-]*/.exec(src.slice(i)); if (!m) fail('expected a tag or attribute name'); i += m![0].length; return m![0]; };
  const comment = () => { if (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i); if (e < 0) fail('comment is not closed'); i = e + 3; return true; } return false; };
  const element = (): El => {
    const start = i; const p = pos();
    if (src[i] !== '<') fail('expected "<"');
    i++;
    if (src[i] === '!' || src[i] === '?') fail('declarations, DTDs and processing instructions are not allowed');
    const tag = name();
    const attrs = new Map<string, string>();
    for (;;) {
      ws();
      if (src.startsWith('/>', i)) { i += 2; return { tag, attrs, children: [], line: p.line, col: p.col }; }
      if (src[i] === '>') { i++; break; }
      if (i >= src.length) fail(`<${tag}> is not closed`, start);
      const a = name(); ws();
      if (src[i] !== '=') fail(`attribute ${a} needs ="value"`);
      i++; ws();
      const q = src[i];
      if (q !== '"' && q !== "'") fail(`the value of ${a} must be in quotes`);
      const e = src.indexOf(q!, i + 1);
      if (e < 0) fail(`the value of ${a} is not closed`);
      if (attrs.has(a)) fail(`attribute ${a} appears twice`);
      attrs.set(a, decode(src.slice(i + 1, e), i));
      i = e + 1;
    }
    const children: (El | string)[] = [];
    for (;;) {
      if (i >= src.length) fail(`<${tag}> is not closed`, start);
      if (comment()) continue;
      if (src.startsWith('</', i)) {
        const closeAt = i;
        i += 2; const close = name(); ws();
        if (close !== tag) fail(`</${close}> closes <${tag}> (opened at line ${p.line}:${p.col})`, closeAt);
        if (src[i] !== '>') fail('expected ">"');
        i++;
        return { tag, attrs, children, line: p.line, col: p.col };
      }
      if (src[i] === '<') { children.push(element()); continue; }
      const e = src.indexOf('<', i);
      const end = e < 0 ? src.length : e;
      children.push(decode(src.slice(i, end), i));
      i = end;
    }
  };
  ws(); while (comment()) ws();
  const root = element();
  ws(); while (comment()) ws();
  if (i < src.length) fail('only one outermost element is allowed; wrap them in <row> or <col>');
  return root;
}

const ATTRS: Record<string, string[]> = {
  row: ['flex', 'gap', 'title', 'border'], col: ['flex', 'gap', 'title', 'border'],
  text: ['flex', 'style', 'align'], list: ['flex', 'ordered', 'align'], table: ['flex'], field: ['flex', 'label'],
  button: ['flex', 'align'], input: ['flex'], placeholder: ['flex', 'height', 'align'], divider: [], spacer: ['size'],
};

const textOf = (e: El) => e.children.filter((c): c is string => typeof c === 'string').join('').replace(/\s+/g, ' ').trim();
const elems = (e: El) => e.children.filter((c): c is El => typeof c !== 'string');

/** Parse and convert to the layout tree, collecting every problem rather than stopping at the first. */
export function fromXml(src: string): { tree?: Node; problems: Problem[] } {
  let root: El;
  try { root = parseXml(src); } catch (e) {
    if (e instanceof XmlError) return { problems: [{ at: e.at, message: e.message }] };
    throw e;
  }
  const problems: Problem[] = [];
  const conv = (e: El): Node | undefined => {
    const at = `line ${e.line}:${e.col}`;
    const p = (message: string) => problems.push({ at, message });
    const allowed = ATTRS[e.tag];
    if (!allowed) { p(`unknown element <${e.tag}>; use ${Object.keys(ATTRS).map((t) => `<${t}>`).join(', ')}`); return undefined; }
    for (const a of e.attrs.keys()) if (!allowed.includes(a)) p(`<${e.tag}> has no attribute ${a}${allowed.length ? `; it takes ${allowed.join(', ')}` : ''}`);
    const n: Node = { kind: e.tag as Node['kind'], at };
    const num = (a: string) => { const v = e.attrs.get(a); return v === undefined ? undefined : Number(v.trim()); };
    const flex = num('flex');
    if (flex !== undefined) { if (isEnum('flex', flex)) n.flex = flex; else p(`flex must be one of ${enumText('flex')}`); }
    const gap = num('gap');
    if (gap !== undefined) { if (isEnum('gap', gap)) n.gap = gap; else p(`gap must be one of ${enumText('gap')}`); }
    const style = e.attrs.get('style');
    if (style !== undefined) { if (isEnum('style', style)) n.style = style; else p(`style must be one of ${enumText('style')}`); }
    const align = e.attrs.get('align');
    if (align !== undefined) { if (isEnum('align', align)) n.align = align; else p(`align must be one of ${enumText('align')}`); }
    const bool = (a: string) => { const v = e.attrs.get(a); if (v === undefined) return undefined; if (v === 'true' || v === 'false') return v === 'true'; p(`${a} must be true or false`); return undefined; };
    if (e.attrs.has('title')) n.title = clean(e.attrs.get('title')!).trim();
    const border = bool('border'); if (border !== undefined) n.border = border;
    const ordered = bool('ordered'); if (ordered !== undefined) n.ordered = ordered;
    const size = num(e.tag === 'placeholder' ? 'height' : 'size'); if (size !== undefined) n.size = size;
    const kids = elems(e);
    const leafOnly = (what: string) => { if (kids.length) p(`<${e.tag}> holds ${what}, not elements`); };
    switch (e.tag) {
      case 'row': case 'col': {
        if (textOf(e)) p(`<${e.tag}> holds elements; put text in <text>`);
        n.children = kids.map(conv).filter((x): x is Node => Boolean(x));
        break;
      }
      case 'text': case 'button': case 'input': case 'placeholder': leafOnly('text'); n.text = clean(textOf(e)); break;
      case 'field': leafOnly('its value as text'); n.label = clean(e.attrs.get('label') ?? '').trim(); n.text = clean(textOf(e)); break;
      case 'divider': case 'spacer': if (kids.length || textOf(e)) p(`<${e.tag}/> is empty`); break;
      case 'list': {
        if (textOf(e)) p('<list> holds <item> elements');
        for (const k of kids) if (k.tag !== 'item') problems.push({ at: `line ${k.line}:${k.col}`, message: `<list> holds <item>, not <${k.tag}>` });
        n.items = kids.filter((k) => k.tag === 'item').map((k) => clean(textOf(k)));
        break;
      }
      case 'table': {
        const rows = kids.filter((k) => k.tag === 'tr');
        for (const k of kids) if (k.tag !== 'tr') problems.push({ at: `line ${k.line}:${k.col}`, message: `<table> holds <tr>, not <${k.tag}>` });
        const cells = rows.map((r) => elems(r));
        for (const r of cells) for (const c of r) if (c.tag !== 'th' && c.tag !== 'td') problems.push({ at: `line ${c.line}:${c.col}`, message: `<tr> holds <th> or <td>, not <${c.tag}>` });
        const isHeader = cells[0]?.length && cells[0].every((c) => c.tag === 'th');
        if (isHeader) n.header = cells[0]!.map((c) => clean(textOf(c)));
        n.rows = cells.slice(isHeader ? 1 : 0).map((r) => r.map((c) => clean(textOf(c))));
        break;
      }
    }
    return n;
  };
  const tree = conv(root);
  return { tree, problems };
}
