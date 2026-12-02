import type { ModuleGraph, ModuleId } from '../types.js';
import { compare } from './compare.js';

/** Max search steps when looking for a cycle order that follows real edges. */
const ORDER_SEARCH_BUDGET = 50_000;

/**
 * Finds module dependency cycles with Tarjan's SCC algorithm.
 *
 * Returns one entry per strongly connected component with more than one module, plus
 * one-module entries for self-loops. Each entry starts at its alphabetically smallest
 * module and, when possible, lists modules in an order where every module imports the
 * next one (and the last imports the first). The list is sorted. Deterministic.
 */
export function findCycles(graph: ModuleGraph): ModuleId[][] {
  const adjacency = buildAdjacency(graph);
  const cycles: ModuleId[][] = [];

  for (const component of stronglyConnectedComponents(adjacency)) {
    if (component.length > 1) {
      cycles.push(orderCycle(component, adjacency));
    } else {
      const only = component[0] as ModuleId;
      if (adjacency.get(only)?.includes(only)) cycles.push([only]);
    }
  }

  return cycles.sort(compareCycles);
}

/** Lexicographic comparison of two module lists (shorter prefix first). */
export function compareCycles(a: readonly ModuleId[], b: readonly ModuleId[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const c = compare(a[i] as ModuleId, b[i] as ModuleId);
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

/** Sorted, de-duplicated adjacency lists for every module and edge endpoint. */
function buildAdjacency(graph: ModuleGraph): Map<ModuleId, ModuleId[]> {
  const sets = new Map<ModuleId, Set<ModuleId>>();
  const node = (id: ModuleId): Set<ModuleId> => {
    let set = sets.get(id);
    if (!set) {
      set = new Set();
      sets.set(id, set);
    }
    return set;
  };
  for (const id of graph.modules) node(id);
  for (const { from, to } of graph.edges) {
    node(from).add(to);
    node(to);
  }
  const adjacency = new Map<ModuleId, ModuleId[]>();
  for (const id of [...sets.keys()].sort(compare)) {
    adjacency.set(id, [...(sets.get(id) ?? [])].sort(compare));
  }
  return adjacency;
}

/** Iterative Tarjan: returns every SCC, each with its modules sorted. */
function stronglyConnectedComponents(adjacency: Map<ModuleId, ModuleId[]>): ModuleId[][] {
  const index = new Map<ModuleId, number>();
  const lowlink = new Map<ModuleId, number>();
  const onStack = new Set<ModuleId>();
  const stack: ModuleId[] = [];
  const components: ModuleId[][] = [];
  let counter = 0;

  for (const root of adjacency.keys()) {
    if (index.has(root)) continue;
    // Each frame: the node and the position of the next neighbor to visit.
    const frames: Array<{ node: ModuleId; next: number }> = [{ node: root, next: 0 }];
    index.set(root, counter);
    lowlink.set(root, counter);
    counter++;
    stack.push(root);
    onStack.add(root);

    while (frames.length > 0) {
      const frame = frames[frames.length - 1] as { node: ModuleId; next: number };
      const neighbors = adjacency.get(frame.node) ?? [];
      if (frame.next < neighbors.length) {
        const w = neighbors[frame.next++] as ModuleId;
        if (!index.has(w)) {
          index.set(w, counter);
          lowlink.set(w, counter);
          counter++;
          stack.push(w);
          onStack.add(w);
          frames.push({ node: w, next: 0 });
        } else if (onStack.has(w)) {
          lowlink.set(frame.node, Math.min(lowlink.get(frame.node)!, index.get(w)!));
        }
        continue;
      }

      frames.pop();
      const v = frame.node;
      const parent = frames[frames.length - 1];
      if (parent) lowlink.set(parent.node, Math.min(lowlink.get(parent.node)!, lowlink.get(v)!));

      if (lowlink.get(v) === index.get(v)) {
        const component: ModuleId[] = [];
        let w: ModuleId;
        do {
          w = stack.pop() as ModuleId;
          onStack.delete(w);
          component.push(w);
        } while (w !== v);
        components.push(component.sort(compare));
      }
    }
  }
  return components;
}

/**
 * Orders an SCC starting at its smallest module. First tries (with a step budget) to find
 * a cycle through every module that follows real edges; otherwise falls back to the DFS
 * preorder from the smallest module, which still follows an edge from each module's parent.
 */
function orderCycle(component: ModuleId[], adjacency: Map<ModuleId, ModuleId[]>): ModuleId[] {
  const members = new Set(component);
  const start = component[0] as ModuleId;
  const inside = (id: ModuleId): ModuleId[] =>
    (adjacency.get(id) ?? []).filter((n) => members.has(n) && n !== id);

  const path: ModuleId[] = [start];
  const visited = new Set<ModuleId>([start]);
  let steps = 0;
  const search = (): boolean => {
    if (++steps > ORDER_SEARCH_BUDGET) return false;
    const last = path[path.length - 1] as ModuleId;
    if (path.length === component.length) return inside(last).includes(start);
    for (const next of inside(last)) {
      if (visited.has(next)) continue;
      visited.add(next);
      path.push(next);
      if (search()) return true;
      path.pop();
      visited.delete(next);
      if (steps > ORDER_SEARCH_BUDGET) return false;
    }
    return false;
  };
  if (search()) return path;

  const order: ModuleId[] = [];
  const seen = new Set<ModuleId>();
  const visit = (id: ModuleId): void => {
    seen.add(id);
    order.push(id);
    for (const next of inside(id)) if (!seen.has(next)) visit(next);
  };
  visit(start);
  return order;
}
