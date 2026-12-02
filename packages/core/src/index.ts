// Public API of @archtide/core.
export type {
  FilePath,
  ModuleId,
  FileGraph,
  ModuleEdge,
  ModuleGraph,
  GraphDiff,
  Rule,
  Violation,
  ArchtideConfig,
} from './types.js';

export { parseProject } from './parser/index.js';
export {
  loadConfig,
  parseRule,
  ConfigError,
  DEFAULT_CONFIG,
  type ConfigIssue,
} from './config/index.js';
export {
  buildModuleGraph,
  resolveRoot,
  usesWorkspaceModules,
  ROOT_MODULE,
} from './modules/index.js';
export { findCycles, diffGraphs } from './analysis/index.js';
export { evaluateRules } from './rules/index.js';
export {
  renderMermaid,
  mermaidNodeIds,
  ADDED_EDGE_STYLE,
  CYCLE_EDGE_STYLE,
  type RenderMermaidOptions,
  injectIntoReadme,
  README_START_MARKER,
  README_END_MARKER,
  renderPrComment,
  renderBadge,
  PR_COMMENT_MARKER,
  GITHUB_COMMENT_LIMIT,
  MAX_VIOLATION_FILES,
  MAX_SECTION_ITEMS,
} from './render/index.js';
export { analyze, type AnalysisResult } from './analyze.js';
