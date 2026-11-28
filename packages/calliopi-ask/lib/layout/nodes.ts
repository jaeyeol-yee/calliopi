// The same layout as a flat JSON list: every node names its parent. No recursion in the schema, so
// any provider takes it; the tree is assembled and checked here. Fields not used by a node's type may
// be absent or null.
import { CONTAINERS, LEAVES, clean, enumText, isEnum, type Node, type Problem } from '#lib/layout/tree.ts';

export type FlatNode = {
  id: string;
  parent?: string | null;
  type: string;
  flex?: number | null; gap?: number | null; title?: string | null; border?: boolean | null;
  text?: string | null; label?: string | null; style?: string | null; align?: string | null;
  items?: string[] | null; ordered?: boolean | null;
  columns?: string[] | null; rows?: string[][] | null;
  height?: number | null;
};

const FIELDS: Record<string, string[]> = {
  row: ['flex', 'gap', 'title', 'border'], col: ['flex', 'gap', 'title', 'border'],
  text: ['flex', 'text', 'style', 'align'], list: ['flex', 'items', 'ordered', 'align'], table: ['flex', 'columns', 'rows'],
  field: ['flex', 'label', 'text'], button: ['flex', 'text', 'align'], input: ['flex', 'text'], placeholder: ['flex', 'text', 'height', 'align'],
  divider: [], spacer: ['height'],
};
const COMMON = new Set(['id', 'parent', 'type']);

export function fromNodes(input: unknown): { tree?: Node; problems: Problem[] } {
  const problems: Problem[] = [];
  const nodes = (input as { nodes?: unknown })?.nodes;
  if (!Array.isArray(nodes) || !nodes.length) return { problems: [{ at: 'nodes', message: 'nodes must be a non-empty array' }] };
  const byId = new Map<string, { raw: FlatNode; node: Node; index: number }>();
  for (const [index, raw] of (nodes as FlatNode[]).entries()) {
    const at = `nodes[${index}]`;
    const p = (message: string) => problems.push({ at, message });
    if (!raw || typeof raw !== 'object') { p('each node is an object'); continue; }
    if (typeof raw.id !== 'string' || !raw.id) { p('id must be a non-empty string'); continue; }
    if (byId.has(raw.id)) { p(`id "${raw.id}" is used twice`); continue; }
    const kinds = [...CONTAINERS, ...LEAVES] as readonly string[];
    if (!kinds.includes(raw.type)) { p(`type must be one of ${kinds.join(', ')}`); continue; }
    const allowed = FIELDS[raw.type]!;
    for (const [k, v] of Object.entries(raw)) if (v !== null && v !== undefined && !COMMON.has(k) && !allowed.includes(k)) p(`a ${raw.type} node has no ${k}${allowed.length ? `; it takes ${allowed.join(', ')}` : ''}`);
    const n: Node = { kind: raw.type as Node['kind'], at: `${at} (${raw.id})` };
    const set = <K extends 'flex' | 'gap' | 'style' | 'align'>(k: K) => {
      const v = raw[k];
      if (v === null || v === undefined) return;
      if (isEnum(k, v)) (n as any)[k] = v; else p(`${k} must be one of ${enumText(k)}`);
    };
    set('flex'); set('gap'); set('style'); set('align');
    if (typeof raw.title === 'string') n.title = clean(raw.title).trim();
    if (typeof raw.border === 'boolean') n.border = raw.border;
    if (typeof raw.ordered === 'boolean') n.ordered = raw.ordered;
    if (typeof raw.text === 'string') n.text = clean(raw.text).replace(/\s+/g, ' ').trim();
    if (typeof raw.label === 'string') n.label = clean(raw.label).trim();
    if (typeof raw.height === 'number') n.size = raw.height;
    if (Array.isArray(raw.items)) n.items = raw.items.map((s) => clean(String(s)));
    if (Array.isArray(raw.columns)) n.header = raw.columns.map((s) => clean(String(s)));
    if (Array.isArray(raw.rows)) n.rows = raw.rows.map((r) => (Array.isArray(r) ? r : []).map((s) => clean(String(s))));
    if (raw.type === 'row' || raw.type === 'col') n.children = [];
    byId.set(raw.id, { raw, node: n, index });
  }
  const roots: Node[] = [];
  for (const { raw, node, index } of byId.values()) {
    const parent = raw.parent ?? null;
    if (parent === null || parent === '') { roots.push(node); continue; }
    const up = byId.get(parent);
    if (!up) { problems.push({ at: `nodes[${index}] (${raw.id})`, message: `parent "${parent}" is not a node id` }); continue; }
    if (!up.node.children) { problems.push({ at: `nodes[${index}] (${raw.id})`, message: `parent "${parent}" is a ${up.raw.type}; only row and col nodes have children` }); continue; }
    up.node.children.push(node);
  }
  // A cycle leaves nodes unreachable from the root.
  if (roots.length !== 1) problems.push({ at: 'nodes', message: roots.length ? `${roots.length} nodes have no parent; exactly one (the outermost node) may` : 'no node without a parent; the outermost node has parent null' });
  const seen = new Set<Node>();
  const reach = (n: Node) => { if (seen.has(n)) return; seen.add(n); n.children?.forEach(reach); };
  if (roots[0]) reach(roots[0]);
  for (const { raw, node, index } of byId.values()) if (!seen.has(node) && roots.length === 1 && !roots.includes(node)) problems.push({ at: `nodes[${index}] (${raw.id})`, message: 'not reachable from the outermost node (a parent cycle?)' });
  return { tree: roots.length === 1 ? roots[0] : undefined, problems };
}
