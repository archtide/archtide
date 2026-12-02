import { describe, expect, it } from 'vitest';
import { typeOnlySpecifiers } from './typeOnly.js';

const typeOnly = (source: string, file = 'a.ts'): string[] =>
  [...typeOnlySpecifiers(source, file)].sort();

describe('typeOnlySpecifiers', () => {
  it('detects `import type`', () => {
    expect(typeOnly("import type { A } from './a';\nimport type B from './b';")).toEqual([
      './a',
      './b',
    ]);
  });

  it('detects `import type * as ns`', () => {
    expect(typeOnly("import type * as ns from './ns';")).toEqual(['./ns']);
  });

  it('detects `export type … from`', () => {
    expect(typeOnly("export type { A } from './a';\nexport type * from './all';")).toEqual([
      './a',
      './all',
    ]);
  });

  it('detects inline `type` specifiers when ALL specifiers are type-only', () => {
    expect(typeOnly("import { type A, type B } from './a';")).toEqual(['./a']);
    expect(typeOnly("export { type A } from './e';")).toEqual(['./e']);
  });

  it('keeps imports that mix value and type specifiers', () => {
    expect(typeOnly("import { type A, b } from './a';")).toEqual([]);
    expect(typeOnly("import C, { type A } from './c';")).toEqual([]);
    expect(typeOnly("export { type A, b } from './e';")).toEqual([]);
  });

  it('keeps value imports, side-effect imports and re-export stars', () => {
    expect(
      typeOnly(
        "import { a } from './a';\nimport './side';\nexport * from './star';\nimport {} from './empty';",
      ),
    ).toEqual([]);
  });

  it('keeps a specifier that is also imported as a value in the same file', () => {
    expect(typeOnly("import type { A } from './a';\nimport { b } from './a';")).toEqual([]);
  });

  it('keeps a specifier that is also loaded by dynamic import() or require()', () => {
    expect(typeOnly("import type { A } from './a';\nconst m = await import('./a');")).toEqual([]);
    expect(typeOnly("import type { B } from './b';\nconst b = require('./b');")).toEqual([]);
  });

  it('detects `import type X = require()`', () => {
    expect(typeOnly("import type X = require('./x');")).toEqual(['./x']);
  });

  it('works in .tsx files and returns nothing for files without type imports', () => {
    expect(
      typeOnly("import type { P } from './p';\nexport const C = () => <div />;", 'c.tsx'),
    ).toEqual(['./p']);
    expect(typeOnly("import { a } from './a';")).toEqual([]);
  });

  it('does not treat an imported binding named `type` as type-only', () => {
    expect(typeOnly("import { type } from './t';")).toEqual([]);
  });
});
