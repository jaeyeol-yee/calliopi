// Generate the reference pages from the source, before the site is built:
//   docs/reference/commands.md  every /cl-* command: what each extension registers with pi.registerCommand
//   docs/reference/tools.md     every model tool: pi.registerTool (name, description, parameter schema)
//   docs/reference/api/<pkg>.md every public export of @calliopi/core and @calliopi/ui, read with TypeScript
// The extensions are loaded with a stand-in `pi` that records what they register and ignores the rest,
// so the pages show exactly the text Pi (and the model) gets. The output is not committed (.gitignore).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(DOCS, '..');
const OUT = path.join(DOCS, 'reference');
const GENERATED = '<!-- 생성된 파일: docs/scripts/gen-reference.ts. 고치려면 소스(등록 코드, doc comment)를 고칩니다. -->';

// ---- commands and tools ---------------------------------------------------------------------------

export interface Registered {
  pkg: string;
  file: string;
  commands: { name: string; description: string }[];
  tools: { name: string; label?: string; description: string; parameters?: Schema }[];
}
export interface Schema { type?: string | string[]; description?: string; properties?: Record<string, Schema>; required?: string[]; items?: Schema; enum?: unknown[]; const?: unknown; anyOf?: Schema[]; oneOf?: Schema[]; default?: unknown; minItems?: number; maxItems?: number }

/** Extension entry files, as Pi finds them: each top-level .ts file and <dir>/index.ts of the manifest's extension dirs. */
export function extensionFiles(root = ROOT): string[] {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { pi?: { extensions?: string[] } };
  return (manifest.pi?.extensions ?? []).flatMap((dir) => {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) return [];
    return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
      if (e.isFile() && e.name.endsWith('.ts')) return [path.join(dir, e.name)];
      if (e.isDirectory() && fs.existsSync(path.join(abs, e.name, 'index.ts'))) return [path.join(dir, e.name, 'index.ts')];
      return [];
    });
  }).map((f) => f.replace(/^\.\//, ''));
}

/** Anything: callable, and every property is the same stand-in, so wiring code runs without effect. */
const inert: unknown = new Proxy(function inert() {}, {
  get: (_t, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
  apply: () => inert,
  construct: () => inert as object,
});

export async function collect(files = extensionFiles()): Promise<Registered[]> {
  const out: Registered[] = [];
  for (const file of files) {
    const entry: Registered = { pkg: file.split('/')[1]!, file, commands: [], tools: [] };
    const pi = new Proxy({}, {
      get: (_t, key) => {
        if (key === 'registerCommand') return (name: string, options: { description?: string }) => { entry.commands.push({ name, description: options?.description ?? '' }); };
        if (key === 'registerTool') return (tool: { name: string; label?: string; description?: string; parameters?: Schema }) => { entry.tools.push({ name: tool.name, label: tool.label, description: tool.description ?? '', parameters: tool.parameters }); };
        return inert;
      },
    });
    const mod = (await import(pathToFileURL(path.join(ROOT, file)).href)) as { default?: (pi: unknown) => unknown };
    await mod.default?.(pi);
    if (entry.commands.length || entry.tools.length) out.push(entry);
  }
  return out;
}

/**
 * Source text as Markdown prose: outside `code` spans, `<` `>` `{` `}` become entities, since VitePress
 * hands the page to Vue (a `<row>` would be an element, `{{ }}` an interpolation). Code spans stay as is.
 */
export function prose(s: string): string {
  return s.split(/(`[^`]*`)/).map((part) => (part.startsWith('`') && part.endsWith('`') && part.length > 1 ? part
    : part.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;'))).join('');
}
const cell = (s: string) => prose(s).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
const pkgLink = (pkg: string) => `[${pkg}](../packages/${pkg}.md)`;

/** "string", "'one' | 'many'", "Array<object>", … for a JSON schema node. */
export function schemaType(s: Schema | undefined): string {
  if (!s) return '';
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(' \\| ');
  const alts = s.anyOf ?? s.oneOf;
  if (alts) return alts.map(schemaType).join(' \\| ');
  if (s.type === 'array') return `${schemaType(s.items) || 'unknown'}[]`;
  if (Array.isArray(s.type)) return s.type.join(' \\| ');
  return s.type ?? 'unknown';
}

/** Parameter rows, nested properties as `parent.child` (arrays as `parent[].child`). */
export function parameterRows(schema: Schema | undefined, prefix = ''): string[] {
  const props = schema?.properties ?? {};
  const required = new Set(schema?.required ?? []);
  return Object.entries(props).flatMap(([name, prop]) => {
    const key = `${prefix}${name}`;
    const row = `| \`${key}\` | \`${schemaType(prop)}\` | ${required.has(name) ? '필수' : '선택'} | ${cell(prop.description ?? '')} |`;
    const nested = prop.type === 'array' ? prop.items : prop.type === 'object' ? prop : undefined;
    return [row, ...(nested?.properties ? parameterRows(nested, `${key}${prop.type === 'array' ? '[]' : ''}.`) : [])];
  });
}

export function commandsPage(registered: readonly Registered[]): string {
  const rows = registered.flatMap((r) => r.commands.map((c) => ({ ...c, pkg: r.pkg }))).sort((a, b) => a.name.localeCompare(b.name));
  return [
    GENERATED,
    '# 명령',
    '',
    `Calliopi가 Pi에 더하는 명령 ${rows.length}개입니다. 설명은 각 확장이 Pi에 등록한 그대로이며, Pi 입력창에서 \`/\`를 입력하면 같은 글이 보입니다. Pi에 원래 있는 명령은 [Pi 문서의 slash commands](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/slash-commands.md)에 있습니다.`,
    '',
    '| 명령 | 설명 | 패키지 |',
    '|---|---|---|',
    ...rows.map((c) => `| \`/${c.name}\` | ${cell(c.description)} | ${pkgLink(c.pkg)} |`),
    '',
  ].join('\n');
}

export function toolsPage(registered: readonly Registered[]): string {
  const tools = registered.flatMap((r) => r.tools.map((t) => ({ ...t, pkg: r.pkg }))).sort((a, b) => a.name.localeCompare(b.name));
  const sections = tools.flatMap((t) => {
    const rows = parameterRows(t.parameters);
    return [
      `## \`${t.name}\``,
      '',
      `패키지: ${pkgLink(t.pkg)}`,
      '',
      // The description is what the model reads: quoted as is (English, for the model).
      ...t.description.trim().split('\n').map((l) => `> ${prose(l)}`.trimEnd()),
      '',
      ...(rows.length ? ['| 인자 | 형식 | 필수 여부 | 설명 |', '|---|---|---|---|', ...rows, ''] : ['인자 없음.', '']),
    ];
  });
  return [
    GENERATED,
    '# 모델 도구',
    '',
    `모델이 대화 중에 스스로 호출하는 도구 ${tools.length}개입니다. 인용한 설명과 인자 설명은 각 확장이 등록한 그대로, **모델이 읽는 글**입니다(영어). 사용자가 쓰는 명령은 [명령](./commands.md)에 있습니다.`,
    '',
    '| 도구 | 패키지 |',
    '|---|---|',
    ...tools.map((t) => `| [\`${t.name}\`](#${t.name.toLowerCase()}) | ${pkgLink(t.pkg)} |`),
    '',
    ...sections,
  ].join('\n');
}

// ---- API ------------------------------------------------------------------------------------------

export interface ApiExport { name: string; kind: string; summary: string; signature: string }
export interface ApiModule { specifier: string; file: string; exports: ApiExport[] }

const KINDS: [ts.SymbolFlags, string][] = [
  [ts.SymbolFlags.Function, 'function'], [ts.SymbolFlags.Class, 'class'], [ts.SymbolFlags.Interface, 'interface'],
  [ts.SymbolFlags.TypeAlias, 'type'], [ts.SymbolFlags.Enum, 'enum'], [ts.SymbolFlags.Variable, 'const'],
];

/** Public exports of a workspace package, one module per entry in its package.json "exports". */
export function readApi(pkgDir: string): ApiModule[] {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, pkgDir, 'package.json'), 'utf8')) as { name: string; exports?: Record<string, string> };
  const entries = Object.entries(manifest.exports ?? {}).filter(([key, value]) => typeof value === 'string' && value.endsWith('.ts') && key !== './package.json');
  const files = entries.map(([, value]) => path.join(ROOT, pkgDir, value));
  const program = ts.createProgram(files, {
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ESNext,
    allowImportingTsExtensions: true, noEmit: true, strict: true, types: ['node'],
  });
  const checker = program.getTypeChecker();
  return entries.map(([key], i) => {
    const source = program.getSourceFile(files[i]!)!;
    const moduleSymbol = checker.getSymbolAtLocation(source);
    const symbols = moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
    const exports = symbols.map((symbol): ApiExport => {
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      const kind = KINDS.find(([flag]) => target.flags & flag)?.[1] ?? 'export';
      const summary = ts.displayPartsToString(target.getDocumentationComment(checker)).split(/\n\s*\n/)[0]!.replace(/\s+/g, ' ').trim();
      const decl = target.declarations?.[0];
      let signature = '';
      if (decl && kind === 'function') {
        const sig = checker.getSignaturesOfType(checker.getTypeOfSymbolAtLocation(target, decl), ts.SignatureKind.Call)[0];
        if (sig) signature = `${symbol.name}${checker.signatureToString(sig, undefined, ts.TypeFormatFlags.NoTruncation)}`;
      } else if (decl && kind === 'const' && symbol.name !== 'MULTIPLEXER_NAMES') {
        // That constant is still listed, but its exact UI label is not part of the reference.
        signature = `${symbol.name}: ${checker.typeToString(checker.getTypeOfSymbolAtLocation(target, decl), undefined, ts.TypeFormatFlags.NoTruncation)}`;
      }
      return { name: symbol.name, kind, summary, signature };
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { specifier: `${manifest.name}${key.slice(1)}`, file: `${pkgDir}/${entries[i]![1].replace(/^\.\//, '')}`, exports };
  });
}

const KIND_LABEL: Record<string, string> = { function: '함수', class: '클래스', interface: '인터페이스', type: '타입', enum: 'enum', const: '상수', export: '' };

export function apiPage(pkg: string, modules: readonly ApiModule[], intro: string): string {
  const total = modules.reduce((n, m) => n + m.exports.length, 0);
  return [
    GENERATED,
    `# @calliopi/${pkg}`,
    '',
    `${intro} 공개 경로 ${modules.length}개, export ${total}개입니다. 요약은 소스의 doc comment 첫 문단입니다.`,
    '',
    ...modules.flatMap((m) => [
      `## \`${m.specifier}\``,
      '',
      `소스: [\`${m.file}\`](../../../${m.file})`,
      '',
      '| 이름 | 종류 | 요약 |',
      '|---|---|---|',
      ...m.exports.map((e) => `| \`${e.name}\` | ${KIND_LABEL[e.kind] ?? e.kind} | ${cell(e.summary) || '—'} |`),
      '',
      ...(m.exports.some((e) => e.signature) ? [
        '::: details 시그니처',
        '',
        '```ts',
        ...m.exports.filter((e) => e.signature).map((e) => (e.kind === 'function' ? `function ${e.signature}` : `const ${e.signature}`)),
        '```',
        '',
        ':::',
        '',
      ] : []),
    ]),
  ].join('\n');
}

// ---- main -----------------------------------------------------------------------------------------

export async function generate(): Promise<string[]> {
  const registered = await collect();
  const pages: [string, string][] = [
    ['commands.md', commandsPage(registered)],
    ['tools.md', toolsPage(registered)],
    ['api/core.md', apiPage('core', readApi('packages/core'), '실행 기본 요소: fzf 선택, 워크플로우, 실행기 타입, PR 조회, 사용량, 멀티플렉서, 서브에이전트 기록, 세션 신호, `web_fetch` 엔진입니다. 화면(pi-tui·PTY)에 의존하지 않습니다.')],
    ['api/ui.md', apiPage('ui', readApi('packages/ui'), '화면 부품: 표, floating terminal overlay와 그 세션, 터미널 입력입니다.')],
  ];
  for (const [file, text] of pages) {
    fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
    fs.writeFileSync(path.join(OUT, file), text);
  }
  return pages.map(([file]) => `docs/reference/${file}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const written = await generate();
  console.log(`reference: ${written.join(', ')}`);
  process.exit(0); // extensions may leave timers or watchers behind
}
