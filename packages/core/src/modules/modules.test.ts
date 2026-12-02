import { describe, expect, it } from 'vitest';
import type { FileGraph, ArchtideConfig } from '../types.js';
import { loadConfig } from '../config/index.js';
import { buildModuleGraph, resolveRoot } from './index.js';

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
