import { describe, expect, it } from 'vitest';
import type { FileGraph, ArchtideConfig } from '../types.js';
import { loadConfig, parseRule } from '../config/index.js';
import { buildModuleGraph } from '../modules/index.js';
import { evaluateRules } from './index.js';

function files(list: string[], imports: Array<[string, string]>): FileGraph {
  return { files: list, imports: imports.map(([from, to]) => ({ from, to })), unresolved: [] };
}

const config: ArchtideConfig = (() => {
  const base = loadConfig(undefined);
  return { ...base, modules: { ...base.modules, depth: 2 } };
})();

// Modules (root "src", depth 2): ui, ui/forms, services/billing, services/auth, db, (root).
const fg = files(
  [
    'src/ui/page.ts',
    'src/ui/header.ts',
    'src/ui/forms/input.ts',
    'src/services/billing/invoice.ts',
    'src/services/auth/login.ts',
    'src/db/client.ts',
    'src/main.ts',
  ],
  [
    ['src/ui/page.ts', 'src/db/client.ts'],
    ['src/ui/header.ts', 'src/db/client.ts'],
    ['src/ui/page.ts', 'src/services/billing/invoice.ts'],
    ['src/ui/forms/input.ts', 'src/db/client.ts'],
    ['src/services/billing/invoice.ts', 'src/db/client.ts'],
    ['src/services/auth/login.ts', 'src/db/client.ts'],
    ['src/main.ts', 'src/ui/page.ts'],
  ],
);
const mg = buildModuleGraph(fg, config);

describe('evaluateRules', () => {
  it('reports an exact-module violation with all its file imports, sorted', () => {
    const rule = parseRule('ui -> db');
    expect(evaluateRules(mg, fg, [rule])).toEqual([
      {
        rule,
        edge: { from: 'ui', to: 'db', weight: 2 },
        files: [
          { from: 'src/ui/header.ts', to: 'src/db/client.ts' },
          { from: 'src/ui/page.ts', to: 'src/db/client.ts' },
        ],
      },
    ]);
  });

  it('"ui" does not match submodules; "ui/**" matches them (and ui itself, picomatch globstar)', () => {
    const exact = evaluateRules(mg, fg, [parseRule('ui -> db')]);
    expect(exact.map((v) => v.edge.from)).toEqual(['ui']);
    const sub = evaluateRules(mg, fg, [parseRule('ui/** -> db')]);
    expect(sub.map((v) => v.edge.from)).toEqual(['ui', 'ui/forms']);
    const onlySub = evaluateRules(mg, fg, [parseRule('ui/* -> db')]);
    expect(onlySub.map((v) => v.edge.from)).toEqual(['ui/forms']);
  });

  it('supports globs on both sides', () => {
    const v = evaluateRules(mg, fg, [parseRule('services/* -> *')]);
    expect(v.map((x) => `${x.edge.from}->${x.edge.to}`)).toEqual([
      'services/auth->db',
      'services/billing->db',
    ]);
    const w = evaluateRules(mg, fg, [parseRule('* -> services/**')]);
    expect(w.map((x) => `${x.edge.from}->${x.edge.to}`)).toEqual(['ui->services/billing']);
  });

  it('matches the (root) module literally', () => {
    const v = evaluateRules(mg, fg, [parseRule('(root) -> ui')]);
    expect(v).toHaveLength(1);
    expect(v[0]?.files).toEqual([{ from: 'src/main.ts', to: 'src/ui/page.ts' }]);
  });

  it('yields nothing for a rule that matches no edge', () => {
    expect(evaluateRules(mg, fg, [parseRule('db -> ui')])).toEqual([]);
    expect(evaluateRules(mg, fg, [parseRule('nope -> db')])).toEqual([]);
  });

  it('evaluates every rule (plan limits are applied by the Action), in rule order', () => {
    const rules = [parseRule('services/** -> db'), parseRule('ui -> db')];
    const v = evaluateRules(mg, fg, rules);
    expect(v.map((x) => [x.rule.raw, x.edge.from])).toEqual([
      ['services/** -> db', 'services/auth'],
      ['services/** -> db', 'services/billing'],
      ['ui -> db', 'ui'],
    ]);
  });

  it('returns [] with no rules', () => {
    expect(evaluateRules(mg, fg, [])).toEqual([]);
  });
});
