import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ArchtideConfig, ModuleEdge, ModuleGraph } from './index.js';

describe('@archtide/core types', () => {
  it('builds a ModuleGraph that matches the contract', () => {
    const edge: ModuleEdge = { from: 'ui', to: 'db', weight: 2 };
    const graph: ModuleGraph = {
      modules: ['db', 'ui'],
      edges: [edge],
      fileToModule: { 'src/ui/a.ts': 'ui', 'src/db/b.ts': 'db' },
    };
    expect(graph.edges).toHaveLength(1);
    expectTypeOf<ArchtideConfig['version']>().toEqualTypeOf<1>();
  });
});
