export type FilePath = string; // relative to repo root, '/' separators
export type ModuleId = string; // e.g. "ui", "services/billing"

export interface FileGraph {
  files: FilePath[];
  imports: Array<{ from: FilePath; to: FilePath }>; // only resolved internal imports
  unresolved: Array<{ from: FilePath; specifier: string }>;
  /**
   * npm/yarn/pnpm workspace packages found by `parseProject` (sorted by `dir`); absent when the
   * repo is not a monorepo. `dir` is relative to the repo root, '/' separators.
   */
  workspacePackages?: Array<{ name: string; dir: string }>;
}

export interface ModuleEdge {
  from: ModuleId;
  to: ModuleId;
  weight: number; // number of imports
}
export interface ModuleGraph {
  modules: ModuleId[];
  edges: ModuleEdge[];
  fileToModule: Record<FilePath, ModuleId>;
}

export interface GraphDiff {
  addedEdges: ModuleEdge[];
  removedEdges: ModuleEdge[];
  newCycles: ModuleId[][]; // cycles in head that did not exist in base
  addedModules: ModuleId[];
  removedModules: ModuleId[];
}

export type Rule = { kind: 'forbid'; from: string; to: string; raw: string }; // from/to accept module globs
export interface Violation {
  rule: Rule;
  edge: ModuleEdge;
  files: Array<{ from: FilePath; to: FilePath }>;
}

export interface ArchtideConfig {
  version: 1;
  include: string[];
  exclude: string[];
  modules: { root: string; depth: number; groups: Record<ModuleId, string[]> };
  /**
   * `typeOnly: 'ignore'` drops imports whose specifiers are all type-only (`import type`,
   * `export type … from`, `import { type A }`). `loadConfig` always fills it (default
   * `'include'`); absent is treated as `'include'`.
   */
  imports?: { typeOnly: 'include' | 'ignore' };
  rules: Rule[];
  readme: { path: string; enabled: boolean };
}
