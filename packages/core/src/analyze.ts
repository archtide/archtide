import { findCycles } from './analysis/index.js';
import { loadConfig } from './config/index.js';
import { buildModuleGraph } from './modules/index.js';
import { parseProject } from './parser/index.js';
import type { FileGraph, ArchtideConfig, ModuleGraph, ModuleId } from './types.js';

export interface AnalysisResult {
  config: ArchtideConfig;
  files: FileGraph;
  graph: ModuleGraph;
  cycles: ModuleId[][];
}

/**
 * Convenience pipeline: `loadConfig` → `parseProject` → `buildModuleGraph` → `findCycles`.
 * `configYaml` is the text of `archtide.yml` (`undefined` = defaults).
 */
export async function analyze(rootDir: string, configYaml?: string): Promise<AnalysisResult> {
  const config = loadConfig(configYaml);
  const files = await parseProject(rootDir, config);
  const graph = buildModuleGraph(files, config);
  return { config, files, graph, cycles: findCycles(graph) };
}
