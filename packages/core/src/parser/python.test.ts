import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config/index.js';
import type { ArchtideConfig } from '../types.js';
import { parseProject } from './index.js';
import { createPythonResolver, extractPythonImports, type PythonImport } from './python.js';

const abs = (module: string, names: string[] = []): PythonImport => ({ level: 0, module, names });
const rel = (level: number, module: string, names: string[] = []): PythonImport => ({
  level,
  module,
  names,
});

describe('extractPythonImports: syntax forms', () => {
  it('handles plain and dotted `import`', () => {
    expect(extractPythonImports('import os\nimport a.b.c\n')).toEqual([abs('os'), abs('a.b.c')]);
  });

  it('handles `import a as x, b`', () => {
    expect(extractPythonImports('import a as x, b\n')).toEqual([abs('a'), abs('b')]);
  });

  it('handles `from a.b import c, d as e`', () => {
    expect(extractPythonImports('from a.b import c, d as e\n')).toEqual([abs('a.b', ['c', 'd'])]);
  });

  it('handles parenthesized multi-line imports with trailing commas and comments', () => {
    const source = 'from a import (\n    x,  # first\n    y as z,\n)\nimport b\n';
    expect(extractPythonImports(source)).toEqual([abs('a', ['x', 'y']), abs('b')]);
  });

  it('handles backslash line continuations', () => {
    const source = 'from a.b \\\n    import c, \\\n    d\nimport e, \\\n    f\n';
    expect(extractPythonImports(source)).toEqual([abs('a.b', ['c', 'd']), abs('e'), abs('f')]);
  });

  it('handles relative imports with 1-3 levels', () => {
    const source = [
      'from . import x',
      'from .mod import y',
      'from ..pkg.mod import z',
      'from ...top import w',
      'from .import v',
      'from .. import u',
    ].join('\n');
    expect(extractPythonImports(source)).toEqual([
      rel(1, '', ['x']),
      rel(1, 'mod', ['y']),
      rel(2, 'pkg.mod', ['z']),
      rel(3, 'top', ['w']),
      rel(1, '', ['v']),
      rel(2, '', ['u']),
    ]);
  });

  it('handles star imports as a module import', () => {
    expect(extractPythonImports('from a import *\nfrom . import *\n')).toEqual([
      abs('a'),
      rel(1, ''),
    ]);
  });

  it('counts imports inside functions, classes and `if TYPE_CHECKING:` blocks', () => {
    const source = [
      'from typing import TYPE_CHECKING',
      'if TYPE_CHECKING:',
      '    from models import User',
      'def handler():',
      '    import services.billing',
      'class A:',
      '    def m(self):',
      '        from .x import y',
    ].join('\n');
    expect(extractPythonImports(source)).toEqual([
      abs('typing', ['TYPE_CHECKING']),
      abs('models', ['User']),
      abs('services.billing'),
      rel(1, 'x', ['y']),
    ]);
  });

  it('handles imports after a compound header and `;`-separated statements', () => {
    const source = 'try: import fast_json\nexcept ImportError: import json\nimport a; import b\n';
    expect(extractPythonImports(source)).toEqual([
      abs('fast_json'),
      abs('json'),
      abs('a'),
      abs('b'),
    ]);
  });

  it('handles CRLF line endings and tabs', () => {
    expect(extractPythonImports('import a\r\nfrom\tb\timport\t(c,\r\n d)\r\n')).toEqual([
      abs('a'),
      abs('b', ['c', 'd']),
    ]);
  });

  it('handles non-ASCII identifiers', () => {
    expect(extractPythonImports('from módulo import función\n')).toEqual([
      abs('módulo', ['función']),
    ]);
  });

  it('counts __import__ and importlib.import_module with string literals', () => {
    const source = [
      'import importlib',
      'mod = __import__("plugins.alpha")',
      "other = importlib.import_module('plugins.beta')",
      'from importlib import import_module',
      'rel = import_module(".gamma", __package__)',
    ].join('\n');
    expect(extractPythonImports(source)).toEqual([
      abs('importlib'),
      abs('plugins.alpha'),
      abs('plugins.beta'),
      abs('importlib', ['import_module']),
      rel(1, 'gamma'),
    ]);
  });

  it('ignores dynamic imports with non-literal or f-string arguments', () => {
    const source = [
      'name = "x"',
      'a = __import__(name)',
      'b = importlib.import_module(f"plugins.{name}")',
      'c = importlib.import_module("plugins." + name)',
    ].join('\n');
    expect(extractPythonImports(source)).toEqual([]);
  });
});

describe('extractPythonImports: comments, strings and docstrings', () => {
  it('ignores imports inside comments', () => {
    expect(extractPythonImports('# import os\nx = 1  # from a import b\n')).toEqual([]);
  });

  it('ignores imports inside strings and docstrings', () => {
    const source = [
      '"""Module docstring.',
      '',
      'import fake_one',
      'from fake import two',
      '"""',
      "s = 'import fake_three'",
      'def f():',
      "    '''",
      '    from fake import four',
      "    '''",
      '    t = r"""',
      'import fake_five',
      '"""',
      '    u = b"from fake import six"',
      '    v = f"""{x}',
      'import fake_seven"""',
      '    return "__import__(\'fake_eight\')"',
      'import real',
    ].join('\n');
    expect(extractPythonImports(source)).toEqual([abs('real')]);
  });

  it('does not end a string at an escaped quote', () => {
    const source = 's = "a \\" import fake"\nt = \'\\\'\'\nimport real\n';
    expect(extractPythonImports(source)).toEqual([abs('real')]);
  });

  it('does not treat identifiers containing `import` or `yield from` as imports', () => {
    const source =
      'reimport = 1\nimports = []\ndef g():\n    yield from gen()\n    raise A from B\n';
    expect(extractPythonImports(source)).toEqual([]);
  });

  it('is tolerant to unterminated strings and brackets', () => {
    expect(() => extractPythonImports('x = "abc\nimport a\nfoo(\n')).not.toThrow();
    expect(extractPythonImports('x = "abc\nimport a\n')).toEqual([abs('a')]);
  });
});

describe('createPythonResolver', () => {
  const resolverFor = (files: string[]) => createPythonResolver(files);

  it('resolves a package with __init__.py and a plain module', () => {
    const resolve = resolverFor(['app.py', 'pkg/__init__.py', 'pkg/util.py']);
    expect(resolve('app.py', abs('pkg'))).toEqual({ targets: ['pkg/__init__.py'], unresolved: [] });
    expect(resolve('app.py', abs('pkg.util'))).toEqual({
      targets: ['pkg/util.py'],
      unresolved: [],
    });
  });

  it('resolves against src/ (src layout)', () => {
    const resolve = resolverFor(['src/main.py', 'src/shop/__init__.py', 'src/shop/cart.py']);
    expect(resolve('src/main.py', abs('shop.cart')).targets).toEqual(['src/shop/cart.py']);
  });

  it("resolves against the importing file's top-level package parent", () => {
    const files = [
      'backend/app/__init__.py',
      'backend/app/api/__init__.py',
      'backend/app/api/routes.py',
      'backend/app/core/__init__.py',
      'backend/app/core/config.py',
    ];
    const resolve = resolverFor(files);
    expect(resolve('backend/app/api/routes.py', abs('app.core.config')).targets).toEqual([
      'backend/app/core/config.py',
    ]);
  });

  it("resolves against the importing file's own directory chain (script layout)", () => {
    const resolve = resolverFor(['tools/run.py', 'tools/helpers.py']);
    expect(resolve('tools/run.py', abs('helpers')).targets).toEqual(['tools/helpers.py']);
  });

  it('prefers a submodule over a package attribute for `from pkg import name`', () => {
    const resolve = resolverFor(['app.py', 'pkg/__init__.py', 'pkg/sub.py']);
    expect(resolve('app.py', abs('pkg', ['sub', 'helper']))).toEqual({
      targets: ['pkg/sub.py', 'pkg/__init__.py'],
      unresolved: [],
    });
  });

  it('resolves `from pkg import name` to a sub-package __init__.py', () => {
    const resolve = resolverFor(['app.py', 'pkg/__init__.py', 'pkg/sub/__init__.py']);
    expect(resolve('app.py', abs('pkg', ['sub'])).targets).toEqual(['pkg/sub/__init__.py']);
  });

  it('resolves `from mod import name` to the module file', () => {
    const resolve = resolverFor(['app.py', 'mod.py']);
    expect(resolve('app.py', abs('mod', ['name'])).targets).toEqual(['mod.py']);
  });

  it('resolves relative imports with levels 1 to 3', () => {
    const files = [
      'a/__init__.py',
      'a/top.py',
      'a/b/__init__.py',
      'a/b/mid.py',
      'a/b/c/__init__.py',
      'a/b/c/leaf.py',
      'a/b/c/sibling.py',
    ];
    const resolve = resolverFor(files);
    const from = 'a/b/c/leaf.py';
    expect(resolve(from, rel(1, 'sibling', ['x'])).targets).toEqual(['a/b/c/sibling.py']);
    expect(resolve(from, rel(1, '', ['sibling'])).targets).toEqual(['a/b/c/sibling.py']);
    expect(resolve(from, rel(2, 'mid', ['x'])).targets).toEqual(['a/b/mid.py']);
    expect(resolve(from, rel(2, '', ['mid'])).targets).toEqual(['a/b/mid.py']);
    expect(resolve(from, rel(3, 'top', ['x'])).targets).toEqual(['a/top.py']);
    expect(resolve(from, rel(3, 'b.c.sibling')).targets).toEqual(['a/b/c/sibling.py']);
    expect(resolve(from, rel(1, '', ['helper'])).targets).toEqual(['a/b/c/__init__.py']);
  });

  it('reports relative imports that do not resolve as unresolved', () => {
    const resolve = resolverFor(['pkg/__init__.py', 'pkg/a.py', 'loose/x.py']);
    expect(resolve('pkg/a.py', rel(1, 'missing', ['y']))).toEqual({
      targets: [],
      unresolved: ['.missing'],
    });
    expect(resolve('pkg/a.py', rel(3, 'up', ['y']))).toEqual({
      targets: [],
      unresolved: ['...up'],
    });
    // Namespace folder (no __init__.py): an unknown name cannot be an attribute.
    expect(resolve('loose/x.py', rel(1, '', ['nope']))).toEqual({
      targets: [],
      unresolved: ['.nope'],
    });
  });

  it('drops third-party and stdlib imports instead of reporting them', () => {
    const resolve = resolverFor(['app.py']);
    expect(resolve('app.py', abs('requests', ['get']))).toEqual({ targets: [], unresolved: [] });
    expect(resolve('app.py', abs('os.path'))).toEqual({ targets: [], unresolved: [] });
  });

  it('resolves through namespace-less folders (no __init__.py)', () => {
    const resolve = resolverFor(['app.py', 'lib/tools/fmt.py']);
    expect(resolve('app.py', abs('lib.tools.fmt')).targets).toEqual(['lib/tools/fmt.py']);
    expect(resolve('app.py', abs('lib.tools', ['fmt'])).targets).toEqual(['lib/tools/fmt.py']);
    // A bare namespace package has no file to point at.
    expect(resolve('app.py', abs('lib'))).toEqual({ targets: [], unresolved: [] });
  });
});

describe('parseProject with Python files', () => {
  const tempDirs: string[] = [];
  async function makeTempTree(files: Record<string, string>): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), 'archtide-python-'));
    tempDirs.push(root);
    for (const [relPath, content] of Object.entries(files)) {
      const target = path.join(root, relPath);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    return root;
  }
  afterAll(async () => {
    await Promise.all(tempDirs.map((d) => rm(d, { recursive: true, force: true })));
  });

  const config = (): ArchtideConfig => ({
    ...DEFAULT_CONFIG,
    include: [...DEFAULT_CONFIG.include],
    exclude: [...DEFAULT_CONFIG.exclude],
    modules: { ...DEFAULT_CONFIG.modules, groups: {} },
    rules: [],
    readme: { ...DEFAULT_CONFIG.readme },
  });

  it('builds a FileGraph for a circular import between two modules', async () => {
    const root = await makeTempTree({
      'pkg/__init__.py': '',
      'pkg/a.py': 'from . import b\n',
      'pkg/b.py': 'from .a import thing\nimport json\n',
    });
    expect(await parseProject(root, config())).toEqual({
      files: ['pkg/__init__.py', 'pkg/a.py', 'pkg/b.py'],
      imports: [
        { from: 'pkg/a.py', to: 'pkg/b.py' },
        { from: 'pkg/b.py', to: 'pkg/a.py' },
      ],
      unresolved: [],
    });
  });

  it('dedupes pairs, skips self imports and excludes env/cache folders', async () => {
    const root = await makeTempTree({
      'pkg/__init__.py': 'from . import helper\n',
      'pkg/a.py':
        'from pkg import b\nimport pkg.b\nfrom .missing import x\nfrom .missing import y\n',
      'pkg/b.py': '',
      '.venv/lib/site.py': 'import pkg\n',
      'venv/lib/other.py': 'import pkg\n',
      'pkg/__pycache__/a.py': 'import pkg\n',
    });
    expect(await parseProject(root, config())).toEqual({
      files: ['pkg/__init__.py', 'pkg/a.py', 'pkg/b.py'],
      imports: [{ from: 'pkg/a.py', to: 'pkg/b.py' }],
      unresolved: [{ from: 'pkg/a.py', specifier: '.missing' }],
    });
  });

  it('handles mixed TS and Python repos without cross-talk', async () => {
    const root = await makeTempTree({
      'web/app.ts': "import { api } from './api';\nimport x from 'react';\n",
      'web/api.ts': 'export const api = 1;\n',
      'svc/main.py': 'from svc import db\n',
      'svc/__init__.py': '',
      'svc/db.py': '',
    });
    expect(await parseProject(root, config())).toEqual({
      files: ['svc/__init__.py', 'svc/db.py', 'svc/main.py', 'web/api.ts', 'web/app.ts'],
      imports: [
        { from: 'svc/main.py', to: 'svc/db.py' },
        { from: 'web/app.ts', to: 'web/api.ts' },
      ],
      unresolved: [],
    });
  });

  it('parses 2,000 generated Python files in under 5 s', async () => {
    const files: Record<string, string> = {};
    for (let p = 0; p < 40; p++) {
      files[`src/pkg${p}/__init__.py`] = `from .m0 import f0\n`;
      for (let m = 0; m < 49; m++) {
        const next = (p + 1) % 40;
        files[`src/pkg${p}/m${m}.py`] = [
          '"""Generated module."""',
          'import os, sys',
          `from pkg${next} import m${m}`,
          `from .m${(m + 1) % 49} import (`,
          '    a,',
          '    b,',
          ')',
          `import pkg${next}.m${(m + 2) % 49}`,
          'def f():',
          '    return 1',
        ].join('\n');
      }
    }
    expect(Object.keys(files)).toHaveLength(2000);
    const root = await makeTempTree(files);
    const started = performance.now();
    const graph = await parseProject(root, config());
    const elapsed = performance.now() - started;
    expect(graph.files).toHaveLength(2000);
    expect(graph.unresolved).toEqual([]);
    expect(graph.imports.length).toBeGreaterThan(5000);
    expect(elapsed).toBeLessThan(5000);
  }, 60_000);
});
