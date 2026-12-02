/**
 * T1.9a pre-release review: structural checks on the Mermaid output for edge-case graphs.
 * There is no Mermaid parser in the repo, so these assert the syntax rules the renderer
 * relies on (safe node ids, quoted labels without raw quotes, linkStyle indexes in range).
 */
import { describe, expect, it } from 'vitest';
import type { ModuleGraph } from '../types.js';
import { renderMermaid } from './mermaid.js';

const NODE_LINE = /^ {2}(m_[A-Za-z0-9_]+)\["([^"]*)"\]$/;
const EDGE_LINE = /^ {2}(m_[A-Za-z0-9_]+) -->(\|\d+\|)? (m_[A-Za-z0-9_]+)$/;
const STYLE_LINE = /^ {2}linkStyle ([\d,]+) stroke:#[0-9a-f]{6},stroke-width:3px$/;

function checkStructure(source: string): { nodes: string[]; edges: number } {
  const [header, ...rest] = source.split('\n');
  expect(header).toBe('graph LR');
  const nodes: string[] = [];
  let edges = 0;
  for (const line of rest) {
    const node = NODE_LINE.exec(line);
    if (node) {
      nodes.push(node[1] as string);
      continue;
    }
    const edge = EDGE_LINE.exec(line);
    if (edge) {
      expect(nodes).toContain(edge[1]);
      expect(nodes).toContain(edge[3]);
      edges++;
      continue;
    }
    const style = STYLE_LINE.exec(line);
    expect(style, `unexpected line: ${line}`).not.toBeNull();
    for (const i of (style?.[1] ?? '').split(',').map(Number)) expect(i).toBeLessThan(edges);
  }
  expect(new Set(nodes).size).toBe(nodes.length);
  return { nodes, edges };
}

describe('review: Mermaid edge cases', () => {
  it('empty graph renders a bare header', () => {
    expect(renderMermaid({ modules: [], edges: [], fileToModule: {} })).toBe('graph LR');
  });

  it('single module renders one node', () => {
    const out = checkStructure(renderMermaid({ modules: ['(root)'], edges: [], fileToModule: {} }));
    expect(out.nodes).toEqual(['m__root_']);
  });

  it('special characters, reserved words and colliding ids stay valid and unique', () => {
    const modules = [
      'end',
      '1st',
      'a-b',
      'a_b',
      'a_b_2',
      'say "hi"',
      'émoji 🚀',
      'x/y z',
      '(root)',
    ];
    const graph: ModuleGraph = {
      modules,
      edges: [
        { from: 'a-b', to: 'a_b', weight: 2 },
        { from: 'end', to: 'say "hi"', weight: 1 },
        { from: 'say "hi"', to: 'end', weight: 1 },
      ],
      fileToModule: {},
    };
    const source = renderMermaid(graph, {
      highlight: {
        addedEdges: [{ from: 'a-b', to: 'a_b', weight: 2 }],
        removedEdges: [],
        newCycles: [['end', 'say "hi"']],
        addedModules: [],
        removedModules: [],
      },
    });
    const { nodes, edges } = checkStructure(source);
    expect(nodes).toHaveLength(modules.length);
    expect(edges).toBe(3);
    expect(source).toContain('#quot;hi#quot;');
  });

  it('is independent of input order', () => {
    const a: ModuleGraph = {
      modules: ['b', 'a', 'c'],
      edges: [
        { from: 'c', to: 'a', weight: 1 },
        { from: 'a', to: 'b', weight: 3 },
      ],
      fileToModule: {},
    };
    const b: ModuleGraph = {
      ...a,
      modules: [...a.modules].reverse(),
      edges: [...a.edges].reverse(),
    };
    expect(renderMermaid(b)).toBe(renderMermaid(a));
  });
});
