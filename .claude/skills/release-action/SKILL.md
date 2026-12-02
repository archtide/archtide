---
name: release-action
description: How to build, version and prepare publication of the Archtide GitHub Action on the Marketplace. Use for any release (v0.x, v1.x).
---

# Releasing the Action

## Preparation (done by the agent)
1. Clean branch, `npm ci`, `npm run lint`, `npm test`, `npm run build` all green.
2. `npm run package -w packages/action` → generates `packages/action/dist/index.js` (ncc). `dist/` **is committed** (JS Actions need it).
3. Check the root `action.yml`:
   - Unique `name` on the Marketplace, `description` ≤ 125 characters, `branding` (`icon`, `color`).
   - `runs.using` with the newest Node supported by GitHub Actions; `runs.main: packages/action/dist/index.js`.
   - `inputs`: `github-token` (default `${{ github.token }}`), `config-path` (default `archtide.yml`), `update-readme` (default `true`), `fail-on-violation` (default `true`).
4. Test on a sandbox repo with a workflow using `uses: ./` and a PR that adds a forbidden edge: the check must fail and the comment must appear **once** and be updated on the second push.
5. Update `CHANGELOG.md` (Keep a Changelog format) and the version in `package.json`.
6. Prepare (do not run) the release commands in the report:
   ```
   git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z
   git tag -fa vX -m "vX" && git push origin vX --force
   gh release create vX.Y.Z --generate-notes
   ```

## Publication (done by the user — human gate)
- Run the commands above.
- In the GitHub release, tick "Publish this Action to the GitHub Marketplace" and choose categories (Code quality, Continuous integration).

## Example workflow for the README
```yaml
on: [pull_request, push]
permissions: { contents: write, pull-requests: write, checks: write }
jobs:
  arch:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: <owner>/<repo>@v0
```
