import path from 'node:path';
import ts from 'typescript';

/** Options used when the analyzed repo has no tsconfig.json / jsconfig.json. */
export const DEFAULT_COMPILER_OPTIONS: ts.CompilerOptions = {
  allowJs: true,
  checkJs: false,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.Preserve,
  resolveJsonModule: true,
  noEmit: true,
};

const CONFIG_NAMES = ['tsconfig.json', 'jsconfig.json'] as const;

export interface LoadedCompilerOptions {
  options: ts.CompilerOptions;
  /** Absolute path of the config file, or undefined when defaults are used. */
  configPath: string | undefined;
}

/**
 * Reads the analyzed repo's tsconfig.json (or jsconfig.json) at `rootDir`, following `extends`.
 * Falls back to {@link DEFAULT_COMPILER_OPTIONS} when none exists or it cannot be parsed.
 * `rootDir` must use '/' separators.
 */
export function loadCompilerOptions(rootDir: string): LoadedCompilerOptions {
  for (const name of CONFIG_NAMES) {
    const configPath = `${rootDir}/${name}`;
    if (!ts.sys.fileExists(configPath)) continue;

    const read = ts.readConfigFile(configPath, (p) => ts.sys.readFile(p));
    if (read.error || read.config === undefined) continue;

    // Errors such as "no inputs found" are irrelevant: only the compiler options matter here.
    const parsed = ts.parseJsonConfigFileContent(
      read.config,
      ts.sys,
      path.posix.dirname(configPath),
      undefined,
      configPath,
    );
    return { options: normalizeOptions(parsed.options, name), configPath };
  }
  return { options: { ...DEFAULT_COMPILER_OPTIONS }, configPath: undefined };
}

function normalizeOptions(options: ts.CompilerOptions, configName: string): ts.CompilerOptions {
  const result: ts.CompilerOptions = { ...options, noEmit: true };
  // JS files are part of the analyzed set, so they must be resolvable as import targets.
  result.allowJs = true;
  if (configName === 'jsconfig.json' && result.moduleResolution === undefined) {
    result.moduleResolution = ts.ModuleResolutionKind.Bundler;
    result.module ??= ts.ModuleKind.ESNext;
  }
  // Classic resolution never looks at index files or node_modules; nobody means it in practice.
  if (result.moduleResolution === ts.ModuleResolutionKind.Classic) {
    result.moduleResolution = ts.ModuleResolutionKind.Bundler;
    result.module = ts.ModuleKind.ESNext;
  }
  return result;
}
