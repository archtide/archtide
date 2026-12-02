import picomatch from 'picomatch';
import type { FileGraph, FilePath, ModuleGraph, ModuleId, Rule, Violation } from '../types.js';

type FileImport = { from: FilePath; to: FilePath };

/** Code-unit comparison: stable across locales and Node versions (unlike localeCompare). */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Matcher for a module glob. `ui` matches only `ui`; `ui/**` matches `ui` and its
 * submodules (picomatch globstar); `ui/*` only direct submodules; `*` any top-level module. A pattern equal to the ModuleId always matches, so ids
 * with glob characters such as `(root)` can be named literally.
 */
function moduleMatcher(pattern: string): (id: ModuleId) => boolean {
  const isMatch = picomatch(pattern, { dot: true });
  return (id) => id === pattern || isMatch(id);
}

/**
 * Evaluates `forbid` rules against the module graph. Every edge whose `from` and `to`
 * match a rule's globs is a violation, listing the file imports behind it (sorted).
 * All rules are evaluated: plan limits are applied by the Action, not here.
 * Output order: rule order, then edges by (from, to).
 */
export function evaluateRules(graph: ModuleGraph, files: FileGraph, rules: Rule[]): Violation[] {
  if (rules.length === 0) return [];

  // Group file imports by the module edge they produce (computed once for all rules).
  const importsByEdge = new Map<string, FileImport[]>();
  for (const { from, to } of files.imports) {
    const a = graph.fileToModule[from];
    const b = graph.fileToModule[to];
    if (a === undefined || b === undefined) continue;
    const key = `${a}\u0000${b}`;
    const list = importsByEdge.get(key);
    if (list) list.push({ from, to });
    else importsByEdge.set(key, [{ from, to }]);
  }

  const edges = [...graph.edges].sort((x, y) => compare(x.from, y.from) || compare(x.to, y.to));
  const violations: Violation[] = [];

  for (const rule of rules) {
    const fromMatches = moduleMatcher(rule.from);
    const toMatches = moduleMatcher(rule.to);
    for (const edge of edges) {
      if (!fromMatches(edge.from) || !toMatches(edge.to)) continue;
      violations.push({
        rule,
        edge: { ...edge },
        files: uniqueSorted(importsByEdge.get(`${edge.from}\u0000${edge.to}`) ?? []),
      });
    }
  }
  return violations;
}

function uniqueSorted(list: FileImport[]): FileImport[] {
  const seen = new Set<string>();
  const out: FileImport[] = [];
  for (const item of list) {
    const key = `${item.from}\u0000${item.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...item });
  }
  return out.sort((x, y) => compare(x.from, y.from) || compare(x.to, y.to));
}
