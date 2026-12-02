import * as coreApi from '@archtide/core';
import type {
  FileGraph,
  GraphDiff,
  ArchtideConfig,
  ModuleGraph,
  ModuleId,
  Rule,
  Violation,
} from '@archtide/core';

/**
 * The public API of `@archtide/core`, exactly as defined in the type contract
 * (conventions skill). Everything in the Action receives an `Engine`
 * by injection so it can be tested with mocks.
 */
export interface Engine {
  loadConfig(yamlText: string | undefined): ArchtideConfig;
  parseProject(rootDir: string, config: ArchtideConfig): Promise<FileGraph>;
  buildModuleGraph(files: FileGraph, config: ArchtideConfig): ModuleGraph;
  findCycles(graph: ModuleGraph): ModuleId[][];
  diffGraphs(base: ModuleGraph, head: ModuleGraph): GraphDiff;
  evaluateRules(graph: ModuleGraph, files: FileGraph, rules: Rule[]): Violation[];
  renderMermaid(graph: ModuleGraph, opts?: { highlight?: GraphDiff }): string;
  injectIntoReadme(readme: string, block: string): string;
  renderPrComment(
    diff: GraphDiff,
    violations: Violation[],
    mermaid: string,
    opts?: { existingViolations?: Violation[]; notes?: string[] },
  ): string;
  renderBadge(
    graph: ModuleGraph,
    violations: Violation[],
  ): { schemaVersion: 1; label: string; message: string; color: string };
}

export const ENGINE_FUNCTIONS = [
  'loadConfig',
  'parseProject',
  'buildModuleGraph',
  'findCycles',
  'diffGraphs',
  'evaluateRules',
  'renderMermaid',
  'injectIntoReadme',
  'renderPrComment',
  'renderBadge',
] as const satisfies ReadonlyArray<keyof Engine>;

/**
 * Checks that a module namespace exposes every engine function and returns it typed as `Engine`.
 * Throws a `not implemented` error naming the missing functions otherwise.
 */
export function toEngine(mod: Record<string, unknown>): Engine {
  const missing = ENGINE_FUNCTIONS.filter((name) => typeof mod[name] !== 'function');
  if (missing.length > 0) {
    throw new Error(`@archtide/core engine not implemented yet (missing: ${missing.join(', ')}).`);
  }
  return mod as unknown as Engine;
}

/** The real engine. The annotation makes the type checker verify core against `Engine`. */
const realEngine: Engine = {
  loadConfig: coreApi.loadConfig,
  parseProject: coreApi.parseProject,
  buildModuleGraph: coreApi.buildModuleGraph,
  findCycles: coreApi.findCycles,
  diffGraphs: coreApi.diffGraphs,
  evaluateRules: coreApi.evaluateRules,
  renderMermaid: coreApi.renderMermaid,
  injectIntoReadme: coreApi.injectIntoReadme,
  renderPrComment: coreApi.renderPrComment,
  renderBadge: coreApi.renderBadge,
};

/** Returns the real engine from `@archtide/core` (statically bound). */
export async function loadEngine(): Promise<Engine> {
  return realEngine;
}
