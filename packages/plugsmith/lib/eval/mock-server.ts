#!/usr/bin/env node
// Stdio MCP server that answers from Claude-format mock files (evals/mocks/<server>/<tool>.md,
// case mocks/ override suite mocks file by file). `type: fixed` only; `{{input.x}}` and
// `{{file:fixtures/…}}` substitutions; `expect:` guards; `error: true`. Every call is appended to
// $PLUGSMITH_MOCK_LOG as one JSON line. A guard violation is logged with `aborted`.
//
//   node mock-server.ts <server> <mocks dir> [<mocks dir> …]
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { frontmatter, type Json } from '#lib/model.ts';

type Mock = { name: string; file: string; fm: Json; body: string };

export function loadMocks(server: string, dirs: string[]): Map<string, Mock> {
  const out = new Map<string, Mock>();
  for (const d of dirs) {
    const dir = path.join(d, server);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md') && !x.startsWith('_'))) {
      const parsed = frontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
      out.set(f.replace(/\.md$/, ''), { name: f.replace(/\.md$/, ''), file: path.join(dir, f), fm: parsed.data ?? {}, body: parsed.data ? parsed.body : fs.readFileSync(path.join(dir, f), 'utf8') });
    }
  }
  return out;
}

const get = (o: Json, dotted: string) => dotted.split('.').reduce<any>((v, k) => v?.[k], o);

/** Claude's expect values: a type name, a /regex/, a literal, or a list of allowed literals. */
export function violates(expect: Json | undefined, input: Json): string | undefined {
  for (const [key, want] of Object.entries(expect ?? {})) {
    const v = get(input, key);
    const bad = (why: string) => `${key}: ${why}`;
    if (Array.isArray(want)) { if (!want.some((w) => w === v)) return bad(`${JSON.stringify(v)} not in ${JSON.stringify(want)}`); continue; }
    if (typeof want === 'string' && ['string', 'number', 'boolean', 'array', 'object'].includes(want)) {
      const t = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
      if (t !== want) return bad(`expected ${want}, got ${t}`);
      continue;
    }
    const re = typeof want === 'string' ? /^\/(.*)\/([is]*)$/s.exec(want) : null;
    if (re) { if (typeof v !== 'string' || !new RegExp(re[1]!, re[2]).test(v)) return bad(`${JSON.stringify(v)} does not match ${want}`); continue; }
    if (v !== want) return bad(`expected ${JSON.stringify(want)}, got ${JSON.stringify(v)}`);
  }
  return undefined;
}

export function render(m: Mock, input: Json): string {
  const dir = path.dirname(m.file);
  return m.body
    .replace(/\{\{file:([^}]+)\}\}/g, (_, p: string) => {
      const rel = p.replace(/\{input\.([\w.]+)\}/g, (_x: string, k: string) => String(get(input, k) ?? ''));
      const f = path.resolve(dir, rel);
      return f.startsWith(dir) && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : `(missing fixture ${rel})`;
    })
    .replace(/\{\{input\.([\w.]+)\}\}/g, (_, k: string) => { const v = get(input, k); return typeof v === 'string' ? v : JSON.stringify(v ?? ''); })
    .trim();
}

function serve(server: string, dirs: string[]) {
  const mocks = loadMocks(server, dirs);
  const toolsFile = dirs.map((d) => path.join(d, server, '_tools.json')).reverse().find((f) => fs.existsSync(f));
  const saved: Json[] = toolsFile ? (JSON.parse(fs.readFileSync(toolsFile, 'utf8')).tools ?? []) : [];
  const log = process.env.PLUGSMITH_MOCK_LOG;
  const send = (msg: Json) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    let req: Json;
    try { req = JSON.parse(line); } catch { return; }
    if (req.id === undefined) return;
    if (req.method === 'initialize') return send({ id: req.id, result: { protocolVersion: req.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: `${server}-mock`, version: '1' } } });
    if (req.method === 'ping') return send({ id: req.id, result: {} });
    if (req.method === 'tools/list') {
      const tools = [...mocks.keys()].map((name) => saved.find((t) => t.name === name) ?? { name, description: `${server} ${name} (mock)`, inputSchema: { type: 'object', additionalProperties: true } });
      return send({ id: req.id, result: { tools } });
    }
    if (req.method === 'tools/call') {
      const name = req.params?.name, input = req.params?.arguments ?? {};
      const m = mocks.get(name);
      const abort = m ? violates(m.fm.expect, input) : undefined;
      const text = !m ? `no mock for ${server}.${name}` : abort ? `aborted: ${abort}` : render(m, input);
      if (log) fs.appendFileSync(log, `${JSON.stringify({ server, tool: name, input, output: text, ...(abort ? { aborted: abort } : {}) })}\n`);
      return send({ id: req.id, result: { content: [{ type: 'text', text }], isError: !m || Boolean(abort) || m.fm.error === true } });
    }
    send({ id: req.id, error: { code: -32601, message: `method not found: ${req.method}` } });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const [server, ...dirs] = process.argv.slice(2);
  if (!server || !dirs.length) { process.stderr.write('usage: mock-server.ts <server> <mocks dir>…\n'); process.exit(2); }
  serve(server, dirs);
}
