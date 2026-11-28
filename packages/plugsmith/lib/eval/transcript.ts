// One run's transcript in a client-neutral shape, with tool calls renamed to Claude Code's tool
// names and input keys, so Claude-format graders (`tool: Read`, `input_match: '"file_path"…'`) read
// every client the same way. A skill being read counts as a `Skill` call {"skill": "<plugin>:<name>"}.
import type { Json } from '#lib/model.ts';

export type Call = { tool: string; input: Json };
export type Trace = {
  last: string;
  calls: Call[];
  /** The session as JSON, one message per line (what `target: trace` sees). */
  lines: string[];
  turns: number;
  cost: number;
  error?: string;
};

const empty = (): Trace => ({ last: '', calls: [], lines: [], turns: 0, cost: 0 });

const parseLines = (text: string): Json[] => text.split('\n').flatMap((l) => {
  if (!l.trim().startsWith('{')) return [];
  try { return [JSON.parse(l)]; } catch { return []; }
});

/** Claude names for other clients' built-in tools. */
const RENAME: Record<string, string> = {
  read: 'Read', write: 'Write', edit: 'Edit', bash: 'Bash', grep: 'Grep', find: 'Glob', ls: 'LS', glob: 'Glob',
  shell: 'Bash', web_fetch: 'WebFetch', webfetch: 'WebFetch', fetch: 'WebFetch', web_search: 'WebSearch', websearch: 'WebSearch',
  delete: 'Delete', semsearch: 'Grep', strreplace: 'Edit', multiedit: 'Edit',
};
const KEYS: Record<string, Record<string, string>> = {
  Read: { path: 'file_path', file: 'file_path' }, Write: { path: 'file_path', file: 'file_path', contents: 'content' }, Edit: { path: 'file_path', file: 'file_path' },
};

export function claudeCall(tool: string, input: Json): Call {
  const name = RENAME[tool.toLowerCase()] ?? tool;
  const map = KEYS[name] ?? {};
  const renamed: Json = {};
  for (const [k, v] of Object.entries(input ?? {})) renamed[map[k] ?? k] = v;
  return { tool: name, input: renamed };
}

/** Add a Skill call before each Read (or cat) of skills/<name>/SKILL.md. */
export function withSkills(calls: Call[], plugin: string): Call[] {
  const out: Call[] = [];
  for (const c of calls) {
    const text = c.tool === 'Read' ? String(c.input.file_path ?? '') : c.tool === 'Bash' ? String(c.input.command ?? '') : '';
    const m = /skills\/([^/\s"']+)\/SKILL\.md/.exec(text);
    if (m) out.push({ tool: 'Skill', input: { skill: `${plugin}:${m[1]}` } });
    out.push(c);
  }
  return out;
}

/** pi -p --mode json */
export function parsePi(stdout: string): Trace {
  const t = empty();
  for (const e of parseLines(stdout)) {
    if (e.type === 'tool_execution_start') t.calls.push(claudeCall(e.toolName, e.args ?? {}));
    if (e.type === 'turn_end') t.turns++;
    if (e.type === 'message_end' && e.message?.role) {
      const m = e.message;
      t.lines.push(JSON.stringify({ role: m.role, content: m.content }));
      if (m.role === 'assistant') {
        t.cost += m.usage?.cost?.total ?? 0;
        const text = (m.content ?? []).filter((b: Json) => b.type === 'text').map((b: Json) => b.text).join('');
        if (text) t.last = text;
        if (m.stopReason === 'error') t.error = m.errorMessage ?? 'model error';
      }
    }
  }
  return t;
}

/** claude -p --output-format stream-json --verbose */
export function parseClaude(stdout: string): Trace {
  const t = empty();
  for (const e of parseLines(stdout)) {
    if (e.type === 'assistant' || e.type === 'user') {
      t.lines.push(JSON.stringify({ role: e.type, content: e.message?.content }));
      for (const b of e.type === 'assistant' ? e.message?.content ?? [] : []) {
        if (b.type === 'tool_use') t.calls.push({ tool: b.name, input: b.input ?? {} });
        if (b.type === 'text' && b.text) t.last = b.text;
      }
    }
    if (e.type === 'result') {
      if (typeof e.result === 'string') t.last = e.result;
      t.turns = e.num_turns ?? t.turns;
      t.cost = e.total_cost_usd ?? t.cost;
      if (e.is_error) t.error = e.subtype ?? 'error';
    }
  }
  return t;
}

/** codex exec --json: thread/turn/item events. */
export function parseCodex(stdout: string): Trace {
  const t = empty();
  for (const e of parseLines(stdout)) {
    if (e.type === 'turn.completed') t.turns++;
    if (e.type === 'turn.failed' || e.type === 'error') t.error = e.error?.message ?? e.message ?? 'error';
    if (e.type !== 'item.completed' || !e.item) continue;
    const it = e.item;
    t.lines.push(JSON.stringify(it));
    if (it.type === 'agent_message' && it.text) t.last = it.text;
    if (it.type === 'command_execution') t.calls.push({ tool: 'Bash', input: { command: it.command } });
    if (it.type === 'file_change') for (const ch of it.changes ?? []) t.calls.push({ tool: ch.kind === 'add' ? 'Write' : 'Edit', input: { file_path: ch.path } });
    if (it.type === 'mcp_tool_call') t.calls.push({ tool: `mcp__${it.server}__${it.tool}`, input: it.arguments ?? {} });
    if (it.type === 'web_search') t.calls.push({ tool: 'WebSearch', input: { query: it.query } });
  }
  return t;
}

/** cursor-agent -p --output-format stream-json */
export function parseCursor(stdout: string): Trace {
  const t = empty();
  for (const e of parseLines(stdout)) {
    if (e.type === 'assistant') {
      t.lines.push(JSON.stringify({ role: 'assistant', content: e.message?.content }));
      const text = (e.message?.content ?? []).filter((b: Json) => b.type === 'text').map((b: Json) => b.text).join('');
      if (text) t.last = text;
    }
    if (e.type === 'tool_call' && e.subtype === 'started' && e.tool_call) {
      const [key, val] = Object.entries<Json>(e.tool_call)[0] ?? [];
      if (!key) continue;
      t.lines.push(JSON.stringify({ tool_call: { [key]: val?.args } }));
      const base = key.replace(/ToolCall$/, '');
      if (base === 'mcp') t.calls.push({ tool: `mcp__${val?.args?.providerIdentifier ?? val?.args?.server}__${val?.args?.toolName ?? val?.args?.name}`, input: val?.args?.args ?? {} });
      else t.calls.push(claudeCall(base, val?.args ?? {}));
    }
    if (e.type === 'result') {
      if (typeof e.result === 'string' && e.result) t.last = e.result;
      if (e.is_error) t.error = e.subtype ?? 'error';
      t.turns++;
    }
  }
  return t;
}
