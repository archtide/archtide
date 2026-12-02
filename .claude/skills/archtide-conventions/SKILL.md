---
name: archtide-conventions
description: Stack, monorepo layout, engine type contract, archtide.yml format and definition of done for the Archtide project. Use before writing or reviewing any project code.
---

# Archtide conventions

## Language
Everything in English: code, identifiers, comments, docs, commit messages, reports.

## Stack
- Node LTS (≥ 20), strict TypeScript (`"strict": true`, ESM, `"module": "NodeNext"`).
- npm workspaces. Tests with **vitest**. Lint with eslint + typescript-eslint. Formatting with prettier.
- TypeScript pinned to `~6.0.x` (TS 7 is the native port: it breaks typescript-eslint and the compiler API the parser uses). Do not bump it.
- Parser: the `typescript` package (`ts.preProcessFile` to extract imports, `ts.resolveModuleName` with the analyzed repo's `tsconfig.json` to resolve `paths`/aliases). No extra heavy parsers.
- YAML: `yaml`. Config validation: `zod`. Globs: `fast-glob` + `picomatch`.
- Action: `@actions/core`, `@actions/github`, bundled into a single `packages/action/dist/index.js` with `@vercel/ncc`.

## Layout
```
/
├─ action.yml                 # points to packages/action/dist/index.js
├─ packages/
│  ├─ core/                   # @archtide/core — pure logic, no GitHub I/O
│  │  ├─ src/parser/          # FileGraph from source code
│  │  ├─ src/config/          # load + validate archtide.yml
│  │  ├─ src/modules/         # FileGraph → ModuleGraph
│  │  ├─ src/analysis/        # diff, cycles
│  │  ├─ src/rules/           # rule evaluation
│  │  ├─ src/render/          # Mermaid, README, PR comment
│  │  ├─ src/index.ts         # public API (re-exports only)
│  │  └─ test/                # unit tests next to modules (*.test.ts) + test/e2e
│  └─ action/                 # GitHub wrapper (the only place using @actions/*)
├─ fixtures/                  # sample repos for e2e
├─ apps/landing/              # static landing page
└─ docs/                      # research, marketing, qa
```

## Type contract (do not change without going through the orchestrator)
```ts
// packages/core/src/types.ts
export type FilePath = string;        // relative to root, '/' separators
export type ModuleId = string;        // e.g. "ui", "services/billing"

export interface FileGraph {
  files: FilePath[];
  imports: Array<{ from: FilePath; to: FilePath }>;   // resolved internal imports only
  unresolved: Array<{ from: FilePath; specifier: string }>;
}

export interface ModuleEdge { from: ModuleId; to: ModuleId; weight: number } // weight = number of imports
export interface ModuleGraph {
  modules: ModuleId[];
  edges: ModuleEdge[];
  fileToModule: Record<FilePath, ModuleId>;
}

export interface GraphDiff {
  addedEdges: ModuleEdge[];
  removedEdges: ModuleEdge[];
  newCycles: ModuleId[][];       // cycles in head that did not exist in base
  addedModules: ModuleId[];
  removedModules: ModuleId[];
}

export type Rule = { kind: 'forbid'; from: string; to: string; raw: string }; // from/to accept module globs
export interface Violation { rule: Rule; edge: ModuleEdge; files: Array<{ from: FilePath; to: FilePath }> }

export interface ArchtideConfig {
  version: 1;
  include: string[];
  exclude: string[];
  modules: { root: string; depth: number; groups: Record<ModuleId, string[]> };
  rules: Rule[];
  readme: { path: string; enabled: boolean };
}
```

Public functions (signatures):
```ts
loadConfig(yamlText: string | undefined): ArchtideConfig           // config/
parseProject(rootDir: string, config: ArchtideConfig): Promise<FileGraph> // parser/
buildModuleGraph(files: FileGraph, config: ArchtideConfig): ModuleGraph   // modules/
findCycles(graph: ModuleGraph): ModuleId[][]                          // analysis/
diffGraphs(base: ModuleGraph, head: ModuleGraph): GraphDiff           // analysis/
evaluateRules(graph: ModuleGraph, files: FileGraph, rules: Rule[]): Violation[] // rules/
renderMermaid(graph: ModuleGraph, opts?: { highlight?: GraphDiff }): string     // render/
injectIntoReadme(readme: string, block: string): string               // render/
renderPrComment(diff: GraphDiff, violations: Violation[], mermaid: string): string // render/
```
If a task needs a helper type, define it in its own folder. If it needs to change the contract, ask the orchestrator (`ask`).

## `archtide.yml` (all optional — zero config by default)
```yaml
version: 1
include: ["**/*.{ts,tsx,js,jsx,mjs,cjs}"]
exclude: ["**/node_modules/**", "**/dist/**", "**/*.test.*", "**/*.spec.*"]
modules:
  root: auto         # default "auto": buildModuleGraph uses "src" if any file is under src/, else "."
  depth: 1           # folders under root that form a module
  groups:            # optional, takes precedence over depth
    ui: ["src/components/**", "src/pages/**"]
rules:
  - forbid: ui -> db
readme:
  path: README.md
  enabled: true
```
- Free plan: only the **first** rule is enforced; if there are more, a warning goes in the comment.
- Files outside any module → module `(root)`.

## Markers and comment
- README: `<!-- archtide:start -->` … `<!-- archtide:end -->`. If missing, the README is not touched (log a warning).
- PR comment identified by `<!-- archtide:comment -->` so it is updated instead of duplicated.
- Mermaid: `graph LR`, sanitized ids (`[^A-Za-z0-9_]` → `_`), label = original ModuleId; new edges highlighted green via `linkStyle`, cycles red. Deterministic (alphabetical) order for stable diffs.

## Definition of done
1. `npm run build`, `npm test` and `npm run lint` pass at the root.
2. Unit tests for every new public function (TDD: test first).
3. No implicit `any`; no new dependencies beyond those listed here unless justified in the report.
4. Final report with: files touched, command output, decisions and risks.
