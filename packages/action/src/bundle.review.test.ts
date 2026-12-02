/**
 * T1.9a pre-release review: the packaged bundle (packages/action/dist/index.js) must load.
 * Runs the real bundle with an event the Action ignores, so no git or network is touched.
 * Skipped when the bundle has not been built (`npm run package -w @archtide/action`).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const BUNDLE = fileURLToPath(new URL('../dist/index.js', import.meta.url));

describe.skipIf(!existsSync(BUNDLE))('review: packaged bundle', () => {
  it('LA-00: the bundle loads and exits cleanly for an ignored event', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'la-bundle-'));
    try {
      const result = spawnSync(process.execPath, [BUNDLE], {
        encoding: 'utf8',
        timeout: 60_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_WORKSPACE: workspace,
          GITHUB_REPOSITORY: 'acme/app',
          'INPUT_GITHUB-TOKEN': 'dummy',
          'INPUT_UPDATE-README': 'true',
          'INPUT_FAIL-ON-VIOLATION': 'true',
        },
      });
      const output = `${result.stdout}\n${result.stderr}`;
      // Was (LA-00): "ReferenceError: __filename is not defined in ES module scope" from the
      // TypeScript compiler inlined into an ESM bundle; main() never runs.
      expect(output).not.toMatch(/ReferenceError/);
      expect(output).toContain('nothing to do for event "workflow_dispatch"');
      expect(result.status).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});
