import { describe, expect, it } from 'vitest';
import type { FileGraph, ArchtideConfig } from '../types.js';
import { loadConfig } from '../config/index.js';
import { buildModuleGraph, resolveRoot, usesWorkspaceModules } from './index.js';

function graph(files: string[], imports: Array<[string, string]> = []): FileGraph {
  return { files, imports: imports.map(([from, to]) => ({ from, to })), unresolved: [] };
}

function config(modules: Partial<ArchtideConfig['modules']> = {}): ArchtideConfig {
  const base = loadConfig(undefined);
  return { ...base, modules: { ...base.modules, ...modules } };
}

describe('resolveRoot', () => {
  it('auto picks "src" when any file is under src/', () => {
    expect(resolveRoot('auto', ['index.ts', 'src/ui/a.ts'])).toBe('src');
  });
  it('auto picks "." otherwise', () => {
    expect(resolveRoot('auto', ['lib/a.ts', 'srcx/b.ts'])).toBe('.');
  });
  it('keeps an explicit root', () => {
    expect(resolveRoot('lib', ['src/a.ts'])).toBe('lib');
  });
});

describe('buildModuleGraph', () => {
  it('groups by the first folder under the auto root with depth 1', () => {
    const g = buildModuleGraph(
      graph(['src/ui/button.ts', 'src/ui/forms/input.ts', 'src/db/client.ts']),
      config(),
    );
    expect(g.fileToModule).toEqual({
      'src/db/client.ts': 'db',
      'src/ui/button.ts': 'ui',
      'src/ui/forms/input.ts': 'ui',
    });
    expect(g.modules).toEqual(['db', 'ui']);
  });

  it('uses up to N folder segments with depth 2', () => {
    const g = buildModuleGraph(
      graph([
        'src/services/billing/invoice.ts',
        'src/services/billing/deep/x.ts',
        'src/services/auth.ts',
        'src/main.ts',
      ]),
      config({ depth: 2 }),
    );
    expect(g.fileToModule).toEqual({
      'src/main.ts': '(root)',
      'src/services/auth.ts': 'services',
      'src/services/billing/deep/x.ts': 'services/billing',
      'src/services/billing/invoice.ts': 'services/billing',
    });
    expect(g.modules).toEqual(['(root)', 'services', 'services/billing']);
  });

  it('puts files directly in root and files outside root into (root)', () => {
    const g = buildModuleGraph(
      graph(['src/index.ts', 'scripts/build.ts', 'vite.config.ts', 'src/ui/a.ts']),
      config(),
    );
    expect(g.fileToModule).toEqual({
      'scripts/build.ts': '(root)',
      'src/index.ts': '(root)',
      'src/ui/a.ts': 'ui',
      'vite.config.ts': '(root)',
    });
  });

  it('uses the repo root when there is no src/', () => {
    const g = buildModuleGraph(graph(['lib/a.ts', 'app/b.ts', 'index.ts']), config());
    expect(g.fileToModule).toEqual({ 'app/b.ts': 'app', 'index.ts': '(root)', 'lib/a.ts': 'lib' });
  });

  it('does not treat a sibling folder sharing the root prefix as inside root', () => {
    const g = buildModuleGraph(graph(['srcx/a.ts', 'src/ui/b.ts']), config({ root: 'src' }));
    expect(g.fileToModule['srcx/a.ts']).toBe('(root)');
  });

  it('gives groups precedence over depth, first matching group wins', () => {
    const g = buildModuleGraph(
      graph([
        'src/components/button.ts',
        'src/pages/home.ts',
        'src/db/client.ts',
        'src/db/seed.ts',
      ]),
      config({
        groups: {
          ui: ['src/components/**', 'src/pages/**'],
          seeds: ['src/db/seed.ts'],
          everything: ['src/**'],
        },
      }),
    );
    expect(g.fileToModule).toEqual({
      'src/components/button.ts': 'ui',
      'src/db/client.ts': 'everything',
      'src/db/seed.ts': 'seeds',
      'src/pages/home.ts': 'ui',
    });
    expect(g.modules).toEqual(['everything', 'seeds', 'ui']);
  });

  it('counts imports between modules as weights and drops self-edges', () => {
    const g = buildModuleGraph(
      graph(
        ['src/ui/a.ts', 'src/ui/b.ts', 'src/db/c.ts', 'src/api/d.ts'],
        [
          ['src/ui/a.ts', 'src/db/c.ts'],
          ['src/ui/b.ts', 'src/db/c.ts'],
          ['src/ui/a.ts', 'src/ui/b.ts'],
          ['src/api/d.ts', 'src/db/c.ts'],
          ['src/ui/a.ts', 'src/api/d.ts'],
        ],
      ),
      config(),
    );
    expect(g.edges).toEqual([
      { from: 'api', to: 'db', weight: 1 },
      { from: 'ui', to: 'api', weight: 1 },
      { from: 'ui', to: 'db', weight: 2 },
    ]);
  });

  it('only lists modules that own files', () => {
    const g = buildModuleGraph(
      graph(['src/ui/a.ts']),
      config({ groups: { unused: ['nothing/**'] } }),
    );
    expect(g.modules).toEqual(['ui']);
  });

  it('treats import endpoints missing from files as owned files', () => {
    const g = buildModuleGraph(graph(['src/ui/a.ts'], [['src/ui/a.ts', 'src/db/c.ts']]), config());
    expect(g.modules).toEqual(['db', 'ui']);
    expect(g.fileToModule['src/db/c.ts']).toBe('db');
    expect(g.edges).toEqual([{ from: 'ui', to: 'db', weight: 1 }]);
  });

  it('handles an empty graph', () => {
    expect(buildModuleGraph(graph([]), config())).toEqual({
      modules: [],
      edges: [],
      fileToModule: {},
    });
  });

  it('is deterministic regardless of input order', () => {
    const files = ['src/z/a.ts', 'src/a/b.ts', 'src/m/c.ts', 'src/a/d.ts'];
    const imports: Array<[string, string]> = [
      ['src/z/a.ts', 'src/a/b.ts'],
      ['src/m/c.ts', 'src/z/a.ts'],
      ['src/a/d.ts', 'src/m/c.ts'],
      ['src/z/a.ts', 'src/m/c.ts'],
    ];
    const a = buildModuleGraph(graph(files, imports), config());
    const b = buildModuleGraph(graph([...files].reverse(), [...imports].reverse()), config());
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(a.modules).toEqual(['a', 'm', 'z']);
    expect(a.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['a>m', 'm>z', 'z>a', 'z>m']);
    expect(Object.keys(a.fileToModule)).toEqual([...files].sort());
  });
});

describe('workspace (monorepo) modules', () => {
  const workspacePackages = [
    { name: '@x/web', dir: 'apps/web' },
    { name: '@x/core', dir: 'packages/core' },
    { name: '@x/core-plugin', dir: 'packages/core/plugins/extra' },
    { name: '@x/server', dir: 'packages/server' },
  ];
  const files = [
    'apps/web/src/main.ts',
    'packages/core/src/index.ts',
    'packages/core/plugins/extra/index.ts',
    'packages/server/src/index.ts',
    'packages/server-utils/x.ts',
    'scripts/build.ts',
    'src/legacy.ts',
  ];
  const monorepo = (imports: Array<[string, string]> = []): FileGraph => ({
    ...graph(files, imports),
    workspacePackages,
  });

  it('uses one module per workspace package by default (innermost package wins)', () => {
    const g = buildModuleGraph(
      monorepo([
        ['apps/web/src/main.ts', 'packages/server/src/index.ts'],
        ['packages/server/src/index.ts', 'packages/core/src/index.ts'],
        ['scripts/build.ts', 'packages/core/plugins/extra/index.ts'],
      ]),
      config(),
    );
    expect(g.fileToModule).toEqual({
      'apps/web/src/main.ts': 'apps/web',
      'packages/core/plugins/extra/index.ts': 'packages/core/plugins/extra',
      'packages/core/src/index.ts': 'packages/core',
      'packages/server-utils/x.ts': '(root)',
      'packages/server/src/index.ts': 'packages/server',
      'scripts/build.ts': '(root)',
      'src/legacy.ts': '(root)',
    });
    expect(g.modules).toEqual([
      '(root)',
      'apps/web',
      'packages/core',
      'packages/core/plugins/extra',
      'packages/server',
    ]);
    expect(g.edges).toEqual([
      { from: '(root)', to: 'packages/core/plugins/extra', weight: 1 },
      { from: 'apps/web', to: 'packages/server', weight: 1 },
      { from: 'packages/server', to: 'packages/core', weight: 1 },
    ]);
  });

  it.each([
    ['root', { root: 'packages' }],
    ['groups', { groups: { web: ['apps/**'] } }],
    ['depth', { depth: 2 }],
  ])('lets an explicit modules.%s win over the workspace default', (_name, modules) => {
    const withWorkspaces = buildModuleGraph(monorepo(), config(modules));
    const without = buildModuleGraph(graph(files), config(modules));
    expect(withWorkspaces).toEqual(without);
  });

  it('behaves exactly as before with an empty workspace list', () => {
    expect(buildModuleGraph({ ...graph(files), workspacePackages: [] }, config())).toEqual(
      buildModuleGraph(graph(files), config()),
    );
  });

  describe('when the repo root is itself a workspace package (".")', () => {
    // Hono-like: pnpm `packages: ['.', 'adapters/*']`, root code under src/.
    const honoPackages = [
      { name: 'hono', dir: '.' },
      { name: '@hono/a', dir: 'adapters/a' },
      { name: '@hono/b', dir: 'adapters/b' },
    ];
    const honoFiles = [
      'adapters/a/src/index.ts',
      'adapters/b/index.ts',
      'adapters/shared.ts',
      'build/build.ts',
      'src/index.ts',
      'src/router/trie.ts',
      'src/utils/url.ts',
      'src/helper/cookie/index.ts',
    ];
    const hono = (
      imports: Array<[string, string]> = [],
      packages = honoPackages,
      files = honoFiles,
    ): FileGraph => ({ ...graph(files, imports), workspacePackages: packages });

    it('groups root-package files by the folder rule and deeper packages one module each', () => {
      const g = buildModuleGraph(
        hono([
          ['adapters/a/src/index.ts', 'src/index.ts'],
          ['adapters/b/index.ts', 'src/helper/cookie/index.ts'],
          ['src/index.ts', 'src/router/trie.ts'],
          ['src/router/trie.ts', 'src/utils/url.ts'],
          ['src/helper/cookie/index.ts', 'src/utils/url.ts'],
        ]),
        config(),
      );
      expect(g.fileToModule).toEqual({
        'adapters/a/src/index.ts': 'adapters/a',
        'adapters/b/index.ts': 'adapters/b',
        'adapters/shared.ts': '(root)',
        'build/build.ts': '(root)',
        'src/helper/cookie/index.ts': 'helper',
        'src/index.ts': '(root)',
        'src/router/trie.ts': 'router',
        'src/utils/url.ts': 'utils',
      });
      expect(g.modules).toEqual([
        '(root)',
        'adapters/a',
        'adapters/b',
        'helper',
        'router',
        'utils',
      ]);
      expect(g.edges).toEqual([
        { from: '(root)', to: 'router', weight: 1 },
        { from: 'adapters/a', to: '(root)', weight: 1 },
        { from: 'adapters/b', to: 'helper', weight: 1 },
        { from: 'helper', to: 'utils', weight: 1 },
        { from: 'router', to: 'utils', weight: 1 },
      ]);
    });

    it('matches the non-workspace result for root-package files', () => {
      const rootOnly = honoFiles.filter((f) => !f.startsWith('adapters/'));
      const withRoot = buildModuleGraph(hono([], honoPackages, rootOnly), config());
      expect(withRoot).toEqual(buildModuleGraph(graph(rootOnly), config()));
    });

    it('uses root "." for the root package when it has no src/ (npm [".", "packages/*"])', () => {
      const g = buildModuleGraph(
        hono(
          [],
          [
            { name: 'root', dir: '.' },
            { name: 'a', dir: 'packages/a' },
          ],
          ['index.ts', 'lib/x.ts', 'packages/a/src/index.ts', 'packages/b/src/y.ts'],
        ),
        config(),
      );
      expect(g.fileToModule).toEqual({
        'index.ts': '(root)',
        'lib/x.ts': 'lib',
        'packages/a/src/index.ts': 'packages/a',
        'packages/b/src/y.ts': 'packages',
      });
    });

    it('ignores src/ folders inside deeper packages when resolving the auto root', () => {
      const g = buildModuleGraph(
        hono(
          [],
          [
            { name: 'root', dir: '.' },
            { name: 'a', dir: 'src/a' },
          ],
          ['lib/x.ts', 'src/a/index.ts'],
        ),
        config(),
      );
      expect(g.fileToModule).toEqual({ 'lib/x.ts': 'lib', 'src/a/index.ts': 'src/a' });
    });

    it('prefixes a folder module with the root when its id would equal a package id', () => {
      const g = buildModuleGraph(
        hono(
          [['src/router/trie.ts', 'router/index.ts']],
          [
            { name: 'root', dir: '.' },
            { name: 'router-pkg', dir: 'router' },
          ],
          ['router/index.ts', 'src/router/trie.ts', 'src/utils/url.ts'],
        ),
        config(),
      );
      expect(g.fileToModule).toEqual({
        'router/index.ts': 'router',
        'src/router/trie.ts': 'src/router',
        'src/utils/url.ts': 'utils',
      });
      expect(g.edges).toEqual([{ from: 'src/router', to: 'router', weight: 1 }]);
    });

    it('lets explicit module config win over the root-package rule', () => {
      for (const modules of [{ root: 'src' }, { depth: 2 }, { groups: { a: ['adapters/**'] } }]) {
        expect(buildModuleGraph(hono(), config(modules))).toEqual(
          buildModuleGraph(graph(honoFiles), config(modules)),
        );
      }
    });

    it('is deterministic regardless of package and file order', () => {
      const imports: Array<[string, string]> = [['adapters/a/src/index.ts', 'src/utils/url.ts']];
      const a = buildModuleGraph(hono(imports), config());
      const b = buildModuleGraph(
        hono(imports, [...honoPackages].reverse(), [...honoFiles].reverse()),
        config(),
      );
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    });
  });

  it('usesWorkspaceModules tells whether the workspace default applies', () => {
    expect(usesWorkspaceModules(config(), monorepo())).toBe(true);
    expect(usesWorkspaceModules(config(), graph(files))).toBe(false);
    expect(usesWorkspaceModules(config({ root: 'src' }), monorepo())).toBe(false);
    expect(usesWorkspaceModules(config({ groups: { a: ['a/**'] } }), monorepo())).toBe(false);
  });
});
