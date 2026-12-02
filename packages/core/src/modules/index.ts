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
 * Groups files into modules and aggregates file imports into weighted module edges.
 * Precedence: `modules.groups` (declaration order, first match wins), then the first
 * `modules.depth` folder segments below the root; anything else is `(root)`.
 */
export function buildModuleGraph(files: FileGraph, config: ArchtideConfig): ModuleGraph {
  const { depth, groups } = config.modules;
  const root = resolveRoot(config.modules.root, files.files);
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
    for (const [id, isMatch] of groupMatchers) {
      if (isMatch(file)) return id;
    }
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
