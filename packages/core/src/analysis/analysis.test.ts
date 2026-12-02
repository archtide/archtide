import { describe, expect, it } from 'vitest';
import type { ModuleEdge, ModuleGraph } from '../types.js';
import { diffGraphs, findCycles } from './index.js';

/** Builds a ModuleGraph from `[from, to, weight?]` triples; modules = endpoints + `extra`. */
function graph(edges: Array<[string, string, number?]>, extra: string[] = []): ModuleGraph {
  const list: ModuleEdge[] = edges.map(([from, to, weight]) => ({ from, to, weight: weight ?? 1 }));
  const modules = [...new Set([...extra, ...list.flatMap((e) => [e.from, e.to])])].sort();
  return { modules, edges: list, fileToModule: {} };
}

describe('findCycles', () => {
  it('returns [] for an acyclic graph', () => {
    expect(
      findCycles(
        graph([
          ['ui', 'services'],
          ['services', 'db'],
          ['ui', 'db'],
        ]),
      ),
    ).toEqual([]);
  });

  it('returns [] for an empty graph', () => {
    expect(findCycles(graph([], ['ui']))).toEqual([]);
  });

  it('finds a 2-cycle starting at the alphabetically smallest module', () => {
    expect(
      findCycles(
        graph([
          ['ui', 'services'],
          ['services', 'ui'],
        ]),
      ),
    ).toEqual([['services', 'ui']]);
  });

  it('finds a 3-cycle in edge order', () => {
    // c -> a -> b -> c, rotated to start at "a".
    expect(
      findCycles(
        graph([
          ['c', 'a'],
          ['a', 'b'],
          ['b', 'c'],
        ]),
      ),
    ).toEqual([['a', 'b', 'c']]);
    // a -> c -> b -> a: order follows the edges, not the alphabet.
    expect(
      findCycles(
        graph([
          ['a', 'c'],
          ['c', 'b'],
          ['b', 'a'],
        ]),
      ),
    ).toEqual([['a', 'c', 'b']]);
  });

  it('finds two separate cycles, sorted', () => {
    const g = graph([
      ['x', 'y'],
      ['y', 'x'],
      ['b', 'a'],
      ['a', 'b'],
      ['a', 'x'], // bridge between the two SCCs does not merge them
      ['m', 'n'],
    ]);
    expect(findCycles(g)).toEqual([
      ['a', 'b'],
      ['x', 'y'],
    ]);
  });

  it('reports a self-loop as a one-module cycle', () => {
    expect(
      findCycles(
        graph([
          ['a', 'a'],
          ['a', 'b'],
        ]),
      ),
    ).toEqual([['a']]);
  });

  it('returns one entry per SCC even when it contains several cycles', () => {
    // a <-> b and b <-> c form a single SCC {a, b, c} with no Hamiltonian cycle.
    const cycles = findCycles(
      graph([
        ['a', 'b'],
        ['b', 'a'],
        ['b', 'c'],
        ['c', 'b'],
      ]),
    );
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.[0]).toBe('a');
    expect([...(cycles[0] ?? [])].sort()).toEqual(['a', 'b', 'c']);
  });

  it('is deterministic regardless of edge order', () => {
    const edges: Array<[string, string]> = [
      ['d', 'e'],
      ['e', 'f'],
      ['f', 'd'],
      ['b', 'a'],
      ['a', 'b'],
    ];
    const expected = findCycles(graph(edges));
    expect(findCycles(graph([...edges].reverse()))).toEqual(expected);
    expect(expected).toEqual([
      ['a', 'b'],
      ['d', 'e', 'f'],
    ]);
  });
});

describe('diffGraphs', () => {
  it('returns an empty diff for identical graphs', () => {
    const g = graph([['ui', 'db', 3]]);
    expect(diffGraphs(g, g)).toEqual({
      addedEdges: [],
      removedEdges: [],
      newCycles: [],
      addedModules: [],
      removedModules: [],
    });
  });

  it('detects added/removed edges and modules, sorted, with the right weights', () => {
    const base = graph([
      ['ui', 'db', 2],
      ['ui', 'services', 5],
      ['legacy', 'db', 1],
    ]);
    const head = graph([
      ['ui', 'services', 9],
      ['api', 'db', 4],
      ['ui', 'api', 1],
      ['api', 'auth', 2],
    ]);
    expect(diffGraphs(base, head)).toEqual({
      addedEdges: [
        { from: 'api', to: 'auth', weight: 2 },
        { from: 'api', to: 'db', weight: 4 },
        { from: 'ui', to: 'api', weight: 1 },
      ],
      removedEdges: [
        { from: 'legacy', to: 'db', weight: 1 },
        { from: 'ui', to: 'db', weight: 2 },
      ],
      newCycles: [],
      addedModules: ['api', 'auth'],
      removedModules: ['legacy'],
    });
  });

  it('treats a weight change alone as no change', () => {
    const d = diffGraphs(graph([['ui', 'db', 1]]), graph([['ui', 'db', 7]]));
    expect(d.addedEdges).toEqual([]);
    expect(d.removedEdges).toEqual([]);
  });

  it('reports only cycles that are new in head', () => {
    const base = graph([
      ['ui', 'services'],
      ['services', 'ui'],
      ['a', 'b'],
    ]);
    const head = graph([
      ['services', 'ui'],
      ['ui', 'services'],
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(diffGraphs(base, head).newCycles).toEqual([['a', 'b']]);
  });

  it('matches cycles by module set, not by order', () => {
    const base = graph([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
    ]);
    const head = graph([
      ['a', 'c'],
      ['c', 'b'],
      ['b', 'a'],
    ]);
    expect(diffGraphs(base, head).newCycles).toEqual([]);
  });

  it('reports a cycle that grew to include a new module as new', () => {
    const base = graph([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    const head = graph([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'a'],
    ]);
    expect(diffGraphs(base, head).newCycles).toEqual([['a', 'b', 'c']]);
  });
});
