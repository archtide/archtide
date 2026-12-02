import picomatch from 'picomatch';
import type {
  FileGraph,
  FilePath,
  ArchtideConfig,
  ModuleEdge,
  ModuleGraph,
  ModuleId,
} from '../types.js';

/** Module for files directly in the root folder or outside it. */
export const ROOT_MODULE: ModuleId = '(root)';

/** Code-unit comparison: stable across locales and Node versions (unlike localeCompare). */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Resolves `modules.root`: `"auto"` → `"src"` if any file is under `src/`, else `"."`. */
export function resolveRoot(root: string, files: readonly FilePath[]): string {
  if (root !== 'auto') return root;
  return files.some((f) => f.startsWith('src/')) ? 'src' : '.';
}

/**
 * True when the module layout defaults to one module per workspace package: the file graph has
 * workspace packages and the config keeps the module defaults (`root: auto`, `depth: 1`, no
 * `groups`). Any explicit `root`, `depth` or `groups` wins.
 */
export function usesWorkspaceModules(config: ArchtideConfig, files: FileGraph): boolean {
  const { root, depth, groups } = config.modules;
  return (
    root === 'auto' &&
    depth === 1 &&
    Object.keys(groups).length === 0 &&
    (files.workspacePackages?.length ?? 0) > 0
  );
}

/**
 * Groups files into modules and aggregates file imports into weighted module edges.
 * Precedence: `modules.groups` (declaration order, first match wins), then the first
 * `modules.depth` folder segments below the root; anything else is `(root)`.
 * Monorepos with default module settings (see {@link usesWorkspaceModules}) get one module per
 * workspace package instead (id = package folder; innermost package wins; others `(root)`).
 * When the repo root itself is a workspace package (dir `'.'`), its files (those outside every
 * deeper package) keep the folder rule: `auto` root resolved from those files only, `depth` 1.
 * If such a folder module id equals a package id (folder `src/router` vs package `router`), the
 * folder module is prefixed with the root (`src/router`) so the two never merge.
 */
export function buildModuleGraph(files: FileGraph, config: ArchtideConfig): ModuleGraph {
  const { depth, groups } = config.modules;
  const workspaceMode = usesWorkspaceModules(config, files);
  // Longest dir first, so a nested package wins over its parent.
  const packageDirs = workspaceMode
    ? (files.workspacePackages ?? [])
        .map((p) => p.dir)
        .filter((dir) => dir !== '.' && dir !== '')
        .sort((a, b) => b.length - a.length || compare(a, b))
    : undefined;
  const packageOf = (file: FilePath): ModuleId | undefined =>
    packageDirs?.find((dir) => file.startsWith(`${dir}/`));
  const rootIsPackage =
    workspaceMode && (files.workspacePackages ?? []).some((p) => p.dir === '.' || p.dir === '');
  const packageIds = new Set(packageDirs);

  const root = resolveRoot(
    config.modules.root,
    rootIsPackage ? files.files.filter((f) => packageOf(f) === undefined) : files.files,
  );
  const rootPrefix = root === '.' ? '' : `${root}/`;

  const groupMatchers = Object.entries(groups).map(
    ([id, globs]) => [id, picomatch(globs, { dot: true })] as const,
  );

  const cache = new Map<FilePath, ModuleId>();
  const moduleOf = (file: FilePath): ModuleId => {
    let id = cache.get(file);
    if (id !== undefined) return id;
    id = computeModule(file);
    cache.set(file, id);
    return id;
  };

  function computeModule(file: FilePath): ModuleId {
    if (packageDirs !== undefined) {
      const pkg = packageOf(file);
      if (pkg !== undefined) return pkg;
      if (!rootIsPackage) return ROOT_MODULE;
      const id = folderModule(file);
      return packageIds.has(id) ? `${rootPrefix}${id}` : id;
    }
    for (const [id, isMatch] of groupMatchers) {
      if (isMatch(file)) return id;
    }
    return folderModule(file);
  }

  function folderModule(file: FilePath): ModuleId {
    if (!file.startsWith(rootPrefix)) return ROOT_MODULE;
    const folders = file.slice(rootPrefix.length).split('/').slice(0, -1);
    if (folders.length === 0) return ROOT_MODULE;
    return folders.slice(0, depth).join('/');
  }

  // Import endpoints are files too: include them so every edge points at a listed module.
  const allFiles = new Set(files.files);
  for (const { from, to } of files.imports) allFiles.add(from).add(to);

  const fileToModule: Record<FilePath, ModuleId> = {};
  for (const file of [...allFiles].sort(compare)) {
    fileToModule[file] = moduleOf(file);
  }

  const weights = new Map<string, ModuleEdge>();
  for (const { from, to } of files.imports) {
    const a = moduleOf(from);
    const b = moduleOf(to);
    if (a === b) continue;
    const key = `${a}\u0000${b}`;
    const edge = weights.get(key);
    if (edge) edge.weight++;
    else weights.set(key, { from: a, to: b, weight: 1 });
  }

  const modules = [...new Set(Object.values(fileToModule))].sort(compare);
  const edges = [...weights.values()].sort(
    (x, y) => compare(x.from, y.from) || compare(x.to, y.to),
  );

  return { modules, edges, fileToModule };
}
