import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as api from '../src/index.js';

const SMALL = fileURLToPath(new URL('../../../fixtures/small', import.meta.url));

describe('public API', () => {
  it('exports every contract function', () => {
    for (const name of [
      'loadConfig',
      'parseProject',
      'buildModuleGraph',
      'findCycles',
      'diffGraphs',
      'evaluateRules',
      'renderMermaid',
      'injectIntoReadme',
      'renderPrComment',
      'analyze',
      'parseRule',
      'mermaidNodeIds',
    ] as const) {
      expect(typeof api[name], name).toBe('function');
    }
    expect(api.ROOT_MODULE).toBe('(root)');
    expect(api.DEFAULT_CONFIG.version).toBe(1);
    expect(new api.ConfigError([])).toBeInstanceOf(Error);
  });
});

describe('analyze', () => {
  it('runs config → parse → module graph → cycles', async () => {
    const result = await api.analyze(SMALL);
    expect(result.config).toEqual(api.loadConfig(undefined));
    expect(result.files.files.length).toBeGreaterThan(0);
    expect(result.graph).toEqual(api.buildModuleGraph(result.files, result.config));
    expect(result.cycles).toEqual(api.findCycles(result.graph));
  });

  it('applies the given archtide.yml text', async () => {
    const result = await api.analyze(SMALL, 'rules:\n  - forbid: ui -> db\n');
    expect(result.config.rules).toEqual([api.parseRule('ui -> db')]);
  });
});
