import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { ArchtideConfig } from '../types.js';
import { parseProject } from './index.js';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__');
const fixture = (name: string): string => path.join(fixturesDir, name);

function makeConfig(overrides: Partial<ArchtideConfig> = {}): ArchtideConfig {
  return {
    version: 1,
    include: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.test.*', '**/*.spec.*'],
    modules: { root: 'auto', depth: 1, groups: {} },
    rules: [],
    readme: { path: 'README.md', enabled: true },
    ...overrides,
  };
}

const tempDirs: string[] = [];
async function makeTempTree(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'archtide-parser-'));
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

describe('parseProject', () => {
  describe('aliased fixture (tsconfig extends + paths, barrel, require, dynamic import)', () => {
    it('lists files sorted with / separators, honoring include/exclude', async () => {
      const graph = await parseProject(fixture('aliased'), makeConfig());
      expect(graph.files).toEqual([
        'src/a.ts',
        'src/b.ts',
        'src/c.js',
        'src/index.ts',
        'src/lazy.ts',
        'src/types.ts',
        'src/ui/button.tsx',
        'src/ui/index.ts',
        'src/utils/format.ts',
      ]);
    });

    it('resolves relative, aliased, barrel, .js→.ts, require and dynamic imports once per pair', async () => {
      const graph = await parseProject(fixture('aliased'), makeConfig());
      expect(graph.imports).toEqual([
        { from: 'src/index.ts', to: 'src/a.ts' },
        { from: 'src/index.ts', to: 'src/b.ts' },
        { from: 'src/index.ts', to: 'src/c.js' },
        { from: 'src/index.ts', to: 'src/lazy.ts' },
        { from: 'src/index.ts', to: 'src/types.ts' },
        { from: 'src/index.ts', to: 'src/ui/index.ts' },
        { from: 'src/index.ts', to: 'src/utils/format.ts' },
        { from: 'src/ui/button.tsx', to: 'src/utils/format.ts' },
        { from: 'src/ui/index.ts', to: 'src/ui/button.tsx' },
      ]);
    });

    it('reports unresolved relative and aliased specifiers, drops packages, builtins and assets', async () => {
      const graph = await parseProject(fixture('aliased'), makeConfig());
      expect(graph.unresolved).toEqual([
        { from: 'src/index.ts', specifier: './missing' },
        { from: 'src/index.ts', specifier: '@/ghost' },
      ]);
    });

    it('drops imports that resolve to files outside the analyzed set', async () => {
      const graph = await parseProject(
        fixture('aliased'),
        makeConfig({ exclude: ['**/node_modules/**', '**/*.test.*', 'src/utils/**'] }),
      );
      expect(graph.files).not.toContain('src/utils/format.ts');
      expect(graph.imports.some((i) => i.to === 'src/utils/format.ts')).toBe(false);
      expect(graph.unresolved.map((u) => u.specifier)).not.toContain('@/utils/format');
    });
  });

  it('resolves NodeNext-style .js specifiers to .ts sources and index files', async () => {
    const graph = await parseProject(fixture('nodenext'), makeConfig());
    expect(graph.imports).toEqual([
      { from: 'src/main.ts', to: 'src/helper.ts' },
      { from: 'src/main.ts', to: 'src/nested/index.ts' },
    ]);
    expect(graph.unresolved).toEqual([]);
  });

  it('uses sensible defaults for plain JS repos without tsconfig/jsconfig', async () => {
    const graph = await parseProject(fixture('plain-js'), makeConfig());
    expect(graph.files).toEqual(['lib/esm.mjs', 'lib/helper.js', 'lib/main.js']);
    expect(graph.imports).toEqual([
      { from: 'lib/main.js', to: 'lib/esm.mjs' },
      { from: 'lib/main.js', to: 'lib/helper.js' },
    ]);
    expect(graph.unresolved).toEqual([]);
  });

  it('reads jsconfig.json paths when there is no tsconfig.json', async () => {
    const root = await makeTempTree({
      'jsconfig.json': JSON.stringify({
        compilerOptions: { baseUrl: '.', paths: { '~/*': ['src/*'] } },
      }),
      'src/app.js': "import { x } from '~/lib/x';\nexport default x;\n",
      'src/lib/x.js': 'export const x = 1;\n',
    });
    const graph = await parseProject(root, makeConfig());
    expect(graph.imports).toEqual([{ from: 'src/app.js', to: 'src/lib/x.js' }]);
  });

  it('always excludes node_modules even when the config does not', async () => {
    const root = await makeTempTree({
      'src/a.ts': "import { dep } from 'dep';\nexport const a = dep;\n",
      'node_modules/dep/package.json': JSON.stringify({ name: 'dep', main: 'index.js' }),
      'node_modules/dep/index.js': 'exports.dep = 1;\n',
    });
    const graph = await parseProject(root, makeConfig({ exclude: [] }));
    expect(graph.files).toEqual(['src/a.ts']);
    expect(graph.imports).toEqual([]);
    expect(graph.unresolved).toEqual([]);
  });

  it('accepts a rootDir with native (backslash) separators', async () => {
    const native = fixture('nodenext').split('/').join(path.sep);
    const graph = await parseProject(native, makeConfig());
    expect(graph.files).toEqual(['src/helper.ts', 'src/main.ts', 'src/nested/index.ts']);
  });

  it('parses a generated 2,000-file tree in under 5 seconds', async () => {
    const files: Record<string, string> = {};
    const count = 2000;
    for (let i = 0; i < count; i++) {
      const dir = `src/mod${i % 20}`;
      const next = (i + 1) % count;
      const prev = (i + count - 1) % count;
      files[`${dir}/file${i}.ts`] = [
        `import { v${next} } from '../mod${next % 20}/file${next}';`,
        `import type { T${prev} } from '../mod${prev % 20}/file${prev}.js';`,
        `import { join } from 'node:path';`,
        `export const v${i} = ${i};`,
        `export type T${i} = typeof join;`,
      ].join('\n');
    }
    const root = await makeTempTree(files);
    const start = performance.now();
    const graph = await parseProject(root, makeConfig());
    const elapsed = performance.now() - start;
    console.log(`[timing] parseProject on ${count} files: ${elapsed.toFixed(0)} ms`);
    expect(graph.files).toHaveLength(count);
    expect(graph.imports).toHaveLength(count * 2);
    expect(graph.unresolved).toEqual([]);
    expect(elapsed).toBeLessThan(5000);
  }, 30_000);
});
