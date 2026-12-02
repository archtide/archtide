import type { FilePath } from '../types.js';

/**
 * One import found in a Python file.
 * - `import a.b` → `{ level: 0, module: 'a.b', names: [] }`
 * - `from ..pkg import x, y` → `{ level: 2, module: 'pkg', names: ['x', 'y'] }`
 * - `from a import *`, `__import__("a")`, `importlib.import_module("a")` → `names: []`
 */
export interface PythonImport {
  level: number;
  module: string;
  names: string[];
}

/** Files an import points to, plus relative specifiers that could not be resolved. */
export interface PythonResolution {
  targets: FilePath[];
  unresolved: string[];
}

const IDENT = String.raw`[\p{ID_Start}_][\p{ID_Continue}]*`;
const DOTTED = String.raw`${IDENT}(?:\s*\.\s*${IDENT})*`;
/** An import statement at the start of a segment or right after a compound header (`try:`). */
const STATEMENT = new RegExp(String.raw`(?:^|:)\s*((?:import|from)(?!\p{ID_Continue}).*)$`, 'su');
const IMPORT = new RegExp(String.raw`^import\s*(.*)$`, 'su');
const FROM = new RegExp(
  String.raw`^from\s*((?:\.\s*)*)(?:(${DOTTED})\s+|\s*)import(?!\p{ID_Continue})\s*(.*)$`,
  'su',
);
const LEADING_DOTTED = new RegExp(`^(${DOTTED})`, 'u');
const LEADING_IDENT = new RegExp(`^(${IDENT})`, 'u');
const LITERAL_MODULE = new RegExp(`^(\\.*)(${IDENT}(?:\\.${IDENT})*)?$`, 'u');
/** `__import__("x")`, `importlib.import_module("x")`, `import_module("x")`; strings are `"<index>"`. */
const DYNAMIC = /\b(?:__import__|import_module)\s*\(\s*"(\d+)"/g;
const STRING_PREFIXES = new Set(['r', 'u', 'b', 'f', 't', 'br', 'rb', 'fr', 'rf', 'tr', 'rt']);

/**
 * Extracts imports from Python source without running Python. Tolerant: never throws.
 * Comments, strings and docstrings are ignored; imports in any block (functions,
 * `if TYPE_CHECKING:`, `try:`) count. Dynamic imports count only with a plain string literal.
 */
export function extractPythonImports(source: string): PythonImport[] {
  if (!source.includes('import')) return [];
  const { lines, strings } = toLogicalLines(source);
  const result: PythonImport[] = [];

  for (const line of lines) {
    if (!line.includes('import')) continue;
    for (const segment of line.split(';')) {
      const statement = STATEMENT.exec(segment.trim())?.[1];
      if (statement !== undefined) parseStatement(statement, result);
    }
    for (const match of line.matchAll(DYNAMIC)) {
      const literal = strings[Number(match[1])];
      if (literal === undefined || literal === null) continue;
      const parts = LITERAL_MODULE.exec(literal.trim());
      if (parts === null) continue;
      const level = parts[1]?.length ?? 0;
      const module = parts[2] ?? '';
      if (level === 0 && module === '') continue;
      result.push({ level, module, names: [] });
    }
  }
  return result;
}

function parseStatement(statement: string, out: PythonImport[]): void {
  const from = FROM.exec(statement);
  if (from !== null) {
    const level = (from[1] ?? '').replace(/\s/g, '').length;
    const module = (from[2] ?? '').replace(/\s/g, '');
    if (level === 0 && module === '') return;
    const rest = (from[3] ?? '').replace(/[()]/g, ' ').trim();
    const names =
      rest === '*'
        ? []
        : rest
            .split(',')
            .map((part) => LEADING_IDENT.exec(part.trim())?.[1])
            .filter((name): name is string => name !== undefined);
    out.push({ level, module, names });
    return;
  }
  const plain = statement.startsWith('from') ? null : IMPORT.exec(statement);
  if (plain === null) return;
  for (const part of (plain[1] ?? '').split(',')) {
    const dotted = LEADING_DOTTED.exec(part.trim())?.[1];
    if (dotted !== undefined) out.push({ level: 0, module: dotted.replace(/\s/g, ''), names: [] });
  }
}

/**
 * Splits source into logical lines: comments dropped, bracketed and backslash-continued lines
 * joined, every string literal replaced by `"<index>"` (index into `strings`, `null` for
 * f-strings, whose value is dynamic).
 */
function toLogicalLines(src: string): { lines: string[]; strings: Array<string | null> } {
  const lines: string[] = [];
  const strings: Array<string | null> = [];
  const n = src.length;
  let current = '';
  let runStart = 0;
  let depth = 0;
  let i = 0;

  const flush = (end: number): void => {
    if (end > runStart) current += src.slice(runStart, end);
  };

  while (i < n) {
    const ch = src[i];
    if (ch === '#') {
      flush(i);
      const eol = src.indexOf('\n', i);
      i = eol === -1 ? n : eol;
      runStart = i;
    } else if (ch === '\\') {
      const next = src[i + 1];
      if (next === '\n' || (next === '\r' && src[i + 2] === '\n')) {
        flush(i);
        current += ' ';
        i += next === '\n' ? 2 : 3;
        runStart = i;
      } else {
        i++;
      }
    } else if (ch === '\n' || ch === '\r') {
      flush(i);
      if (ch === '\n' && depth === 0) {
        lines.push(current);
        current = '';
      } else {
        current += ' ';
      }
      i++;
      runStart = i;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
      i++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth > 0) depth--;
      i++;
    } else if (ch === '"' || ch === "'") {
      const isFormatted = formattedPrefix(src, i, runStart);
      flush(i);
      const triple = src[i + 1] === ch && src[i + 2] === ch;
      const start = i + (triple ? 3 : 1);
      let k = start;
      let end = n;
      while (k < n) {
        const c = src[k];
        if (c === '\\') {
          k += 2;
        } else if (triple ? c === ch && src[k + 1] === ch && src[k + 2] === ch : c === ch) {
          end = k;
          k += triple ? 3 : 1;
          break;
        } else if (!triple && c === '\n') {
          end = k; // unterminated: stop at the end of the line
          break;
        } else {
          k++;
        }
      }
      if (k > n) k = n;
      strings.push(isFormatted ? null : src.slice(start, Math.min(end, n)));
      current += `"${strings.length - 1}"`;
      i = k;
      runStart = i;
    } else {
      i++;
    }
  }
  flush(n);
  lines.push(current);
  return { lines, strings };
}

/** True when the quote at `quoteAt` opens an f-string / t-string (`f"…"`, `rf'…'`). */
function formattedPrefix(src: string, quoteAt: number, runStart: number): boolean {
  let j = quoteAt - 1;
  while (j >= runStart && j >= quoteAt - 2 && /[A-Za-z]/.test(src[j] ?? '')) j--;
  const prefix = src.slice(j + 1, quoteAt).toLowerCase();
  if (prefix === '' || !STRING_PREFIXES.has(prefix)) return false;
  const before = j >= 0 ? (src[j] ?? '') : '';
  if (/[\w]/.test(before) || before.charCodeAt(0) > 127) return false;
  return prefix.includes('f') || prefix.includes('t');
}

interface ModuleHit {
  file: FilePath | undefined; // module file or package __init__.py
  isPackage: boolean; // a directory (regular or namespace package)
}

/**
 * Creates a filesystem-free resolver over the analyzed `.py` files.
 *
 * Absolute imports are tried against these source roots, in order: the parent of the importing
 * file's top-level package, the repo root, `src/`, then the importing file's directory chain
 * (script layouts). Imports found nowhere (stdlib, third party) are dropped. Relative imports
 * resolve against the importing file's directory; failures are reported as unresolved.
 */
export function createPythonResolver(
  files: readonly FilePath[],
): (from: FilePath, imp: PythonImport) => PythonResolution {
  const fileSet = new Set(files);
  const dirSet = new Set<string>(['']);
  for (const file of files) {
    for (let dir = parentDir(file); dir !== null && !dirSet.has(dir); dir = parentDir(dir)) {
      dirSet.add(dir);
    }
  }
  const rootsCache = new Map<string, string[]>();

  const lookup = (base: string, module: string): ModuleHit | undefined => {
    const p = join(base, module.split('.').join('/'));
    const init = join(p, '__init__.py');
    if (fileSet.has(init)) return { file: init, isPackage: true };
    if (module !== '' && fileSet.has(`${p}.py`)) return { file: `${p}.py`, isPackage: false };
    if (dirSet.has(p)) return { file: undefined, isPackage: true };
    return undefined;
  };

  /** Targets of `from <module> import <names>` at `base`, or undefined if `module` is missing. */
  const resolveAt = (
    base: string,
    module: string,
    names: readonly string[],
  ): { targets: FilePath[]; missing: string[] } | undefined => {
    const hit = lookup(base, module);
    if (hit === undefined) return undefined;
    const targets: FilePath[] = [];
    const missing: string[] = [];
    if (names.length === 0 || !hit.isPackage) {
      if (hit.file !== undefined) targets.push(hit.file);
      return { targets, missing };
    }
    const packageDir = join(base, module.split('.').join('/'));
    for (const name of names) {
      const sub = lookup(packageDir, name);
      if (sub?.file !== undefined) targets.push(sub.file);
      else if (sub !== undefined)
        continue; // namespace sub-package: nothing to point at
      else if (hit.file !== undefined)
        targets.push(hit.file); // attribute of __init__.py
      else missing.push(name);
    }
    return { targets: unique(targets), missing };
  };

  const sourceRoots = (dir: string): string[] => {
    const cached = rootsCache.get(dir);
    if (cached !== undefined) return cached;
    const roots: string[] = [];
    if (fileSet.has(join(dir, '__init__.py'))) {
      let top = dir;
      for (let up = parentDir(top); up !== null; up = parentDir(up)) {
        if (!fileSet.has(join(up, '__init__.py'))) break;
        top = up;
      }
      const parent = parentDir(top);
      if (parent !== null) roots.push(parent);
    }
    roots.push('', 'src');
    for (let d: string | null = dir; d !== null; d = parentDir(d)) roots.push(d);
    const result = unique(roots);
    rootsCache.set(dir, result);
    return result;
  };

  return (from, imp) => {
    const dir = parentDir(from) ?? '';
    if (imp.level === 0) {
      for (const root of sourceRoots(dir)) {
        const hit = resolveAt(root, imp.module, imp.names);
        if (hit !== undefined && hit.targets.length > 0)
          return { targets: hit.targets, unresolved: [] };
      }
      return { targets: [], unresolved: [] };
    }

    const dots = '.'.repeat(imp.level);
    let base: string | null = dir;
    for (let up = 1; up < imp.level && base !== null; up++) base = parentDir(base);
    const hit = base === null ? undefined : resolveAt(base, imp.module, imp.names);
    if (hit === undefined) return { targets: [], unresolved: [dots + imp.module] };
    const prefix = imp.module === '' ? dots : `${dots}${imp.module}.`;
    return { targets: hit.targets, unresolved: hit.missing.map((name) => prefix + name) };
  };
}

/** Parent folder of a repo-relative path; `''` is the repo root, `null` is above it. */
function parentDir(p: string): string | null {
  if (p === '') return null;
  const slash = p.lastIndexOf('/');
  return slash === -1 ? '' : p.slice(0, slash);
}

function join(a: string, b: string): string {
  if (a === '') return b;
  if (b === '') return a;
  return `${a}/${b}`;
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}
