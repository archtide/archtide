# Archtide

**Your repo draws its own architecture diagram and tells you on every PR when it changes.**

![Archtide commenting on a pull request that adds a forbidden ui → db dependency](docs/assets/demo.gif)

## Why?

- **Zero config.** Add one workflow file. Archtide groups your files into modules by folder and draws the graph. No rules, tags or model to write first.
- **A comment on every PR.** Reviewers see which module dependencies the PR adds or removes, and any new cycles, in one comment that updates on every push.
- **Rules that block the merge.** Write `forbid: ui -> db` and the check fails when a PR adds that dependency.

## Quick start

Create `.github/workflows/architecture.yml`:

```yaml
on: [pull_request, push]
permissions: { contents: write, pull-requests: write, checks: write }
jobs:
  arch:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: archtide/archtide@v0
```

That's it. Open a pull request and the comment appears.

- `fetch-depth: 0` is required: the Action compares the PR against its base commit.
- The `pull_request_target` event is not supported in v0.1.0. Use `pull_request`.
- `contents: write` lets the Action commit the updated diagram on pushes to the default branch. `pull-requests: write` lets it post the comment.

## Add the diagram to your README

Put these two markers anywhere in your `README.md`:

<!-- The snippet below uses HTML entities on purpose: the Action only updates a README that contains
     exactly one pair of real markers, and this README's real pair wraps the diagram further down. -->
<pre lang="markdown">&lt;!-- archtide:start --&gt;
&lt;!-- archtide:end --&gt;</pre>

On every push to your default branch, Archtide replaces whatever is between the markers with a Mermaid diagram of your modules and commits it as `docs: update architecture diagram [skip ci]`. GitHub renders Mermaid natively. If the markers are missing or appear more than once, the README is not touched. If the push is rejected (for example a protected default branch), the Action only logs a warning and the job still passes.

This is the diagram of this repository:

<!-- archtide:start -->
```mermaid
graph LR
  m_action_src["action/src"]
  m_core_api["core/api"]
  m_core_src_analysis["core/src/analysis"]
  m_core_src_config["core/src/config"]
  m_core_src_modules["core/src/modules"]
  m_core_src_parser["core/src/parser"]
  m_core_src_render["core/src/render"]
  m_core_src_rules["core/src/rules"]
  m_core_types["core/types"]
  m_core_api -->|2| m_core_src_analysis
  m_core_api -->|2| m_core_src_config
  m_core_api -->|2| m_core_src_modules
  m_core_api -->|2| m_core_src_parser
  m_core_api --> m_core_src_render
  m_core_api --> m_core_src_rules
  m_core_api -->|2| m_core_types
  m_core_src_analysis -->|2| m_core_types
  m_core_src_config --> m_core_types
  m_core_src_modules --> m_core_types
  m_core_src_parser --> m_core_types
  m_core_src_render -->|2| m_core_types
  m_core_src_rules --> m_core_types
```
<!-- archtide:end -->

_Hand-written for now. Once the Action runs on this repo, it overwrites the block above._

## Configuration

Configuration is optional. To change the defaults, add an `archtide.yml` at the repo root. Every key, with its default:

```yaml
version: 1
include: ["**/*.{ts,tsx,js,jsx,mjs,cjs}"]
exclude: ["**/node_modules/**", "**/dist/**", "**/*.test.*", "**/*.spec.*"]
modules:
  root: auto # "src" if any file is under src/, otherwise "."
  depth: 1 # how many folder levels under root form a module
  groups: {} # named modules from globs; takes precedence over depth
rules: [] # dependencies to forbid
readme:
  path: README.md
  enabled: true # update the diagram between the markers
```

Files outside any module go into a module called `(root)`.

### Forbid a dependency

```yaml
modules:
  groups:
    ui: ["src/components/**", "src/pages/**"]
    db: ["src/db/**"]
rules:
  - forbid: ui -> db
```

A rule reads "`from` must not import `to`". Both sides accept module globs (for example `services/* -> db`), and `→` works as well as `->`.

**Free plan: one enforced rule.** Only the first rule in `rules` is checked. If you list more, the PR comment says how many were ignored. More rules will come with the paid plan.

## Inputs

| Input | Default | Description |
|---|---|---|
| `github-token` | `${{ github.token }}` | Token used to comment on PRs, create checks and update the README. |
| `config-path` | `archtide.yml` | Path to the config file. Optional: zero config by default. |
| `update-readme` | `true` | Update the Mermaid diagram between the markers in the README. |
| `fail-on-violation` | `true` | Fail the check when a PR adds a dependency forbidden by a rule. Set to `false` to only warn. |

```yaml
- uses: archtide/archtide@v0
  with:
    config-path: .github/archtide.yml
    fail-on-violation: false
```

## Example PR comment

A PR that makes `src/ui/InvoiceTable.tsx` import `src/db/client.ts`, with the rule `forbid: ui -> db`, gets this comment. The new edge is green in the diagram, and the check fails.

````markdown
## ❌ 1 rule violation

### Rule violations

- `ui -> db`: `ui` → `db` (1 import)
  - `src/ui/InvoiceTable.tsx` → `src/db/client.ts`

### New dependencies

- `ui` → `db` (1 import)

<details><summary>Architecture diagram</summary>

```mermaid
graph LR
  m_api["api"]
  m_app["app"]
  m_db["db"]
  m_domain["domain"]
  m_ui["ui"]
  m_api -->|4| m_db
  m_api -->|3| m_domain
  m_app -->|2| m_api
  m_app -->|5| m_ui
  m_ui --> m_db
  m_ui -->|6| m_domain
  linkStyle 4 stroke:#2da44e,stroke-width:3px
```

</details>
````

The verdict line is one of `❌ N rule violations`, `🟡 N dependency changes`, `🟡 N module changes` or `✅ No architecture changes`. Other sections (removed dependencies, new cycles, new and removed modules) appear only when they have content. New cycles are drawn in red. On the next push the same comment is updated, not duplicated.

## How it works

1. **Parse.** Reads every included file and resolves its imports with the TypeScript compiler, including `tsconfig.json` paths and aliases.
2. **Group.** Maps files to modules by folder (or by your `groups`) and counts imports between modules.
3. **Diff.** On a PR, builds the same graph for the base commit and compares: added and removed dependencies, new modules, new cycles.
4. **Check.** Evaluates your rule against the PR's graph. The check fails only on forbidden dependencies the PR **adds**. Violations that already existed on the base commit are listed as "Existing violations (not blocking)" and do not fail it.
5. **Report.** Posts or updates one PR comment, and on the default branch rewrites the diagram in your README.

## Supported languages

- **TypeScript and JavaScript:** now (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`).
- **Python:** next.

## Roadmap

- [ ] `v0.1.0` on the GitHub Marketplace: README diagram, PR comment, one blocking rule.
- [ ] Python support.
- [ ] README badge.
- [ ] Paid plan as a GitHub App: more rules (layers, limits, no new cycles), private repos, architecture history, AI summary of the PR.
- [ ] Monorepo support (Nx, Turborepo, pnpm workspaces) and more languages.

## Contributing

Issues and pull requests are welcome. The project is a TypeScript monorepo with npm workspaces:

- `packages/core`: the engine (parser, module graph, diff, rules, Mermaid rendering), no GitHub I/O.
- `packages/action`: the GitHub Action wrapper.

```sh
npm ci
npm test
npm run lint
npm run build
```

Requires Node 20 or newer. Please add tests with your change.

## License

[MIT](LICENSE)
