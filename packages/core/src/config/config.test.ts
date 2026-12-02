import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_CONFIG, loadConfig, parseRule } from './index.js';

describe('loadConfig defaults', () => {
  it.each([undefined, '', '   \n  ', '# only a comment\n'])(
    'returns the full default config for %j',
    (text) => {
      expect(loadConfig(text)).toEqual({
        version: 1,
        include: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'],
        exclude: ['**/node_modules/**', '**/dist/**', '**/*.test.*', '**/*.spec.*'],
        modules: { root: 'auto', depth: 1, groups: {} },
        rules: [],
        readme: { path: 'README.md', enabled: true },
      });
    },
  );

  it('fills missing nested fields with defaults', () => {
    const config = loadConfig('modules:\n  depth: 2\nreadme:\n  enabled: false\n');
    expect(config.modules).toEqual({ root: 'auto', depth: 2, groups: {} });
    expect(config.readme).toEqual({ path: 'README.md', enabled: false });
    expect(config.include).toEqual(DEFAULT_CONFIG.include);
  });

  it('never returns shared default arrays (mutation safety)', () => {
    const a = loadConfig(undefined);
    a.include.push('x');
    a.modules.groups['ui'] = ['y'];
    const b = loadConfig(undefined);
    expect(b.include).toEqual(DEFAULT_CONFIG.include);
    expect(b.modules.groups).toEqual({});
  });

  it('reads a full config', () => {
    const config = loadConfig(`
version: 1
include: ["src/**/*.ts"]
exclude: []
modules:
  root: ./lib/
  depth: 2
  groups:
    ui: ["src/components/**", "src/pages/**"]
    db: src/db/**
rules:
  - forbid: ui -> db
readme:
  path: docs/ARCH.md
  enabled: true
`);
    expect(config).toEqual({
      version: 1,
      include: ['src/**/*.ts'],
      exclude: [],
      modules: {
        root: 'lib',
        depth: 2,
        groups: { ui: ['src/components/**', 'src/pages/**'], db: ['src/db/**'] },
      },
      rules: [{ kind: 'forbid', from: 'ui', to: 'db', raw: 'ui -> db' }],
      readme: { path: 'docs/ARCH.md', enabled: true },
    });
  });

  it('normalizes root "." and "./" to "."', () => {
    expect(loadConfig('modules:\n  root: "."').modules.root).toBe('.');
    expect(loadConfig('modules:\n  root: "./"').modules.root).toBe('.');
  });
});

describe('rule parsing', () => {
  it.each([
    ['ui -> db', 'ui', 'db'],
    ['ui->db', 'ui', 'db'],
    ['  ui   ->   db  ', 'ui', 'db'],
    ['ui → db', 'ui', 'db'],
    ['ui→db', 'ui', 'db'],
    ['services/* -> db', 'services/*', 'db'],
    ['(root) -> services/billing', '(root)', 'services/billing'],
  ])('parses %j', (text, from, to) => {
    expect(parseRule(text)).toEqual({ kind: 'forbid', from, to, raw: `${from} -> ${to}` });
  });

  it('keeps several rules in declaration order', () => {
    const config = loadConfig('rules:\n  - forbid: ui -> db\n  - forbid: "api → ui"\n');
    expect(config.rules.map((r) => r.raw)).toEqual(['ui -> db', 'api -> ui']);
  });

  it.each(['ui', 'ui ->', '-> db', 'a -> b -> c', 'a → b -> c', '   '])(
    'rejects malformed rule %j',
    (text) => {
      expect(() => parseRule(text)).toThrow(ConfigError);
    },
  );
});

describe('invalid config', () => {
  function errorOf(text: string): ConfigError {
    try {
      loadConfig(text);
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      return err as ConfigError;
    }
    throw new Error('expected loadConfig to throw');
  }

  it('reports YAML syntax errors with a line number', () => {
    const err = errorOf('modules:\n  depth: [1, 2\nrules: []\n');
    expect(err.message).toMatch(/archtide\.yml/);
    expect(err.message).toMatch(/line \d+/);
  });

  it('rejects a non-object document', () => {
    expect(errorOf('- a\n- b\n').message).toMatch(/mapping/);
  });

  it('names the field and line for a bad depth', () => {
    const err = errorOf('version: 1\nmodules:\n  depth: 0\n');
    expect(err.message).toContain('modules.depth');
    expect(err.message).toContain('line 3');
    expect(err.issues[0]).toMatchObject({ path: 'modules.depth', line: 3 });
  });

  it('rejects a non-integer depth', () => {
    expect(errorOf('modules:\n  depth: 1.5\n').message).toContain('modules.depth');
  });

  it('rejects an unsupported version', () => {
    expect(errorOf('version: 2\n').message).toContain('version');
  });

  it('rejects unknown keys (typos)', () => {
    const err = errorOf('modules:\n  dept: 2\n');
    expect(err.message).toContain('dept');
  });

  it('names the rule index and line for a malformed rule', () => {
    const err = errorOf('rules:\n  - forbid: ui -> db\n  - forbid: ui db\n');
    expect(err.message).toContain('rules.1.forbid');
    expect(err.message).toContain('line 3');
  });

  it('rejects a rule that is not a forbid', () => {
    expect(errorOf('rules:\n  - allow: ui -> db\n').message).toContain('rules.0');
  });

  it('rejects groups with non-string globs', () => {
    expect(errorOf('modules:\n  groups:\n    ui: [1]\n').message).toContain('modules.groups.ui');
  });

  it('rejects empty readme path', () => {
    expect(errorOf('readme:\n  path: ""\n').message).toContain('readme.path');
  });
});
