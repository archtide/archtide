import type { GraphDiff, ModuleEdge, ModuleId, Violation } from '../types.js';

export const PR_COMMENT_MARKER = '<!-- archtide:comment -->';
/** GitHub rejects issue/PR comments longer than this. */
export const GITHUB_COMMENT_LIMIT = 65_536;
/** Max file pairs listed per violation before "+N more". */
export const MAX_VIOLATION_FILES = 10;
/** Max items per list section before "+N more" (keeps huge diffs readable and bounded). */
export const MAX_SECTION_ITEMS = 100;

const DIAGRAM_SUMMARY = '<details><summary>Architecture diagram</summary>';
const DIAGRAM_OMITTED_NOTE =
  '_The diagram was omitted because it does not fit in a GitHub comment._';
const TRUNCATED_NOTE = '\n\n_Comment truncated: it exceeded the GitHub comment size limit._\n';

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byPair = (a: { from: string; to: string }, b: { from: string; to: string }): number =>
  compare(a.from, b.from) || compare(a.to, b.to);
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Inline code span that survives backticks in the content. */
function code(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  const pad = runs.length > 0 ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const edgeText = (e: ModuleEdge): string =>
  `${code(e.from)} → ${code(e.to)} (${plural(e.weight, 'import')})`;

function limited(items: string[], max: number, indent = ''): string[] {
  if (items.length <= max) return items;
  return [...items.slice(0, max), `${indent}- +${items.length - max} more`];
}

function section(title: string, items: string[]): string[] {
  if (items.length === 0) return [];
  return [`### ${title}`, '', ...limited(items, MAX_SECTION_ITEMS), ''];
}

function verdict(diff: GraphDiff, violations: Violation[]): string {
  if (violations.length > 0) return `❌ ${plural(violations.length, 'rule violation')}`;
  const deps = diff.addedEdges.length + diff.removedEdges.length;
  if (deps > 0) return `🟡 ${plural(deps, 'dependency change')}`;
  const modules = diff.addedModules.length + diff.removedModules.length;
  if (modules > 0) return `🟡 ${plural(modules, 'module change')}`;
  return '✅ No architecture changes';
}

function violationItem(v: Violation): string {
  const files = [...v.files].sort(byPair).map((f) => `  - ${code(f.from)} → ${code(f.to)}`);
  return [
    `- ${code(v.rule.raw)}: ${edgeText(v.edge)}`,
    ...limited(files, MAX_VIOLATION_FILES, '  '),
  ].join('\n');
}

function cycleItem(cycle: ModuleId[]): string {
  const closed = cycle.length > 1 && cycle[0] === cycle[cycle.length - 1];
  const nodes = closed || cycle.length === 0 ? cycle : [...cycle, cycle[0] as ModuleId];
  return `- ${code(nodes.join(' → '))}`;
}

/** Cuts `text` to at most `max` UTF-16 units without splitting a surrogate pair. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const unit = text.charCodeAt(max - 1);
  const end = unit >= 0xd800 && unit <= 0xdbff ? max - 1 : max;
  return text.slice(0, end);
}

function details(content: string[]): string {
  return [DIAGRAM_SUMMARY, '', ...content, '', '</details>', ''].join('\n');
}

export interface RenderPrCommentOptions {
  /**
   * Violations that already existed on the base branch. They are listed as information in an
   * `Existing violations (not blocking)` section and never change the verdict.
   */
  existingViolations?: Violation[];
  /** Extra Markdown paragraphs rendered after the sections, before the diagram. */
  notes?: string[];
}

/**
 * Renders the PR comment Markdown. The first line is the archtide comment marker so the
 * Action can update its previous comment. `violations` are the blocking ones (added by the PR).
 * The result never exceeds GitHub's comment limit.
 */
export function renderPrComment(
  diff: GraphDiff,
  violations: Violation[],
  mermaid: string,
  opts: RenderPrCommentOptions = {},
): string {
  const moduleItems = (ms: ModuleId[]): string[] =>
    [...ms].sort(compare).map((m) => `- ${code(m)}`);
  const edgeItems = (es: ModuleEdge[]): string[] =>
    [...es].sort(byPair).map((e) => `- ${edgeText(e)}`);

  const body = [
    PR_COMMENT_MARKER,
    `## ${verdict(diff, violations)}`,
    '',
    ...section('Rule violations', violations.map(violationItem)),
    ...section('New dependencies', edgeItems(diff.addedEdges)),
    ...section('Removed dependencies', edgeItems(diff.removedEdges)),
    ...section('New cycles', diff.newCycles.map(cycleItem)),
    ...section('New modules', moduleItems(diff.addedModules)),
    ...section('Removed modules', moduleItems(diff.removedModules)),
    ...section(
      'Existing violations (not blocking)',
      (opts.existingViolations ?? []).map(violationItem),
    ),
  ].join('\n');
  // Notes are kept out of the truncatable body so they survive truncation.
  const notes = (opts.notes ?? []).map((note) => `${note}\n`).join('\n');

  const source = mermaid.replace(/\s+$/, '');
  if (source === '') {
    const plain = `${(notes ? `${body}\n${notes}` : body).replace(/\n+$/, '')}\n`;
    if (plain.length <= GITHUB_COMMENT_LIMIT) return plain;
  } else {
    const head = notes ? `${body}\n${notes}` : body;
    const full = `${head}\n${details(['```mermaid', source, '```'])}`;
    if (full.length <= GITHUB_COMMENT_LIMIT) return full;
    const omitted = `${head}\n${details([DIAGRAM_OMITTED_NOTE])}`;
    if (omitted.length <= GITHUB_COMMENT_LIMIT) return omitted;
  }
  const tail = notes ? `\n${notes}` : '';
  return (
    truncate(body, GITHUB_COMMENT_LIMIT - TRUNCATED_NOTE.length - tail.length) +
    TRUNCATED_NOTE +
    tail
  );
}
