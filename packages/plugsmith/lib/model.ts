// One plugin directory read into one structure: the portable Agent Plugins core, each client's
// manifest, and the components found. Reading never throws; parse failures are kept as `error`.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { Client } from '#lib/clients/detect.ts';

export type Json = Record<string, any>;

/** A JSON file: absent, unreadable/invalid, or parsed. */
export type JsonFile = { file: string; exists: boolean; data?: Json; error?: string };

export type Skill = {
  /** Directory name under the skills root. */
  dir: string;
  /** SKILL.md path. */
  file: string;
  frontmatter?: Json;
  body: string;
  error?: string;
  /** Which root found it (relative to the plugin). */
  root: string;
};

export type Plugin = {
  root: string;
  /** Root plugin.json (Agent Plugins). */
  core: JsonFile;
  claude: JsonFile;
  codex: JsonFile;
  cursor: JsonFile;
  /** package.json; Pi reads its `pi` key. */
  pkg: JsonFile;
  mcp: JsonFile;
  claudeMcp: JsonFile;
  hooks: JsonFile;
  skills: Skill[];
  /** Files under conventional component directories, relative to root. */
  files: { commands: string[]; agents: string[]; rules: string[]; piExtensions: string[]; prompts: string[]; themes: string[] };
};

export function readJson(file: string): JsonFile {
  if (!fs.existsSync(file)) return { file, exists: false };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { file, exists: true, error: 'top level is not a JSON object' };
    return { file, exists: true, data };
  } catch (e) {
    return { file, exists: true, error: (e as Error).message };
  }
}

/** Split `---` YAML frontmatter from a Markdown body. */
export function frontmatter(text: string): { data?: Json; body: string; error?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { body: text, error: 'no YAML frontmatter' };
  try {
    const data = YAML.parse(m[1]!) ?? {};
    if (typeof data !== 'object' || Array.isArray(data)) return { body: text.slice(m[0].length), error: 'frontmatter is not a mapping' };
    return { data, body: text.slice(m[0].length) };
  } catch (e) {
    return { body: text.slice(m[0].length), error: `frontmatter: ${(e as Error).message.split('\n')[0]}` };
  }
}

const listFiles = (root: string, dir: string, ext: RegExp): string[] => {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return [];
  return fs.readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isFile() && ext.test(e.name))
    .map((e) => path.posix.join(dir, e.name)).sort();
};

/** Immediate child directories of `skillsRoot` that hold a SKILL.md (Agent Plugins §7.1: no recursion). */
export function readSkills(root: string, skillsRoot = 'skills'): Skill[] {
  const abs = path.join(root, skillsRoot);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return [];
  return fs.readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(abs, e.name, 'SKILL.md')))
    .map((e) => {
      const file = path.join(abs, e.name, 'SKILL.md');
      const fm = frontmatter(fs.readFileSync(file, 'utf8'));
      return { dir: e.name, file, frontmatter: fm.data, body: fm.body, error: fm.error, root: skillsRoot };
    })
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

export function readPlugin(root: string): Plugin {
  root = path.resolve(root);
  const j = (rel: string) => readJson(path.join(root, rel));
  const pkg = j('package.json');
  const pi = pkg.data?.pi as Json | undefined;
  const piExtensions = Array.isArray(pi?.extensions) ? [] : listFiles(root, 'extensions', /\.(ts|js|mjs)$/);
  return {
    root,
    core: j('plugin.json'),
    claude: j('.claude-plugin/plugin.json'),
    codex: j('.codex-plugin/plugin.json'),
    cursor: j('.cursor-plugin/plugin.json'),
    pkg,
    mcp: j('mcp.json'),
    claudeMcp: j('.mcp.json'),
    hooks: j('hooks.json'),
    skills: readSkills(root),
    files: {
      commands: listFiles(root, 'commands', /\.(md|mdc|markdown|txt)$/),
      agents: listFiles(root, 'agents', /\.(md|mdc|markdown)$/),
      rules: listFiles(root, 'rules', /\.(md|mdc|markdown)$/),
      piExtensions,
      prompts: listFiles(root, 'prompts', /\.md$/),
      themes: listFiles(root, 'themes', /\.json$/),
    },
  };
}

/** Clients this plugin declares a manifest for. Root plugin.json serves Codex and Cursor. */
export function targets(p: Plugin): Client[] {
  const out: Client[] = [];
  if (p.pkg.data && (p.pkg.data.pi || (p.pkg.data.keywords ?? []).includes?.('pi-package'))) out.push('pi');
  if (p.claude.exists) out.push('claude');
  if (p.core.exists || p.codex.exists) out.push('codex');
  if (p.core.exists || p.cursor.exists) out.push('cursor');
  return out;
}

/** The plugin's identity in each client: the name that client installs, enables and compares. */
export function nameFor(p: Plugin, client: Client): string | undefined {
  switch (client) {
    case 'pi': return p.pkg.data?.name;
    case 'claude': return p.claude.data?.name ?? path.basename(p.root);
    case 'codex': return p.core.data?.name ?? p.codex.data?.name;
    case 'cursor': return p.cursor.data?.name ?? p.core.data?.name;
  }
}

export function versionFor(p: Plugin, client: Client): string | undefined {
  switch (client) {
    case 'pi': return p.pkg.data?.version;
    case 'claude': return p.claude.data?.version;
    case 'codex': return p.core.data?.version ?? p.codex.data?.version;
    case 'cursor': return p.cursor.data?.version ?? p.core.data?.version;
  }
}
