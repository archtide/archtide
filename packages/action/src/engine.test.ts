import { describe, expect, it } from 'vitest';
import * as coreApi from '@archtide/core';
import { ENGINE_FUNCTIONS, loadEngine, toEngine } from './engine.js';

describe('loadEngine', () => {
  it('binds every engine function to the real @archtide/core API', async () => {
    const engine = await loadEngine();
    for (const name of ENGINE_FUNCTIONS) {
      expect(engine[name]).toBe(coreApi[name]);
    }
  });

  it('renderMermaid returns raw Mermaid source without code fences', async () => {
    const engine = await loadEngine();
    const source = engine.renderMermaid({
      modules: ['db', 'ui'],
      edges: [{ from: 'ui', to: 'db', weight: 1 }],
      fileToModule: {},
    });
    expect(source.startsWith('graph LR')).toBe(true);
    expect(source).not.toContain('```');
  });
});

describe('toEngine', () => {
  it('throws not implemented listing missing functions', () => {
    expect(() => toEngine({ loadConfig: () => undefined })).toThrow(
      /not implemented.*parseProject/,
    );
  });

  it('returns the module when every function exists', () => {
    const mod = Object.fromEntries(ENGINE_FUNCTIONS.map((name) => [name, () => undefined]));
    expect(toEngine(mod)).toBe(mod);
  });
});
