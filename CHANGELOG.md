# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-02

### Added

- Python support: `.py` files are analyzed with no Python runtime. Absolute and relative imports,
  `src/` layout, `TYPE_CHECKING` blocks and literal `importlib.import_module` / `__import__` calls
  are supported. Mixed TypeScript + Python repos work.
- The default `include` adds `**/*.py`. The default `exclude` adds `__pycache__`, `.venv`, `venv`
  and `site-packages`.
- Optional "architecture" README badge (shields.io endpoint). New inputs `badge` (default `false`)
  and `badge-path` (default `.archtide/badge.json`). The badge JSON is committed together with the
  README diagram on default-branch pushes, only when it changed.
- Monorepo support: imports of workspace packages by name (npm, yarn and pnpm workspaces) are
  resolved to their source files, even when `exports` point at `dist/`. With no `modules` config,
  each workspace package is one module. PR diffs use the head layout on both sides, so adding a
  package shows up as a new module instead of renaming everything. When the repository root is
  itself a workspace package (pnpm `- '.'`, npm `"workspaces": [".", ...]`), its own code is
  grouped by folder as in a single-package repo, and the other packages stay one module each.
- New option `imports.typeOnly: include | ignore` (default `include`: no change in behavior).
- Landing page: early-access block that works without a waitlist account, Open Graph metadata.

### Changed

- The default `exclude` also skips `**/__tests__/**`, `**/benchmarks/**` and `**/*.bench.*`.
- The `badge` input is read tolerantly: a missing value means `false`.

### Known issues (additions)

- Dynamic `import()` is counted as a regular dependency, and a cycle is reported as a group of
  modules, not necessarily a single path.
- In a monorepo, a workspace file that is not under any package goes into `(root)` together with
  the repository root files.

## [0.1.0] - 2026-12-02

First public release. Verified on GitHub by running the Action on its own repository: it commented
once on a pull request that added a forbidden dependency, failed the check, then updated the same
comment and passed once the dependency was removed.

### Added

- GitHub Action (`runs.using: node24`) that comments on every pull request with the module
  dependency changes (new and removed dependencies, new cycles, new and removed modules) and a
  Mermaid diagram, and keeps a single comment up to date.
- One `forbid` rule enforced on the free plan: the check fails when a PR **adds** a forbidden
  dependency. Extra rules are ignored with a note in the comment.
- Violations that already exist on the base branch are listed in an
  "Existing violations (not blocking)" section and never fail the check.
- On pushes to the default branch, the diagram between the `archtide` markers in the README
  is regenerated and committed only when it changed.
- The report is also written to the job summary.

### Fixed (pre-release review, `docs/qa/v0.1.0-review.md`)

- LA-00: the packaged bundle crashed at load (`__filename is not defined in ES module scope`).
  `dist/index.js` is now a small ESM entry that defines `__filename`/`__dirname` and then loads
  the ncc bundle from `dist/bundle/`. CI packages the Action, checks that the committed `dist/`
  is fresh and runs the bundle.
- LA-01: README updates no longer produce a double, broken mermaid code fence.
- LA-02: only violations whose edge is added by the PR fail the check.
- LA-03: the Action only reuses a marked comment written by a bot account, never a human's.
- LA-04: the final comment, including the extra-rules note, never exceeds GitHub's 65,536
  character limit; truncation no longer splits a UTF-16 surrogate pair.
- LA-05: a `readme.path` that resolves outside the repository is rejected with a warning.
- LA-06: the job summary is written before the comment, so it survives a failing comment API.
- `pull_request_target` is not supported in this version: the Action logs a warning and skips.
- When the checkout is GitHub's `refs/pull/N/merge` commit, the base is its first parent
  (`HEAD^1`), which is exact even when the base branch moved since the last PR sync.
- Both head and base are analyzed from clean `git worktree` checkouts, so untracked or ignored
  files (build outputs, generated code) never appear as changes. Both worktrees are always
  removed.
- `modules.root: auto` is resolved once from the head tree and used for both sides, so adding
  the first file under `src/` no longer renames every module.
- A rejected README push (protected branch, non-fast-forward) is a warning, not a failed job.
- Source maps are no longer committed in `dist/`.

### Known issues

- Imports of other workspace packages by package name (for example `@scope/pkg` in a monorepo)
  are treated as external packages and are not drawn as dependencies. Relative imports between
  packages are followed. Only the root `tsconfig.json` is read. Monorepo support is planned.
- Mermaid labels only escape `"`. A folder name containing `#…;` (read as an entity code) or
  backticks may render oddly in the diagram (review suspicion S6).
- When a very large comment is truncated, the cut can land inside a Markdown code span, which
  renders a dangling backtick (review suspicion S7; cosmetic).
