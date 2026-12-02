import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';
import ts from 'typescript';
import type { FileGraph, FilePath, ArchtideConfig } from '../types.js';
import { loadCompilerOptions } from './compilerOptions.js';
import { createPythonResolver, extractPythonImports } from './python.js';
import { typeOnlySpecifiers } from './typeOnly.js';
import { createWorkspaceResolver, detectWorkspaces } from './workspaces.js';

const ALWAYS_EXCLUDED = ['**/node_modules/**'];
const READ_CONCURRENCY = 64;

/** Non-code imports (styles, images, data…) that are never reported as unresolved. */
const ASSET_EXTENSIONS = new Set(
  [
    'css',
    'scss',
    'sass',
    'less',
    'styl',
    'pcss',
    'svg',
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'avif',
    'ico',
    'bmp',
    'woff',
    'woff2',
    'ttf',
    'otf',
    'eot',
    'mp3',
    'mp4',
    'webm',
    'wav',
    'ogg',
    'json',
    'json5',
    'yaml',
    'yml',
    'toml',
    'txt',
    'md',
    'mdx',
    'html',
    'csv',
    'xml',
    'graphql',
    'gql',
    'wasm',
    'vue',
    'svelte',
    'astro',
  ].map((ext) => `.${ext}`),
);
/** When TS resolves to a declaration file, the analyzed source may be the matching JS file. */
const DECLARATION_TO_SOURCE: Array<[string, string[]]> = [
  ['.d.ts', ['.js', '.jsx', '.ts', '.tsx']],
  ['.d.mts', ['.mjs', '.mts']],
  ['.d.cts', ['.cjs', '.cts']],
];

/**
 * Builds the file-level import graph of a TS/JS and/or Python repo.
 * `.py` files are handled by `./python.ts` (no Python runtime); everything else goes through
 * the TypeScript path below.
 *
 * - Files come from `config.include` / `config.exclude` (node_modules is always excluded).
 * - Specifiers are extracted with `ts.preProcessFile` and resolved with `ts.resolveModuleName`
 *   using the repo's tsconfig.json / jsconfig.json when present.
 * - Imports resolving to an analyzed file become `imports` (one per distinct pair); relative or
 *   aliased specifiers that do not resolve become `unresolved`; package imports are dropped.
 * - In npm/yarn/pnpm workspaces, bare imports of a workspace package name are resolved to its
 *   source files (`./workspaces.ts`) and the packages are returned as `workspacePackages`.
 * - `imports.typeOnly: ignore` drops specifiers imported only for types (`./typeOnly.ts`).
 */
export async function parseProject(rootDir: string, config: ArchtideConfig): Promise<FileGraph> {
  const root = toPosix(path.resolve(rootDir));
  const files = await listFiles(root, config);

  const caseSensitive = ts.sys.useCaseSensitiveFileNames;
  const key = (absPath: string): string => (caseSensitive ? absPath : absPath.toLowerCase());
  const absToRel = new Map<string, FilePath>(files.map((rel) => [key(`${root}/${rel}`), rel]));

  const { options } = loadCompilerOptions(root);
  const host = createCachedHost();
  const cache = ts.createModuleResolutionCache(root, (f) => key(f), options);
  const isAliased = createAliasMatcher(options);

  const [contents, workspaces] = await Promise.all([readAll(root, files), detectWorkspaces(root)]);
  const resolvePython = createPythonResolver(files.filter(isPython));
  const resolveWorkspace =
    workspaces.length > 0 ? createWorkspaceResolver(workspaces, files) : undefined;
  const ignoreTypeOnly = config.imports?.typeOnly === 'ignore';

  const importPairs = new Set<string>();
  const imports: FileGraph['imports'] = [];
  const unresolvedPairs = new Set<string>();
  const unresolved: FileGraph['unresolved'] = [];

  const addImport = (from: FilePath, to: FilePath): void => {
    const pair = `${from}\0${to}`;
    if (to !== from && !importPairs.has(pair)) {
      importPairs.add(pair);
      imports.push({ from, to });
    }
  };
  const addUnresolved = (from: FilePath, specifier: string): void => {
    const pair = `${from}\0${specifier}`;
    if (!unresolvedPairs.has(pair)) {
      unresolvedPairs.add(pair);
      unresolved.push({ from, specifier });
    }
  };

  files.forEach((from, index) => {
    const source = contents[index] ?? '';
    if (isPython(from)) {
      for (const imp of extractPythonImports(source)) {
        const { targets, unresolved: missing } = resolvePython(from, imp);
        for (const to of targets) addImport(from, to);
        for (const specifier of missing) addUnresolved(from, specifier);
      }
      return;
    }

    const containingFile = `${root}/${from}`;
    const { importedFiles } = ts.preProcessFile(source, true, true);
    const typeOnly = ignoreTypeOnly ? typeOnlySpecifiers(source, from) : undefined;

    for (const { fileName: specifier } of importedFiles) {
      if (typeOnly?.has(specifier)) continue;
      const resolved = resolve(specifier, containingFile, options, host, cache);
      let to = resolved === undefined ? undefined : findAnalyzedFile(resolved, absToRel, key);
      // Workspace packages imported by name: TS finds nothing (no node_modules) or build output.
      if (to === undefined && resolveWorkspace !== undefined) to = resolveWorkspace(specifier);

      if (to !== undefined) {
        addImport(from, to);
        continue;
      }
      // Resolved to something outside the analyzed set (package, excluded file): not our concern.
      if (resolved !== undefined) continue;
      if (!isRelative(specifier) && !isAliased(specifier)) continue; // bare package or builtin
      if (isAsset(specifier)) continue;

      addUnresolved(from, specifier);
    }
  });

  imports.sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to));
  unresolved.sort((a, b) => compare(a.from, b.from) || compare(a.specifier, b.specifier));
  if (workspaces.length === 0) return { files, imports, unresolved };
  const workspacePackages = workspaces.map(({ name, dir }) => ({ name, dir }));
  return { files, imports, unresolved, workspacePackages };
}

async function listFiles(root: string, config: ArchtideConfig): Promise<FilePath[]> {
  const entries = await fg(config.include, {
    cwd: root,
    ignore: [...config.exclude, ...ALWAYS_EXCLUDED],
    onlyFiles: true,
    dot: false,
    followSymbolicLinks: false,
    unique: true,
  });
  return entries.map(toPosix).sort(compare);
}

async function readAll(root: string, files: FilePath[]): Promise<string[]> {
  const contents = new Array<string>(files.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < files.length) {
      const i = next++;
      contents[i] = await readFile(`${root}/${files[i]}`, 'utf8');
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, files.length) }, worker));
  return contents;
}

/** Resolves a specifier, retrying in ESM mode for NodeNext repos (CJS mode is tried first). */
function resolve(
  specifier: string,
  containingFile: string,
  options: ts.CompilerOptions,
  host: ts.ModuleResolutionHost,
  cache: ts.ModuleResolutionCache,
): string | undefined {
  const first = ts.resolveModuleName(specifier, containingFile, options, host, cache);
  let module = first.resolvedModule;
  if (module === undefined && isNodeNextLike(options)) {
    module = ts.resolveModuleName(
      specifier,
      containingFile,
      options,
      host,
      cache,
      undefined,
      ts.ModuleKind.ESNext,
    ).resolvedModule;
  }
  if (module === undefined || module.isExternalLibraryImport) return undefined;
  return toPosix(module.resolvedFileName);
}

function findAnalyzedFile(
  resolvedFile: string,
  absToRel: Map<string, FilePath>,
  key: (p: string) => string,
): FilePath | undefined {
  const direct = absToRel.get(key(resolvedFile));
  if (direct !== undefined) return direct;
  for (const [declExt, sourceExts] of DECLARATION_TO_SOURCE) {
    if (!resolvedFile.endsWith(declExt)) continue;
    const base = resolvedFile.slice(0, -declExt.length);
    for (const ext of sourceExts) {
      const match = absToRel.get(key(base + ext));
      if (match !== undefined) return match;
    }
  }
  return undefined;
}

function isNodeNextLike(options: ts.CompilerOptions): boolean {
  const kind = options.moduleResolution;
  return kind === ts.ModuleResolutionKind.Node16 || kind === ts.ModuleResolutionKind.NodeNext;
}

/** Matches specifiers covered by a `paths` pattern (e.g. `@/*`), which count as internal. */
function createAliasMatcher(options: ts.CompilerOptions): (specifier: string) => boolean {
  const patterns = Object.keys(options.paths ?? {}).map((pattern) => {
    const star = pattern.indexOf('*');
    if (star === -1) return (s: string) => s === pattern;
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    return (s: string) =>
      s.length >= prefix.length + suffix.length && s.startsWith(prefix) && s.endsWith(suffix);
  });
  return (specifier) => patterns.some((matches) => matches(specifier));
}

/** fileExists / directoryExists are hit repeatedly by resolution; cache them per run. */
function createCachedHost(): ts.ModuleResolutionHost {
  const fileCache = new Map<string, boolean>();
  const dirCache = new Map<string, boolean>();
  return {
    fileExists: (f) => memo(fileCache, f, () => ts.sys.fileExists(f)),
    directoryExists: (d) => memo(dirCache, d, () => ts.sys.directoryExists(d)),
    readFile: (f) => ts.sys.readFile(f),
    realpath: ts.sys.realpath ? (p) => ts.sys.realpath!(p) : undefined,
    getCurrentDirectory: () => ts.sys.getCurrentDirectory(),
  };
}

function memo(cache: Map<string, boolean>, k: string, compute: () => boolean): boolean {
  let value = cache.get(k);
  if (value === undefined) {
    value = compute();
    cache.set(k, value);
  }
  return value;
}

function isRelative(specifier: string): boolean {
  return (
    specifier === '.' ||
    specifier === '..' ||
    specifier.startsWith('./') ||
    specifier.startsWith('../') ||
    specifier.startsWith('/')
  );
}

function isPython(file: FilePath): boolean {
  return file.endsWith('.py');
}

function isAsset(specifier: string): boolean {
  const ext = path.posix.extname(specifier.split('?')[0] ?? specifier).toLowerCase();
  return ASSET_EXTENSIONS.has(ext);
}

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
