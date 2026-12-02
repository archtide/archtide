// End-to-end tests over the hand-written sample repos in `fixtures/`.
//
// Each fixture ships an `expected.json` written by hand from the conventions (it is the
// spec, not a snapshot). The engine suite runs the full pipeline
// (loadConfig -> parseProject -> buildModuleGraph -> findCycles / evaluateRules / diffGraphs)
// and compares the result with that spec.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  analyze as analyzeProject,
  buildModuleGraph,
  diffGraphs,
  evaluateRules,
  findCycles,
  loadConfig,
  parseProject,
  type FileGraph,
  type FilePath,
  type GraphDiff,
  type ArchtideConfig,
  type ModuleEdge,
  type ModuleGraph,
  type ModuleId,
  type Violation,
} from '../../src/index.js';

const FIXTURES_DIR = fileURLToPath(new URL('../../../../fixtures/', import.meta.url));

interface ExpectedFixture extends ModuleGraph {
  unresolved: FileGraph['unresolved'];
  cycles: ModuleId[][];
  violations: Violation[];
}

const FIXTURES = [
  'small',
  'medium',
  'cycle-base',
  'cycle',
  'python',
  'mixed',
  'monorepo',
  'monorepo-root',
] as const;
type FixtureName = (typeof FIXTURES)[number];

const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py)$/;
// Mirrors the default `exclude` globs that the fixtures exercise.
const EXCLUDED_BY_DEFAULT = /\.(test|spec|bench)\.|(^|\/)(__tests__|benchmarks)\//;

function fixtureDir(name: FixtureName): string {
  return join(FIXTURES_DIR, name);
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function readExpected(name: FixtureName): ExpectedFixture {
  return readJson<ExpectedFixture>(join(fixtureDir(name), 'expected.json'));
}

function readConfigText(name: FixtureName): string | undefined {
  const path = join(fixtureDir(name), 'archtide.yml');
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

function listSourceFiles(name: FixtureName): FilePath[] {
  const entries = readdirSync(fixtureDir(name), { recursive: true, encoding: 'utf8' });
  return entries
    .map((entry) => entry.split('\\').join('/'))
    .filter((entry) => SOURCE_FILE.test(entry))
    .sort();
}

const byEdge = (a: ModuleEdge, b: ModuleEdge): number =>
  a.from === b.from ? (a.to < b.to ? -1 : a.to > b.to ? 1 : 0) : a.from < b.from ? -1 : 1;

/** Canonical cycle: rotated to start at its smallest module, first node not repeated. */
function canonicalCycle(cycle: ModuleId[]): ModuleId[] {
  const nodes =
    cycle.length > 1 && cycle[0] === cycle[cycle.length - 1] ? cycle.slice(0, -1) : cycle;
  const smallest = [...nodes].sort()[0];
  const start = smallest === undefined ? 0 : nodes.indexOf(smallest);
  return [...nodes.slice(start), ...nodes.slice(0, start)];
}

function canonicalCycles(cycles: ModuleId[][]): ModuleId[][] {
  return cycles.map(canonicalCycle).sort((a, b) => (a.join('\0') < b.join('\0') ? -1 : 1));
}

function canonicalViolations(violations: Violation[]): Violation[] {
  return violations
    .map((violation) => ({
      ...violation,
      files: [...violation.files].sort((a, b) =>
        `${a.from}\0${a.to}` < `${b.from}\0${b.to}` ? -1 : 1,
      ),
    }))
    .sort((a, b) =>
      `${a.rule.raw}\0${a.edge.from}\0${a.edge.to}` < `${b.rule.raw}\0${b.edge.from}\0${b.edge.to}`
        ? -1
        : 1,
    );
}

// Runs today: guards the hand-written specs against typos and drift from the fixture files.
describe('fixture specs (expected.json consistency)', () => {
  describe.each(FIXTURES)('%s', (name) => {
    const expected = readExpected(name);

    it('lists modules and edges sorted, with no duplicates or self-edges', () => {
      expect(expected.modules).toEqual([...new Set(expected.modules)].sort());
      expect(expected.edges).toEqual([...expected.edges].sort(byEdge));
      const keys = expected.edges.map((edge) => `${edge.from}->${edge.to}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const edge of expected.edges) {
        expect(edge.from).not.toBe(edge.to);
        expect(expected.modules).toContain(edge.from);
        expect(expected.modules).toContain(edge.to);
        expect(Number.isInteger(edge.weight) && edge.weight > 0).toBe(true);
      }
    });

    it('maps exactly the non-test source files on disk, and every module owns a file', () => {
      const analyzed = listSourceFiles(name).filter((file) => !EXCLUDED_BY_DEFAULT.test(file));
      expect(Object.keys(expected.fileToModule).sort()).toEqual(analyzed);
      expect([...new Set(Object.values(expected.fileToModule))].sort()).toEqual(expected.modules);
    });

    it('lists cycles in canonical form', () => {
      expect(expected.cycles).toEqual(canonicalCycles(expected.cycles));
    });
  });
});

describe('e2e: fixtures through the engine', () => {
  async function analyze(name: FixtureName): Promise<{
    config: ArchtideConfig;
    files: FileGraph;
    graph: ModuleGraph;
  }> {
    const config = loadConfig(readConfigText(name));
    const files = await parseProject(fixtureDir(name), config);
    const graph = buildModuleGraph(files, config);
    return { config, files, graph };
  }

  describe.each(FIXTURES)('%s', (name) => {
    it('builds the expected module graph', async () => {
      const expected = readExpected(name);
      const { graph } = await analyze(name);
      expect(graph.modules).toEqual(expected.modules);
      expect(graph.edges).toEqual(expected.edges);
      expect(graph.fileToModule).toEqual(expected.fileToModule);
    });

    it('reports the expected unresolved imports', async () => {
      const expected = readExpected(name);
      const { files } = await analyze(name);
      expect(files.unresolved).toEqual(expected.unresolved);
    });

    it('finds the expected cycles', async () => {
      const expected = readExpected(name);
      const { graph } = await analyze(name);
      expect(canonicalCycles(findCycles(graph))).toEqual(expected.cycles);
    });

    it('reports the expected rule violations', async () => {
      const expected = readExpected(name);
      const { config, files, graph } = await analyze(name);
      const violations = evaluateRules(graph, files, config.rules);
      expect(canonicalViolations(violations)).toEqual(canonicalViolations(expected.violations));
    });

    it('analyze() matches the step-by-step pipeline', async () => {
      const expected = readExpected(name);
      const result = await analyzeProject(fixtureDir(name), readConfigText(name));
      expect(result.graph.modules).toEqual(expected.modules);
      expect(result.graph.edges).toEqual(expected.edges);
      expect(canonicalCycles(result.cycles)).toEqual(expected.cycles);
    });
  });

  it('diffs cycle-base -> cycle as specified in diff.expected.json', async () => {
    const expected = readJson<GraphDiff>(join(fixtureDir('cycle'), 'diff.expected.json'));
    const base = await analyze('cycle-base');
    const head = await analyze('cycle');
    const diff = diffGraphs(base.graph, head.graph);
    expect(diff.addedEdges).toEqual(expected.addedEdges);
    expect(diff.removedEdges).toEqual(expected.removedEdges);
    expect(canonicalCycles(diff.newCycles)).toEqual(expected.newCycles);
    expect(diff.addedModules).toEqual(expected.addedModules);
    expect(diff.removedModules).toEqual(expected.removedModules);
  });
});
