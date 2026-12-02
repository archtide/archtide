import type { GraphDiff, ModuleEdge, ModuleGraph, ModuleId } from '../types.js';

export interface RenderMermaidOptions {
  /** Highlights added edges (green) and edges that belong to a new cycle (red, wins over green). */
  highlight?: GraphDiff;
}

export const ADDED_EDGE_STYLE = 'stroke:#2da44e,stroke-width:3px';
export const CYCLE_EDGE_STYLE = 'stroke:#cf222e,stroke-width:3px';

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const edgeKey = (from: ModuleId, to: ModuleId): string => JSON.stringify([from, to]);

/**
 * Builds a deterministic ModuleId → Mermaid node id map.
 * Ids are sanitized (`[^A-Za-z0-9_]` → `_`), prefixed with `m_` (avoids leading
 * digits and reserved words such as `end`) and disambiguated with a numeric suffix.
 */
export function mermaidNodeIds(modules: readonly ModuleId[]): Map<ModuleId, string> {
  const ids = new Map<ModuleId, string>();
  const used = new Set<string>();
  for (const module of [...new Set(modules)].sort(compare)) {
    const base = `m_${module.replace(/[^A-Za-z0-9_]/g, '_')}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
    used.add(id);
    ids.set(module, id);
  }
  return ids;
}

function escapeLabel(label: string): string {
  return label.replace(/"/g, '#quot;');
}

/** Directed edge keys of a cycle given as [a, b, c] (or closed as [a, b, c, a]). */
export function cycleEdgeKeys(cycle: readonly ModuleId[]): string[] {
  const closed = cycle.length > 1 && cycle[0] === cycle[cycle.length - 1];
  const nodes = closed ? cycle.slice(0, -1) : cycle;
  return nodes.map((from, i) => edgeKey(from, nodes[(i + 1) % nodes.length] as ModuleId));
}

/** Renders a module graph as raw Mermaid source (`graph LR`, no code fences). */
export function renderMermaid(graph: ModuleGraph, opts: RenderMermaidOptions = {}): string {
  const edges: ModuleEdge[] = [...graph.edges].sort(
    (a, b) => compare(a.from, b.from) || compare(a.to, b.to),
  );
  const ids = mermaidNodeIds([...graph.modules, ...edges.flatMap((e) => [e.from, e.to])]);

  const lines = ['graph LR'];
  for (const [module, id] of ids) lines.push(`  ${id}["${escapeLabel(module)}"]`);

  const added = new Set((opts.highlight?.addedEdges ?? []).map((e) => edgeKey(e.from, e.to)));
  const cyclic = new Set((opts.highlight?.newCycles ?? []).flatMap(cycleEdgeKeys));
  const green: number[] = [];
  const red: number[] = [];

  edges.forEach((edge, index) => {
    const arrow = edge.weight > 1 ? `-->|${edge.weight}|` : '-->';
    lines.push(`  ${ids.get(edge.from)} ${arrow} ${ids.get(edge.to)}`);
    const key = edgeKey(edge.from, edge.to);
    if (cyclic.has(key)) red.push(index);
    else if (added.has(key)) green.push(index);
  });

  if (green.length > 0) lines.push(`  linkStyle ${green.join(',')} ${ADDED_EDGE_STYLE}`);
  if (red.length > 0) lines.push(`  linkStyle ${red.join(',')} ${CYCLE_EDGE_STYLE}`);
  return lines.join('\n');
}
