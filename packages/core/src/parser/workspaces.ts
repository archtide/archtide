import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';
import { parse as parseYaml } from 'yaml';
import type { FilePath } from '../types.js';

/** A workspace package of the analyzed repo, with the `package.json` fields used to resolve it. */
export interface WorkspaceManifest {
  /** `package.json` `name` ('' when missing: the package still forms a module). */
  name: string;
  /**
   * Folder relative to the repo root, '/' separators. `'.'` is the repo root itself, listed only
   * when the workspace patterns declare `.` (e.g. Hono's pnpm `packages: ['.', 'adapters/*']`).
   */
  dir: string;
  exports?: unknown;
  source?: string;
  module?: string;
  main?: string;
  types?: string;
  typings?: string;
}

const MANIFEST_ENTRY_FIELDS = ['source', 'module', 'main', 'types', 'typings'] as const;

/**
 * Detects npm/yarn/pnpm workspaces at `root` ('/' separators): root `package.json` `workspaces`
 * (array or `{ packages: [] }`), else `pnpm-workspace.yaml` `packages:`, else `lerna.json`
 * `packages`. Returns the packages sorted by `dir`; `[]` when the repo is not a monorepo.
 * The repo root itself is a package (dir `'.'`) only when a pattern is literally `.` / `./`
 * and at least one other package exists (a root-only workspace is not a monorepo).
 * Never throws on malformed manifests.
 */
export async function detectWorkspaces(root: string): Promise<WorkspaceManifest[]> {
  const rootPkg = await readJson(`${root}/package.json`);
  const patterns = await readWorkspacePatterns(root, rootPkg);
  if (patterns.length === 0) return [];

  const include: string[] = [];
  const ignore: string[] = ['**/node_modules/**'];
  let rootListed = false;
  for (const raw of patterns) {
    const negated = raw.startsWith('!');
    const glob = normalizeDir(negated ? raw.slice(1) : raw);
    if (glob === '') {
      if (!negated) rootListed = true;
      continue;
    }
    (negated ? ignore : include).push(`${glob}/package.json`);
  }
  if (include.length === 0) return [];

  const manifests = await fg(include, {
    cwd: root,
    ignore,
    onlyFiles: true,
    dot: false,
    followSymbolicLinks: false,
    unique: true,
  });

  const packages = await Promise.all(
    manifests.map(async (manifestPath) => {
      const dir = path.posix.dirname(manifestPath.replace(/\\/g, '/'));
      if (dir === '.' || dir === '') return undefined;
      const json = await readJson(`${root}/${manifestPath}`);
      return toManifest(dir, json);
    }),
  );
  const found = packages.filter((p): p is WorkspaceManifest => p !== undefined);
  if (found.length === 0) return [];
  if (rootListed) {
    const rootManifest = toManifest('.', rootPkg);
    if (rootManifest !== undefined) found.push(rootManifest);
  }
  return found.sort((a, b) => compare(a.dir, b.dir));
}

async function readWorkspacePatterns(root: string, pkg: unknown): Promise<string[]> {
  if (isRecord(pkg)) {
    const ws = pkg.workspaces;
    const list = Array.isArray(ws) ? ws : isRecord(ws) ? ws.packages : undefined;
    const patterns = stringList(list);
    if (patterns.length > 0) return patterns;
  }
  const pnpm = await readText(`${root}/pnpm-workspace.yaml`);
  if (pnpm !== undefined) {
    try {
      const doc: unknown = parseYaml(pnpm);
      const patterns = isRecord(doc) ? stringList(doc.packages) : [];
      if (patterns.length > 0) return patterns;
    } catch {
      // Malformed YAML: treat the repo as a single package.
    }
  }
  const lerna = await readJson(`${root}/lerna.json`);
  return isRecord(lerna) ? stringList(lerna.packages) : [];
}

function toManifest(dir: string, json: unknown): WorkspaceManifest | undefined {
  if (json === undefined) return undefined;
  const record = isRecord(json) ? json : {};
  const manifest: WorkspaceManifest = {
    name: typeof record.name === 'string' ? record.name : '',
    dir,
  };
  if (record.exports !== undefined && record.exports !== null) manifest.exports = record.exports;
  for (const field of MANIFEST_ENTRY_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value !== '') manifest[field] = value;
  }
  return manifest;
}

/** Folders where build output usually lives; mapped back to `src/` (or the package root). */
const OUTPUT_DIRS = new Set(['dist', 'lib', 'build', 'out', 'esm', 'cjs', 'es', 'mjs', 'types']);
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const STRIPPED_EXTENSIONS = [
  '.d.ts',
  '.d.mts',
  '.d.cts',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
];
/** Export conditions tried first; other conditions follow in declaration order. */
const CONDITION_ORDER = ['source', 'import', 'module', 'default', 'require', 'node', 'types'];

/**
 * Returns a resolver from a bare specifier (`name` or `name/subpath`) to an analyzed file of a
 * workspace package, or `undefined`. Pure: works only on the manifests and the analyzed files.
 *
 * Order: `exports` (`.` or the subpath, incl. `*` patterns), then for the package root
 * `source`/`module`/`main`/`types`/`typings`, then `src/index.*` and `index.*` (subpaths:
 * `<subpath>` and `src/<subpath>`). Targets in output folders (`dist/`, `lib/`, …) that are not
 * analyzed are mapped back to `src/`.
 */
export function createWorkspaceResolver(
  packages: readonly WorkspaceManifest[],
  files: readonly FilePath[],
): (specifier: string) => FilePath | undefined {
  const byName = new Map<string, WorkspaceManifest>();
  for (const p of packages) if (p.name !== '' && !byName.has(p.name)) byName.set(p.name, p);
  const fileSet = new Set(files);
  const cache = new Map<string, FilePath | undefined>();

  const probe = (base: string): FilePath | undefined => {
    if (fileSet.has(base)) return base;
    const stem = stripExtension(base);
    for (const ext of SOURCE_EXTENSIONS) {
      if (fileSet.has(stem + ext)) return stem + ext;
    }
    for (const ext of SOURCE_EXTENSIONS) {
      const index = joinPath(stem, `index${ext}`);
      if (fileSet.has(index)) return index;
    }
    return undefined;
  };

  const mapTarget = (pkg: WorkspaceManifest, target: string): FilePath | undefined => {
    const rel = path.posix.normalize(target.replace(/\\/g, '/').replace(/^(\.\/)+/, ''));
    if (rel === '..' || rel.startsWith('../') || path.posix.isAbsolute(rel)) return undefined;
    const direct = probe(joinPath(pkg.dir, rel));
    if (direct !== undefined) return direct;

    let tail = rel.split('/');
    while (tail.length > 1 && OUTPUT_DIRS.has(tail[0] ?? '')) {
      tail = tail.slice(1);
      const rest = tail.join('/');
      const hit = probe(joinPath(pkg.dir, `src/${rest}`)) ?? probe(joinPath(pkg.dir, rest));
      if (hit !== undefined) return hit;
    }
    return undefined;
  };

  const resolveUncached = (specifier: string): FilePath | undefined => {
    const parsed = splitSpecifier(specifier);
    if (parsed === undefined) return undefined;
    const pkg = byName.get(parsed.name);
    if (pkg === undefined) return undefined;

    const candidates: string[] = [];
    if (pkg.exports !== undefined) candidates.push(...exportTargets(pkg.exports, parsed.subpath));
    if (parsed.subpath === '.') {
      for (const field of MANIFEST_ENTRY_FIELDS) {
        const value = pkg[field];
        if (value !== undefined) candidates.push(value);
      }
      candidates.push('src/index', 'index');
    } else {
      const rest = parsed.subpath.slice(2);
      candidates.push(rest, `src/${rest}`);
    }

    for (const candidate of candidates) {
      const hit = mapTarget(pkg, candidate);
      if (hit !== undefined) return hit;
    }
    return undefined;
  };

  return (specifier) => {
    if (cache.has(specifier)) return cache.get(specifier);
    const result = resolveUncached(specifier);
    cache.set(specifier, result);
    return result;
  };
}

/** `@scope/name/sub/path` → `{ name: '@scope/name', subpath: './sub/path' }`. */
function splitSpecifier(specifier: string): { name: string; subpath: string } | undefined {
  if (specifier === '' || specifier.startsWith('.') || specifier.startsWith('/')) return undefined;
  const parts = specifier.split('/');
  const nameLength = specifier.startsWith('@') ? 2 : 1;
  if (parts.length < nameLength) return undefined;
  const name = parts.slice(0, nameLength).join('/');
  const rest = parts.slice(nameLength).join('/');
  return { name, subpath: rest === '' ? '.' : `./${rest}` };
}

/** Candidate targets of `exports` for `subpath`, in preference order. */
function exportTargets(exportsField: unknown, subpath: string): string[] {
  const map: Record<string, unknown> =
    isRecord(exportsField) && Object.keys(exportsField).some((k) => k.startsWith('.'))
      ? exportsField
      : { '.': exportsField };

  if (Object.prototype.hasOwnProperty.call(map, subpath)) {
    return conditionTargets(map[subpath], undefined);
  }
  // Subpath patterns: the longest matching prefix wins, as in Node.
  let best: { key: string; captured: string } | undefined;
  for (const key of Object.keys(map)) {
    const star = key.indexOf('*');
    if (star === -1) continue;
    const prefix = key.slice(0, star);
    const suffix = key.slice(star + 1);
    if (
      subpath.length >= prefix.length + suffix.length &&
      subpath.startsWith(prefix) &&
      subpath.endsWith(suffix) &&
      (best === undefined || prefix.length > best.key.indexOf('*'))
    ) {
      best = { key, captured: subpath.slice(prefix.length, subpath.length - suffix.length) };
    }
  }
  return best === undefined ? [] : conditionTargets(map[best.key], best.captured);
}

function conditionTargets(value: unknown, captured: string | undefined): string[] {
  if (typeof value === 'string') {
    return [captured === undefined ? value : value.split('*').join(captured)];
  }
  if (Array.isArray(value)) return value.flatMap((v) => conditionTargets(v, captured));
  if (!isRecord(value)) return [];
  const keys = Object.keys(value);
  const ordered = [
    ...CONDITION_ORDER.filter((k) => keys.includes(k)),
    ...keys.filter((k) => !CONDITION_ORDER.includes(k)),
  ];
  return ordered.flatMap((k) => conditionTargets(value[k], captured));
}

/** Joins repo-relative paths where `'.'` / `''` mean the repo root (`'.'` + `'.'` → `''`). */
function joinPath(dir: string, rel: string): string {
  const head = dir === '.' ? '' : dir;
  const tail = rel === '.' ? '' : rel;
  return head === '' ? tail : tail === '' ? head : `${head}/${tail}`;
}

function stripExtension(file: string): string {
  for (const ext of STRIPPED_EXTENSIONS) {
    if (file.endsWith(ext)) return file.slice(0, -ext.length);
  }
  return file;
}

function normalizeDir(glob: string): string {
  const trimmed = glob
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/+$/, '');
  return trimmed === '.' ? '' : trimmed;
}

async function readText(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return undefined;
  }
}

async function readJson(file: string): Promise<unknown> {
  const text = await readText(file);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    : [];
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
