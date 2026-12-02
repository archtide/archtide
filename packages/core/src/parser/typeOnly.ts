import ts from 'typescript';

/** Cheap pre-filter: a file without the `type` keyword cannot have a type-only import. */
const MAY_HAVE_TYPE_IMPORT = /\btype\b/;

/**
 * Returns the module specifiers of `source` that are imported ONLY for types:
 * `import type …`, `export type … from`, `import type X = require()`, and `import { type A }` /
 * `export { type A } from` when every specifier is type-only.
 *
 * Conservative: a specifier that also appears anywhere else in the file (a value import, a
 * dynamic `import()`, a `require()`, even a string in a comment) is not returned, so an edge is
 * only dropped when it is certainly type-only.
 */
export function typeOnlySpecifiers(source: string, fileName: string): Set<string> {
  const result = new Set<string>();
  if (!MAY_HAVE_TYPE_IMPORT.test(source)) return result;

  const kind = /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false, kind);

  const typeRefs = new Map<string, number>();
  for (const statement of sourceFile.statements) {
    const specifier = typeOnlyStatementSpecifier(statement);
    if (specifier !== undefined) typeRefs.set(specifier, (typeRefs.get(specifier) ?? 0) + 1);
  }

  for (const [specifier, count] of typeRefs) {
    if (countQuoted(source, specifier) <= count) result.add(specifier);
  }
  return result;
}

/** The specifier of a type-only import/export statement, or undefined for anything else. */
function typeOnlyStatementSpecifier(statement: ts.Statement): string | undefined {
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    if (clause === undefined || !ts.isStringLiteral(statement.moduleSpecifier)) return undefined;
    const bindings = clause.namedBindings;
    const typeOnly =
      clause.phaseModifier === ts.SyntaxKind.TypeKeyword ||
      (clause.name === undefined &&
        bindings !== undefined &&
        ts.isNamedImports(bindings) &&
        bindings.elements.length > 0 &&
        bindings.elements.every((e) => e.isTypeOnly));
    return typeOnly ? statement.moduleSpecifier.text : undefined;
  }
  if (ts.isExportDeclaration(statement)) {
    const spec = statement.moduleSpecifier;
    if (spec === undefined || !ts.isStringLiteral(spec)) return undefined;
    const clause = statement.exportClause;
    const typeOnly =
      statement.isTypeOnly ||
      (clause !== undefined &&
        ts.isNamedExports(clause) &&
        clause.elements.length > 0 &&
        clause.elements.every((e) => e.isTypeOnly));
    return typeOnly ? spec.text : undefined;
  }
  if (ts.isImportEqualsDeclaration(statement) && statement.isTypeOnly) {
    const ref = statement.moduleReference;
    if (ts.isExternalModuleReference(ref) && ts.isStringLiteral(ref.expression)) {
      return ref.expression.text;
    }
  }
  return undefined;
}

function countQuoted(source: string, specifier: string): number {
  let count = 0;
  for (const quote of ["'", '"', '`']) {
    const needle = `${quote}${specifier}${quote}`;
    for (let i = source.indexOf(needle); i !== -1; i = source.indexOf(needle, i + needle.length)) {
      count++;
    }
  }
  return count;
}
