import { describe, expect, it } from 'vitest';
import type { ModuleGraph, Violation } from '../types.js';
import { renderBadge } from './badge.js';

const graph = (edges: Array<[string, string]>): ModuleGraph => ({
  modules: [...new Set(edges.flat())].sort(),
  edges: edges.map(([from, to]) => ({ from, to, weight: 1 })),
  fileToModule: {},
});

const violation = (from: string, to: string): Violation => ({
  rule: { kind: 'forbid', from, to, raw: `${from} -> ${to}` },
  edge: { from, to, weight: 1 },
  files: [],
});

describe('renderBadge', () => {
  it('is clean without violations or cycles', () => {
    expect(renderBadge(graph([['ui', 'db']]), [])).toEqual({
      schemaVersion: 1,
      label: 'architecture',
      message: 'clean',
      color: 'brightgreen',
    });
  });

  it('is clean for an empty graph', () => {
    expect(renderBadge(graph([]), []).message).toBe('clean');
  });

  it('reports violations in red, singular and plural', () => {
    const g = graph([['ui', 'db']]);
    expect(renderBadge(g, [violation('ui', 'db')])).toMatchObject({
      message: '1 violation',
      color: 'red',
    });
    expect(renderBadge(g, [violation('ui', 'db'), violation('ui', 'api')])).toMatchObject({
      message: '2 violations',
      color: 'red',
    });
  });

  it('reports cycles in yellow, singular and plural', () => {
    expect(
      renderBadge(
        graph([
          ['a', 'b'],
          ['b', 'a'],
        ]),
        [],
      ),
    ).toMatchObject({ message: '1 cycle', color: 'yellow' });
    expect(
      renderBadge(
        graph([
          ['a', 'b'],
          ['b', 'a'],
          ['c', 'd'],
          ['d', 'c'],
        ]),
        [],
      ),
    ).toMatchObject({ message: '2 cycles', color: 'yellow' });
  });

  it('prefers violations over cycles', () => {
    const cyclic = graph([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(renderBadge(cyclic, [violation('a', 'b')])).toMatchObject({
      message: '1 violation',
      color: 'red',
    });
  });

  it('is deterministic', () => {
    const g = graph([['a', 'b']]);
    expect(JSON.stringify(renderBadge(g, []))).toBe(JSON.stringify(renderBadge(g, [])));
  });
});
