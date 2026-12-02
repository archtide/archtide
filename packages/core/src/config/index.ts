import { isMap, isNode, LineCounter, parseDocument } from 'yaml';
import type { Document } from 'yaml';
import { z } from 'zod';
import type { ArchtideConfig, Rule } from '../types.js';

/** One problem found in `archtide.yml`. `line` is 1-based when known. */
export interface ConfigIssue {
  path: string;
  message: string;
  line?: number;
}

/** Thrown by `loadConfig` when `archtide.yml` is not valid. The message is user-facing. */
export class ConfigError extends Error {
  readonly issues: ConfigIssue[];

  constructor(issues: ConfigIssue[]) {
    super(
      'Invalid archtide.yml:\n' +
        issues
          .map((i) => {
            const where = [i.path || '(document)', i.line !== undefined ? `line ${i.line}` : '']
              .filter(Boolean)
              .join(', ');
            return `  - ${where}: ${i.message}`;
          })
          .join('\n'),
    );
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

export const DEFAULT_CONFIG: Readonly<ArchtideConfig> = Object.freeze({
  version: 1,
  include: ['**/*.{ts,tsx,js,jsx,mjs,cjs}', '**/*.py'],
  // Python tests (test_*.py, *_test.py, tests/) stay in on purpose; only env/cache folders go.
  exclude: [
    '**/node_modules/**',
    '**/dist/**',
    '**/*.test.*',
    '**/*.spec.*',
    '**/__pycache__/**',
    '**/.venv/**',
    '**/venv/**',
    '**/site-packages/**',
    // Test helpers and benchmarks are not architecture. `examples/` stays in on purpose.
    '**/__tests__/**',
    '**/benchmarks/**',
    '**/*.bench.*',
  ],
  modules: { root: 'auto', depth: 1, groups: {} },
  imports: { typeOnly: 'include' as const },
  rules: [],
  readme: { path: 'README.md', enabled: true },
});

const ARROW = /->|→/g;

function parseRuleText(text: string): Rule | string {
  const arrows = text.match(ARROW) ?? [];
  if (arrows.length !== 1) {
    return `expected "<from> -> <to>" (one arrow, "->" or "→"), got "${text}"`;
  }
  const [rawFrom = '', rawTo = ''] = text.split(ARROW);
  const from = rawFrom.trim();
  const to = rawTo.trim();
  if (!from || !to) {
    return `both sides of the arrow must name a module, got "${text}"`;
  }
  return { kind: 'forbid', from, to, raw: `${from} -> ${to}` };
}

/** Parses the text of a `forbid:` rule (`"ui -> db"`, `"ui → db"`). Throws `ConfigError` if malformed. */
export function parseRule(text: string): Rule {
  const result = parseRuleText(text);
  if (typeof result === 'string') throw new ConfigError([{ path: 'rule', message: result }]);
  return result;
}

const nonEmptyString = z.string().trim().min(1, 'must be a non-empty string');
const globList = z.union([nonEmptyString.transform((s) => [s]), z.array(nonEmptyString)]);

const ruleSchema = z.strictObject({ forbid: z.string() }).transform((value, ctx): Rule => {
  const result = parseRuleText(value.forbid);
  if (typeof result === 'string') {
    ctx.addIssue({ code: 'custom', message: result, path: ['forbid'] });
    return z.NEVER;
  }
  return result;
});

const configSchema = z.strictObject({
  version: z.literal(1, { error: 'only version 1 is supported' }).optional(),
  include: globList.optional(),
  exclude: globList.optional(),
  modules: z
    .strictObject({
      root: nonEmptyString.optional(),
      depth: z.number().int('must be an integer').min(1, 'must be >= 1').optional(),
      groups: z.record(nonEmptyString, globList).optional(),
    })
    .optional(),
  imports: z
    .strictObject({
      typeOnly: z
        .enum(['include', 'ignore'], { error: 'must be "include" or "ignore"' })
        .optional(),
    })
    .optional(),
  rules: z
    .array(ruleSchema, {
      error: 'must be a list of rules, e.g. "- forbid: ui -> db"',
    })
    .optional(),
  readme: z
    .strictObject({
      path: nonEmptyString.optional(),
      enabled: z.boolean().optional(),
    })
    .optional(),
});

function normalizeRoot(root: string): string {
  if (root === 'auto') return root;
  const trimmed = root
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/+$/, '');
  return trimmed === '' || trimmed === '.' ? '.' : trimmed;
}

function lineOf(doc: Document, lines: LineCounter, path: PropertyKey[]): number | undefined {
  // Walk up the path until a node with a source range is found.
  for (let i = path.length; i >= 0; i--) {
    const keys = path.slice(0, i).map((k) => (typeof k === 'symbol' ? String(k) : k));
    const node: unknown = i === 0 ? doc.contents : doc.getIn(keys, true);
    if (isNode(node) && node.range) return lines.linePos(node.range[0]).line;
  }
  return undefined;
}

/**
 * Loads `archtide.yml`. `undefined` or an empty document yields the defaults.
 * Every missing field is filled with its default; invalid input throws `ConfigError`.
 */
export function loadConfig(yamlText: string | undefined): ArchtideConfig {
  const lines = new LineCounter();
  const doc = parseDocument(yamlText ?? '', { lineCounter: lines, prettyErrors: false });

  if (doc.errors.length > 0) {
    throw new ConfigError(
      doc.errors.map((e) => ({
        path: '',
        message: `YAML syntax error: ${e.message.split('\n')[0] ?? e.code}`,
        line: lines.linePos(e.pos[0]).line,
      })),
    );
  }

  const raw: unknown = doc.toJS();
  if (raw !== null && raw !== undefined && !isMap(doc.contents)) {
    throw new ConfigError([
      {
        path: '',
        message: 'the file must be a mapping (key: value)',
        line: lineOf(doc, lines, []),
      },
    ]);
  }

  const parsed = configSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => {
        let path = issue.path;
        let message = issue.message;
        if (issue.code === 'unrecognized_keys') {
          // Point at the unknown key itself so the user sees the typo.
          path = [...issue.path, issue.keys[0] ?? ''];
          message = `unknown key${issue.keys.length > 1 ? 's' : ''} ${issue.keys.map((k) => `"${k}"`).join(', ')}`;
        }
        return {
          path: path.map(String).join('.'),
          message,
          line: lineOf(doc, lines, path),
        };
      }),
    );
  }

  const c = parsed.data;
  return {
    version: 1,
    include: c.include ?? [...DEFAULT_CONFIG.include],
    exclude: c.exclude ?? [...DEFAULT_CONFIG.exclude],
    modules: {
      root: normalizeRoot(c.modules?.root ?? DEFAULT_CONFIG.modules.root),
      depth: c.modules?.depth ?? DEFAULT_CONFIG.modules.depth,
      groups: { ...(c.modules?.groups ?? {}) },
    },
    imports: { typeOnly: c.imports?.typeOnly ?? 'include' },
    rules: c.rules ?? [],
    readme: {
      path: c.readme?.path ?? DEFAULT_CONFIG.readme.path,
      enabled: c.readme?.enabled ?? DEFAULT_CONFIG.readme.enabled,
    },
  };
}
