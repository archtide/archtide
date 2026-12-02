import { describe, expect, it } from 'vitest';
import type { GraphDiff, Violation } from '../types.js';
import { GITHUB_COMMENT_LIMIT, PR_COMMENT_MARKER, renderPrComment } from './prComment.js';

const emptyDiff: GraphDiff = {
  addedEdges: [],
  removedEdges: [],
  newCycles: [],
  addedModules: [],
  removedModules: [],
};

const mermaid = 'graph LR\n  m_a["a"]';

const diagram = [
  '<details><summary>Architecture diagram</summary>',
  '',
  '```mermaid',
  'graph LR',
  '  m_a["a"]',
  '```',
  '',
  '</details>',
  '',
];

describe('renderPrComment', () => {
  it('renders a clean verdict when nothing changed', () => {
    expect(renderPrComment(emptyDiff, [], mermaid)).toBe(
      [PR_COMMENT_MARKER, '## ✅ No architecture changes', '', ...diagram].join('\n'),
    );
  });

  it('omits the diagram section when the mermaid source is empty', () => {
    expect(renderPrComment(emptyDiff, [], '')).toBe(
      `${PR_COMMENT_MARKER}\n## ✅ No architecture changes\n`,
    );
  });

  it('renders every non-empty section with a dependency-change verdict', () => {
    const diff: GraphDiff = {
      addedEdges: [
        { from: 'ui', to: 'services', weight: 2 },
        { from: 'services', to: 'ui', weight: 1 },
      ],
      removedEdges: [{ from: 'ui', to: 'legacy', weight: 4 }],
      newCycles: [['services', 'ui']],
      addedModules: ['services'],
      removedModules: ['legacy'],
    };
    expect(renderPrComment(diff, [], mermaid)).toBe(
      [
        PR_COMMENT_MARKER,
        '## 🟡 3 dependency changes',
        '',
        '### New dependencies',
        '',
        '- `services` → `ui` (1 import)',
        '- `ui` → `services` (2 imports)',
        '',
        '### Removed dependencies',
        '',
        '- `ui` → `legacy` (4 imports)',
        '',
        '### New cycles',
        '',
        '- `services → ui → services`',
        '',
        '### New modules',
        '',
        '- `services`',
        '',
        '### Removed modules',
        '',
        '- `legacy`',
        '',
        ...diagram,
      ].join('\n'),
    );
  });

  it('uses a module-change verdict when only modules changed', () => {
    const diff: GraphDiff = { ...emptyDiff, addedModules: ['new'] };
    expect(renderPrComment(diff, [], '')).toBe(
      [PR_COMMENT_MARKER, '## 🟡 1 module change', '', '### New modules', '', '- `new`', ''].join(
        '\n',
      ),
    );
  });

  it('renders violations with at most 10 file pairs and a "+N more" line', () => {
    const files = Array.from({ length: 12 }, (_, i) => ({
      from: `src/ui/f${String(i).padStart(2, '0')}.ts`,
      to: 'src/db/index.ts',
    }));
    const violations: Violation[] = [
      {
        rule: { kind: 'forbid', from: 'ui', to: 'db', raw: 'ui -> db' },
        edge: { from: 'ui', to: 'db', weight: 12 },
        files,
      },
    ];
    const diff: GraphDiff = { ...emptyDiff, addedEdges: [{ from: 'ui', to: 'db', weight: 12 }] };
    expect(renderPrComment(diff, violations, mermaid)).toBe(
      [
        PR_COMMENT_MARKER,
        '## ❌ 1 rule violation',
        '',
        '### Rule violations',
        '',
        '- `ui -> db`: `ui` → `db` (12 imports)',
        ...files.slice(0, 10).map((f) => `  - \`${f.from}\` → \`${f.to}\``),
        '  - +2 more',
        '',
        '### New dependencies',
        '',
        '- `ui` → `db` (12 imports)',
        '',
        ...diagram,
      ].join('\n'),
    );
  });

  it('keeps backticks in names readable', () => {
    const diff: GraphDiff = { ...emptyDiff, addedModules: ['we`ird'] };
    expect(renderPrComment(diff, [], '')).toContain('- `` we`ird ``');
  });

  it('replaces a too-large diagram with a note to stay under the GitHub limit', () => {
    const huge = `graph LR\n${'  m_a --> m_b\n'.repeat(6000)}`;
    const out = renderPrComment(emptyDiff, [], huge);
    expect(out.length).toBeLessThanOrEqual(GITHUB_COMMENT_LIMIT);
    expect(out).toBe(
      [
        PR_COMMENT_MARKER,
        '## ✅ No architecture changes',
        '',
        '<details><summary>Architecture diagram</summary>',
        '',
        '_The diagram was omitted because it does not fit in a GitHub comment._',
        '',
        '</details>',
        '',
      ].join('\n'),
    );
  });

  it('caps huge sections and never exceeds the GitHub limit', () => {
    const name = 'x'.repeat(2000);
    const diff: GraphDiff = {
      ...emptyDiff,
      addedModules: Array.from({ length: 150 }, (_, i) => `${name}${String(i).padStart(3, '0')}`),
    };
    const out = renderPrComment(diff, [], mermaid);
    expect(out.length).toBeLessThanOrEqual(GITHUB_COMMENT_LIMIT);
    expect(out.startsWith(`${PR_COMMENT_MARKER}\n## 🟡 150 module changes\n`)).toBe(true);
    expect(out.endsWith('_Comment truncated: it exceeded the GitHub comment size limit._\n')).toBe(
      true,
    );
  });

  it('lists existing violations as not blocking without changing the verdict', () => {
    const existing: Violation[] = [
      {
        rule: { kind: 'forbid', from: 'ui', to: 'db', raw: 'ui -> db' },
        edge: { from: 'ui', to: 'db', weight: 1 },
        files: [{ from: 'src/ui/a.ts', to: 'src/db/b.ts' }],
      },
    ];
    expect(renderPrComment(emptyDiff, [], '', { existingViolations: existing })).toBe(
      [
        PR_COMMENT_MARKER,
        '## ✅ No architecture changes',
        '',
        '### Existing violations (not blocking)',
        '',
        '- `ui -> db`: `ui` → `db` (1 import)',
        '  - `src/ui/a.ts` → `src/db/b.ts`',
        '',
      ].join('\n'),
    );
  });

  it('renders notes after the sections and before the diagram', () => {
    expect(renderPrComment(emptyDiff, [], mermaid, { notes: ['> note one', '> note two'] })).toBe(
      [
        PR_COMMENT_MARKER,
        '## ✅ No architecture changes',
        '',
        '> note one',
        '',
        '> note two',
        '',
        ...diagram,
      ].join('\n'),
    );
  });

  it('keeps notes when truncating and never exceeds the GitHub limit', () => {
    const diff: GraphDiff = {
      ...emptyDiff,
      addedModules: Array.from({ length: 100 }, (_, i) => `m${i}-${'x'.repeat(1000)}`),
    };
    const note = '> ⚠️ Only the first rule is enforced.';
    for (const source of [mermaid, '']) {
      const out = renderPrComment(diff, [], source, { notes: [note] });
      expect(out.length).toBeLessThanOrEqual(GITHUB_COMMENT_LIMIT);
      expect(out).toContain('_Comment truncated');
      expect(out.endsWith(`${note}\n`)).toBe(true);
    }
  });

  it('does not split a surrogate pair when truncating', () => {
    const diff: GraphDiff = {
      ...emptyDiff,
      addedModules: Array.from({ length: 100 }, (_, i) => `m${i}-${'😀'.repeat(500)}`),
    };
    const out = renderPrComment(diff, [], mermaid);
    expect(out.length).toBeLessThanOrEqual(GITHUB_COMMENT_LIMIT);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('shows "+N more" when a section has more than 100 items', () => {
    const diff: GraphDiff = {
      ...emptyDiff,
      addedModules: Array.from({ length: 103 }, (_, i) => `m${String(i).padStart(3, '0')}`),
    };
    const out = renderPrComment(diff, [], '');
    expect(out).toContain('- `m099`\n- +3 more\n');
    expect(out).not.toContain('m100');
  });
});
