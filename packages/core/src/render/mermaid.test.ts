import { describe, expect, it } from 'vitest';
import type { GraphDiff, ModuleGraph } from '../types.js';
import { mermaidNodeIds, renderMermaid } from './mermaid.js';

const emptyDiff: GraphDiff = {
  addedEdges: [],
  removedEdges: [],
  newCycles: [],
  addedModules: [],
  removedModules: [],
};

const graph: ModuleGraph = {
  modules: ['ui', 'db', 'services/billing'],
  edges: [
    { from: 'ui', to: 'services/billing', weight: 3 },
    { from: 'services/billing', to: 'db', weight: 1 },
    { from: 'db', to: 'ui', weight: 1 },
  ],
  fileToModule: {},
};

describe('renderMermaid', () => {
  it('renders sorted nodes and edges, with weight labels only when > 1', () => {
    expect(renderMermaid(graph)).toBe(
      [
        'graph LR',
        '  m_db["db"]',
        '  m_services_billing["services/billing"]',
        '  m_ui["ui"]',
        '  m_db --> m_ui',
        '  m_services_billing --> m_db',
        '  m_ui -->|3| m_services_billing',
      ].join('\n'),
    );
  });

  it('is deterministic regardless of input order', () => {
    const shuffled: ModuleGraph = {
      ...graph,
      modules: [...graph.modules].reverse(),
      edges: [...graph.edges].reverse(),
    };
    expect(renderMermaid(shuffled)).toBe(renderMermaid(graph));
  });

  it('renders an empty graph', () => {
    expect(renderMermaid({ modules: [], edges: [], fileToModule: {} })).toBe('graph LR');
  });

  it('escapes quotes in labels and prefixes ids that start with digits or are keywords', () => {
    const g: ModuleGraph = {
      modules: ['2fa', 'end', 'we"ird'],
      edges: [],
      fileToModule: {},
    };
    expect(renderMermaid(g)).toBe(
      ['graph LR', '  m_2fa["2fa"]', '  m_end["end"]', '  m_we_ird["we#quot;ird"]'].join('\n'),
    );
  });

  it('includes modules that only appear in edges', () => {
    const g: ModuleGraph = {
      modules: ['a'],
      edges: [{ from: 'a', to: '(root)', weight: 2 }],
      fileToModule: {},
    };
    expect(renderMermaid(g)).toBe(
      ['graph LR', '  m__root_["(root)"]', '  m_a["a"]', '  m_a -->|2| m__root_'].join('\n'),
    );
  });

  it('highlights added edges green and new-cycle edges red (red wins)', () => {
    const highlight: GraphDiff = {
      ...emptyDiff,
      addedEdges: [
        { from: 'db', to: 'ui', weight: 1 },
        { from: 'ui', to: 'services/billing', weight: 3 },
      ],
      newCycles: [['db', 'ui', 'services/billing']],
    };
    const g: ModuleGraph = {
      ...graph,
      modules: [...graph.modules, 'api'],
      edges: [...graph.edges, { from: 'api', to: 'db', weight: 1 }],
    };
    expect(renderMermaid(g, { highlight })).toBe(
      [
        'graph LR',
        '  m_api["api"]',
        '  m_db["db"]',
        '  m_services_billing["services/billing"]',
        '  m_ui["ui"]',
        '  m_api --> m_db',
        '  m_db --> m_ui',
        '  m_services_billing --> m_db',
        '  m_ui -->|3| m_services_billing',
        '  linkStyle 1,2,3 stroke:#cf222e,stroke-width:3px',
      ].join('\n'),
    );
  });

  it('emits a green linkStyle for added edges outside cycles and accepts closed cycles', () => {
    const g: ModuleGraph = {
      modules: ['a', 'b', 'c'],
      edges: [
        { from: 'a', to: 'b', weight: 1 },
        { from: 'b', to: 'a', weight: 1 },
        { from: 'b', to: 'c', weight: 1 },
      ],
      fileToModule: {},
    };
    const highlight: GraphDiff = {
      ...emptyDiff,
      addedEdges: [
        { from: 'b', to: 'a', weight: 1 },
        { from: 'b', to: 'c', weight: 1 },
      ],
      newCycles: [['a', 'b', 'a']],
    };
    expect(renderMermaid(g, { highlight })).toBe(
      [
        'graph LR',
        '  m_a["a"]',
        '  m_b["b"]',
        '  m_c["c"]',
        '  m_a --> m_b',
        '  m_b --> m_a',
        '  m_b --> m_c',
        '  linkStyle 2 stroke:#2da44e,stroke-width:3px',
        '  linkStyle 0,1 stroke:#cf222e,stroke-width:3px',
      ].join('\n'),
    );
  });
});

describe('mermaidNodeIds', () => {
  it('disambiguates ids that collide after sanitizing', () => {
    expect([...mermaidNodeIds(['a-b', 'a/b', 'a_b', 'a_b_2'])]).toEqual([
      ['a-b', 'm_a_b'],
      ['a/b', 'm_a_b_2'],
      ['a_b', 'm_a_b_3'],
      ['a_b_2', 'm_a_b_2_2'],
    ]);
  });
});
