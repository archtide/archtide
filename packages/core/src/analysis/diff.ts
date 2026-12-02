import type { GraphDiff, ModuleEdge, ModuleGraph, ModuleId } from '../types.js';
import { compare } from './compare.js';
import { compareCycles, findCycles } from './cycles.js';

const edgeKey = (e: ModuleEdge): string => `${e.from}\u0000${e.to}`;
const cycleKey = (cycle: readonly ModuleId[]): string => [...cycle].sort(compare).join('\u0000');
const compareEdges = (a: ModuleEdge, b: ModuleEdge): number =>
  compare(a.from, b.from) || compare(a.to, b.to);

/**
 * Compares two module graphs. Edges are matched by (from, to): a weight change alone is
 * not a change. Added edges carry the head weight, removed edges the base weight.
 * `newCycles` are head cycles whose module set matches no base cycle. All arrays sorted.
 */
export function diffGraphs(base: ModuleGraph, head: ModuleGraph): GraphDiff {
  const baseEdges = new Set(base.edges.map(edgeKey));
  const headEdges = new Set(head.edges.map(edgeKey));
  const baseModules = new Set(base.modules);
  const headModules = new Set(head.modules);
  const baseCycles = new Set(findCycles(base).map(cycleKey));

  return {
    addedEdges: head.edges
      .filter((e) => !baseEdges.has(edgeKey(e)))
      .map((e) => ({ ...e }))
      .sort(compareEdges),
    removedEdges: base.edges
      .filter((e) => !headEdges.has(edgeKey(e)))
      .map((e) => ({ ...e }))
      .sort(compareEdges),
    newCycles: findCycles(head)
      .filter((c) => !baseCycles.has(cycleKey(c)))
      .sort(compareCycles),
    addedModules: [...headModules].filter((m) => !baseModules.has(m)).sort(compare),
    removedModules: [...baseModules].filter((m) => !headModules.has(m)).sort(compare),
  };
}
