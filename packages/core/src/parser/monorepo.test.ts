import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config/index.js';
import { parseProject } from './index.js';

const tempDirs: string[] = [];
async function makeTempTree(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'archtide-mono-'));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content);
  }
  return root;
}

afterAll(async () => {
  await Promise.all(tempDirs.map((d) => rm(d, { recursive: true, force: true })));
});

const json = (value: unknown): string => JSON.stringify(value);

describe('parseProject on a workspaces monorepo', () => {
  const tree = {
    'package.json': json({ private: true, workspaces: ['packages/*'] }),
    'packages/core/package.json': json({
      name: '@x/core',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    }),
    'packages/core/src/index.ts': 'export const core = 1;\n',
    'packages/server/package.json': json({ name: '@x/server', main: 'src/index.ts' }),
    'packages/server/src/index.ts':
      "import { core } from '@x/core';\nimport express from 'express';\nimport { self } from '@x/server/src/self';\nexport const s = core;\n",
    'packages/server/src/self.ts': 'export const self = 1;\n',
    // An installed copy in node_modules must not hide the workspace source.
    'node_modules/@x/core/package.json': json({ name: '@x/core', types: './dist/index.d.ts' }),
    'node_modules/@x/core/dist/index.d.ts': 'export declare const core: number;\n',
    'scripts/build.ts': "import '@x/server';\nimport '@x/missing';\n",
  };

  it('resolves imports of workspace packages by name and lists the packages', async () => {
    const root = await makeTempTree(tree);
    const graph = await parseProject(root, loadConfig(undefined));
    expect(graph.imports).toEqual([
      { from: 'packages/server/src/index.ts', to: 'packages/core/src/index.ts' },
      { from: 'packages/server/src/index.ts', to: 'packages/server/src/self.ts' },
      { from: 'scripts/build.ts', to: 'packages/server/src/index.ts' },
    ]);
    expect(graph.unresolved).toEqual([]);
    expect(graph.workspacePackages).toEqual([
      { name: '@x/core', dir: 'packages/core' },
      { name: '@x/server', dir: 'packages/server' },
    ]);
  });

  it('omits workspacePackages entirely on a single-package repo', async () => {
    const root = await makeTempTree({
      'package.json': json({ name: 'app' }),
      'src/a.ts': "import './b';\n",
      'src/b.ts': '',
    });
    const graph = await parseProject(root, loadConfig(undefined));
    expect(graph).toEqual({
      files: ['src/a.ts', 'src/b.ts'],
      imports: [{ from: 'src/a.ts', to: 'src/b.ts' }],
      unresolved: [],
    });
    expect('workspacePackages' in graph).toBe(false);
  });
});

describe('parseProject with imports.typeOnly', () => {
  const tree = {
    'src/types.ts': 'export interface T { a: number }\n',
    'src/value.ts': 'export const v = 1;\n',
    'src/reexport.ts': 'export interface R { r: string }\n',
    'src/inline.ts': 'export interface I { i: string }\n',
    'src/mixed.ts': 'export interface M {}\nexport const m = 1;\n',
    'src/main.ts': [
      "import type { T } from './types';",
      "import { v } from './value';",
      "export type { R } from './reexport';",
      "import { type I } from './inline';",
      "import { type M, m } from './mixed';",
      'export const x: T | I | M = null as never;',
      'console.log(v, m);',
      '',
    ].join('\n'),
  };
  const targets = (imports: Array<{ from: string; to: string }>): string[] =>
    imports.filter((i) => i.from === 'src/main.ts').map((i) => i.to);

  it('keeps type-only imports by default', async () => {
    const root = await makeTempTree(tree);
    const graph = await parseProject(root, loadConfig(undefined));
    expect(targets(graph.imports)).toEqual([
      'src/inline.ts',
      'src/mixed.ts',
      'src/reexport.ts',
      'src/types.ts',
      'src/value.ts',
    ]);
  });

  it('drops type-only imports with typeOnly: ignore', async () => {
    const root = await makeTempTree(tree);
    const graph = await parseProject(root, loadConfig('imports:\n  typeOnly: ignore\n'));
    expect(targets(graph.imports)).toEqual(['src/mixed.ts', 'src/value.ts']);
  });
});
