import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createWorkspaceResolver, detectWorkspaces, type WorkspaceManifest } from './workspaces.js';

const tempDirs: string[] = [];
async function makeTempTree(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'archtide-ws-'));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content);
  }
  return root.replace(/\\/g, '/');
}

afterAll(async () => {
  await Promise.all(tempDirs.map((d) => rm(d, { recursive: true, force: true })));
});

const pkg = (value: Record<string, unknown>): string => JSON.stringify(value);

describe('detectWorkspaces', () => {
  it('returns no packages when the root package.json has no workspaces', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ name: 'app' }),
      'packages/a/package.json': pkg({ name: 'a' }),
    });
    expect(await detectWorkspaces(root)).toEqual([]);
  });

  it('returns no packages without a root package.json', async () => {
    const root = await makeTempTree({ 'src/a.ts': '' });
    expect(await detectWorkspaces(root)).toEqual([]);
  });

  it('ignores an unreadable root package.json instead of throwing', async () => {
    const root = await makeTempTree({ 'package.json': '{ not json' });
    expect(await detectWorkspaces(root)).toEqual([]);
  });

  it('reads npm/yarn `workspaces` as an array, sorted by dir', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ workspaces: ['packages/*', 'apps/web'] }),
      'packages/b/package.json': pkg({ name: '@x/b', main: 'src/index.ts' }),
      'packages/a/package.json': pkg({ name: '@x/a' }),
      'packages/no-manifest/src/index.ts': '',
      'apps/web/package.json': pkg({ name: 'web' }),
      'apps/other/package.json': pkg({ name: 'other' }),
    });
    const packages = await detectWorkspaces(root);
    expect(packages.map((p) => [p.dir, p.name])).toEqual([
      ['apps/web', 'web'],
      ['packages/a', '@x/a'],
      ['packages/b', '@x/b'],
    ]);
    expect(packages[2]?.main).toBe('src/index.ts');
  });

  it('reads yarn `workspaces.packages` and honors negated globs', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ workspaces: { packages: ['./packages/*/', '!packages/skip'] } }),
      'packages/a/package.json': pkg({ name: 'a' }),
      'packages/skip/package.json': pkg({ name: 'skip' }),
    });
    expect((await detectWorkspaces(root)).map((p) => p.dir)).toEqual(['packages/a']);
  });

  it('reads pnpm-workspace.yaml `packages:`', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ name: 'root' }),
      'pnpm-workspace.yaml': "packages:\n  - 'packages/**'\n  - '!**/test/**'\n",
      'packages/a/package.json': pkg({ name: 'a' }),
      'packages/nested/b/package.json': pkg({ name: 'b' }),
      'packages/a/test/fixture/package.json': pkg({ name: 'fixture' }),
      'packages/a/node_modules/dep/package.json': pkg({ name: 'dep' }),
    });
    expect((await detectWorkspaces(root)).map((p) => p.dir)).toEqual([
      'packages/a',
      'packages/nested/b',
    ]);
  });

  it('lists the repo root as package "." when npm `workspaces` declares "."', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ name: 'root', main: 'dist/index.js', workspaces: ['.', 'packages/*'] }),
      'packages/a/package.json': pkg({ name: 'a' }),
    });
    const packages = await detectWorkspaces(root);
    expect(packages.map((p) => [p.dir, p.name])).toEqual([
      ['.', 'root'],
      ['packages/a', 'a'],
    ]);
    expect(packages[0]?.main).toBe('dist/index.js');
  });

  it("lists the repo root when pnpm-workspace.yaml declares '.' or './' (Hono layout)", async () => {
    for (const dot of ['.', './']) {
      const root = await makeTempTree({
        'package.json': pkg({ name: 'hono' }),
        'pnpm-workspace.yaml': `packages:\n  - '${dot}'\n  - 'adapters/*'\n`,
        'adapters/a/package.json': pkg({ name: '@hono/a' }),
        'adapters/b/package.json': pkg({ name: '@hono/b' }),
      });
      expect((await detectWorkspaces(root)).map((p) => [p.dir, p.name])).toEqual([
        ['.', 'hono'],
        ['adapters/a', '@hono/a'],
        ['adapters/b', '@hono/b'],
      ]);
    }
  });

  it('does not list the repo root when only a glob (not ".") would match it', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ name: 'root', workspaces: ['**'] }),
      'packages/a/package.json': pkg({ name: 'a' }),
    });
    expect((await detectWorkspaces(root)).map((p) => p.dir)).toEqual(['packages/a']);
  });

  it('returns no packages when the root package is the only workspace', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ name: 'root', workspaces: ['.'] }),
      'src/a.ts': '',
    });
    expect(await detectWorkspaces(root)).toEqual([]);
  });

  it('keeps a package without a name (it still forms a module) with an empty name', async () => {
    const root = await makeTempTree({
      'package.json': pkg({ workspaces: ['packages/*'] }),
      'packages/a/package.json': pkg({ private: true }),
    });
    expect(await detectWorkspaces(root)).toEqual([{ name: '', dir: 'packages/a' }]);
  });
});

describe('createWorkspaceResolver', () => {
  const files = [
    'packages/core/src/index.ts',
    'packages/core/src/math.ts',
    'packages/core/src/utils/strings.ts',
    'packages/server/src/index.ts',
    'packages/client/src/index.tsx',
    'packages/lib-root/index.js',
    'packages/lib-root/helpers.js',
    'packages/esm/src/index.ts',
    'packages/pattern/src/features/a.ts',
    'packages/main-dist/src/main.ts',
    'packages/typed/src/entry.ts',
  ];
  const manifests: WorkspaceManifest[] = [
    {
      name: '@x/core',
      dir: 'packages/core',
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js' },
        './math': { import: './dist/math.js', require: './dist/math.cjs' },
        './package.json': './package.json',
      },
    },
    { name: '@x/server', dir: 'packages/server', main: 'src/index.ts' },
    { name: 'client', dir: 'packages/client' },
    { name: 'lib-root', dir: 'packages/lib-root', main: './index.js' },
    { name: 'esm', dir: 'packages/esm', exports: './dist/esm/index.mjs' },
    {
      name: 'pattern',
      dir: 'packages/pattern',
      exports: { './features/*': { default: './lib/features/*.js' } },
    },
    { name: 'main-dist', dir: 'packages/main-dist', main: 'dist/main.js' },
    { name: 'typed', dir: 'packages/typed', types: 'build/types/entry.d.ts' },
    { name: '', dir: 'packages/nameless' },
  ];
  const resolve = createWorkspaceResolver(manifests, files);

  it('maps an `exports` "." entry pointing at dist/ back to src/', () => {
    expect(resolve('@x/core')).toBe('packages/core/src/index.ts');
  });

  it('maps an `exports` subpath', () => {
    expect(resolve('@x/core/math')).toBe('packages/core/src/math.ts');
  });

  it('uses `main` pointing at a source file', () => {
    expect(resolve('@x/server')).toBe('packages/server/src/index.ts');
  });

  it('falls back to src/index.* without any entry field', () => {
    expect(resolve('client')).toBe('packages/client/src/index.tsx');
  });

  it('uses `main` at the package root and resolves subpaths without exports', () => {
    expect(resolve('lib-root')).toBe('packages/lib-root/index.js');
    expect(resolve('lib-root/helpers')).toBe('packages/lib-root/helpers.js');
    expect(resolve('@x/server/src/index')).toBe('packages/server/src/index.ts');
  });

  it('accepts a string `exports` with nested output folders (dist/esm → src)', () => {
    expect(resolve('esm')).toBe('packages/esm/src/index.ts');
  });

  it('expands `exports` subpath patterns', () => {
    expect(resolve('pattern/features/a')).toBe('packages/pattern/src/features/a.ts');
  });

  it('maps `main` and `types` in output folders back to src/', () => {
    expect(resolve('main-dist')).toBe('packages/main-dist/src/main.ts');
    expect(resolve('typed')).toBe('packages/typed/src/entry.ts');
  });

  it('resolves subpaths into src/ when the package has no exports', () => {
    expect(resolve('@x/server/index')).toBe('packages/server/src/index.ts');
  });

  it('returns undefined for registry packages, unknown subpaths and relative specifiers', () => {
    expect(resolve('react')).toBeUndefined();
    expect(resolve('@x/other')).toBeUndefined();
    expect(resolve('@x/core/missing')).toBeUndefined();
    expect(resolve('./index')).toBeUndefined();
    expect(resolve('@x/core-extra')).toBeUndefined();
  });

  it('resolves the root package (dir ".") by name, mapping dist/ back to src/', () => {
    const rootFiles = ['src/index.ts', 'src/router.ts', 'src/utils/url.ts', 'adapters/a/src/x.ts'];
    const rootResolve = createWorkspaceResolver(
      [
        {
          name: 'hono',
          dir: '.',
          exports: {
            '.': { types: './dist/types/index.d.ts', import: './dist/index.js' },
            './router': { import: './dist/router.js' },
          },
        },
        { name: '@hono/a', dir: 'adapters/a' },
      ],
      rootFiles,
    );
    expect(rootResolve('hono')).toBe('src/index.ts');
    expect(rootResolve('hono/router')).toBe('src/router.ts');
    // Not exported: the lenient `<subpath>` / `src/<subpath>` fallback still applies.
    expect(rootResolve('hono/utils/url')).toBe('src/utils/url.ts');
    const noExports = createWorkspaceResolver([{ name: 'root', dir: '.' }], rootFiles);
    expect(noExports('root')).toBe('src/index.ts');
    expect(noExports('root/utils/url')).toBe('src/utils/url.ts');
    const escape = createWorkspaceResolver(
      [{ name: 'evil', dir: '.', main: '../outside/index.ts' }],
      ['lib/x.ts'],
    );
    expect(escape('evil')).toBeUndefined();
  });

  it('never resolves outside the package folder', () => {
    const escape = createWorkspaceResolver(
      [{ name: 'evil', dir: 'packages/evil', main: '../core/src/index.ts' }],
      files,
    );
    expect(escape('evil')).toBeUndefined();
  });
});
