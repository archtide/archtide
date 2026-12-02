/**
 * T1.9a pre-release review: import resolution edge cases on throwaway repos.
 * These pass today; they are kept as regression tests for the cases the review checked.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config/index.js';
import { buildModuleGraph } from '../modules/index.js';
import { renderMermaid } from '../render/index.js';
import { parseProject } from './index.js';

const created: string[] = [];

async function makeRepo(files: Record<string, string>, dirName = 'repo'): Promise<string> {
  const parent = await mkdtemp(path.join(tmpdir(), 'la-review-'));
  created.push(parent);
  const root = path.join(parent, dirName);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
  }
  return root;
}

afterAll(async () => {
  await Promise.all(created.map((d) => rm(d, { recursive: true, force: true })));
});

const config = loadConfig(undefined);

describe('review: parser edge cases', () => {
  it('handles a root path with spaces and quotes', async () => {
    const root = await makeRepo(
      {
        'src/ui/page.ts': "import { q } from '../db/repo';\nexport const p = q;",
        'src/db/repo.ts': 'export const q = 1;',
      },
      `my repo 'with' "quotes"`.replace(/"/g, process.platform === 'win32' ? '' : '"'),
    );
    const graph = await parseProject(root, config);
    expect(graph.imports).toEqual([{ from: 'src/ui/page.ts', to: 'src/db/repo.ts' }]);
  });

  it('gives identical results for backslash and forward-slash roots', async () => {
    const root = await makeRepo({
      'src/a/x.ts': "import './../b/y.js';",
      'src/b/y.ts': 'export {};',
    });
    const posix = await parseProject(root.replace(/\\/g, '/'), config);
    const native = await parseProject(root, config);
    expect(native).toEqual(posix);
    expect(posix.imports).toEqual([{ from: 'src/a/x.ts', to: 'src/b/y.ts' }]);
  });

  it('resolves .js → .ts, index files and paths aliases without a baseUrl', async () => {
    const root = await makeRepo({
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          paths: { '@/*': ['./src/*'] },
        },
      }),
      'src/app/main.ts': [
        "import { a } from '../lib/a.js';",
        "import { ui } from '../ui';",
        "import { db } from '@/db/client';",
        "import missing from '@/nope';",
        "import 'react';",
      ].join('\n'),
      'src/lib/a.ts': 'export const a = 1;',
      'src/ui/index.ts': 'export const ui = 1;',
      'src/db/client.ts': 'export const db = 1;',
    });
    const graph = await parseProject(root, config);
    expect(graph.imports).toEqual([
      { from: 'src/app/main.ts', to: 'src/db/client.ts' },
      { from: 'src/app/main.ts', to: 'src/lib/a.ts' },
      { from: 'src/app/main.ts', to: 'src/ui/index.ts' },
    ]);
    expect(graph.unresolved).toEqual([{ from: 'src/app/main.ts', specifier: '@/nope' }]);
  });

  it('is deterministic across runs and file creation order', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 40; i++) {
      files[`src/m${i % 7}/f${i}.ts`] = `import '../m${(i + 3) % 7}/f${(i + 3) % 40}';`;
    }
    const reversed = Object.fromEntries(Object.entries(files).reverse());
    const a = await parseProject(await makeRepo(files), config);
    const b = await parseProject(await makeRepo(reversed), config);
    expect(b).toEqual(a);
    const mermaidA = renderMermaid(buildModuleGraph(a, config));
    const mermaidB = renderMermaid(buildModuleGraph(b, config));
    expect(mermaidB).toBe(mermaidA);
  });

  it('does not traverse a symlinked directory that points outside the repo', async (ctx) => {
    const outside = await makeRepo({ 'secret/s.ts': 'export {};' }, 'outside');
    const root = await makeRepo({ 'src/a/x.ts': 'export {};' });
    try {
      await symlink(path.join(outside, 'secret'), path.join(root, 'src', 'linked'), 'junction');
    } catch {
      ctx.skip(); // symlinks need privileges on some Windows setups
    }
    const graph = await parseProject(root, config);
    expect(graph.files).toEqual(['src/a/x.ts']);
  });
});
