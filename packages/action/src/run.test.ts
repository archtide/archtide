import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FileGraph,
  GraphDiff,
  ArchtideConfig,
  ModuleGraph,
  Rule,
  Violation,
} from '@archtide/core';
import type { Engine } from './engine.js';
import type { GitHelpers } from './git.js';
import {
  COMMENT_MARKER,
  FETCH_DEPTH_HINT,
  README_COMMIT_MESSAGE,
  run,
  type ActionContext,
  type IssueComment,
  type RunDeps,
} from './run.js';

const WORKSPACE = '/repo';
const BASE_DIR = '/tmp/archtide-base-1';
const HEAD_DIR = '/tmp/archtide-head-1';
const BOT = { login: 'github-actions[bot]', type: 'Bot' };

const CLEAN_BADGE = {
  schemaVersion: 1 as const,
  label: 'architecture',
  message: 'clean',
  color: 'brightgreen',
};
const CLEAN_BADGE_JSON = `${JSON.stringify(CLEAN_BADGE, null, 2)}\n`;

const rule = (raw: string, from: string, to: string): Rule => ({ kind: 'forbid', from, to, raw });

function makeConfig(overrides: Partial<ArchtideConfig> = {}): ArchtideConfig {
  return {
    version: 1,
    include: ['**/*.ts'],
    exclude: [],
    modules: { root: 'src', depth: 1, groups: {} },
    rules: [],
    readme: { path: 'README.md', enabled: true },
    ...overrides,
  };
}

const headFiles: FileGraph = { files: ['src/ui/a.ts'], imports: [], unresolved: [] };
const baseFiles: FileGraph = { files: ['src/ui/b.ts'], imports: [], unresolved: [] };
const headGraph: ModuleGraph = { modules: ['ui', 'db'], edges: [], fileToModule: {} };
const baseGraph: ModuleGraph = { modules: ['ui'], edges: [], fileToModule: {} };
const diff: GraphDiff = {
  addedEdges: [{ from: 'ui', to: 'db', weight: 1 }],
  removedEdges: [],
  newCycles: [],
  addedModules: ['db'],
  removedModules: [],
};

function makeEngine(config: ArchtideConfig, violations: Violation[] = []) {
  return {
    loadConfig: vi.fn(() => config),
    parseProject: vi.fn(async (dir: string) => (dir === BASE_DIR ? baseFiles : headFiles)),
    buildModuleGraph: vi.fn((files: FileGraph) => (files === baseFiles ? baseGraph : headGraph)),
    findCycles: vi.fn(() => []),
    diffGraphs: vi.fn(() => diff),
    evaluateRules: vi.fn(() => violations),
    renderMermaid: vi.fn(() => 'graph LR\n  ui --> db'),
    injectIntoReadme: vi.fn((readme: string) => readme),
    renderPrComment: vi.fn(() => `${COMMENT_MARKER}\n## Architecture changes`),
    renderBadge: vi.fn(() => CLEAN_BADGE),
  } satisfies Engine;
}

function makeOctokit(pages: IssueComment[][] = [[]]) {
  return {
    rest: {
      issues: {
        listComments: vi.fn(async ({ page }: { page: number }) => ({
          data: pages[page - 1] ?? [],
        })),
        createComment: vi.fn(async (_params: { body: string }) => ({})),
        updateComment: vi.fn(async (_params: { body: string }) => ({})),
      },
    },
  };
}

function makeGit(): GitHelpers & { [K in keyof GitHelpers]: ReturnType<typeof vi.fn> } {
  return {
    hasCommit: vi.fn(async () => true),
    getCommit: vi.fn(async () => ({ sha: 'head456', parents: ['base123'] })),
    addWorktree: vi.fn(async () => undefined),
    removeWorktree: vi.fn(async () => undefined),
    commitAndPush: vi.fn(async () => undefined),
  };
}

function makeFs(files: Record<string, string> = {}) {
  return {
    readFile: vi.fn(async (path: string) => files[path]),
    writeFile: vi.fn(async () => undefined),
    makeTempDir: vi.fn(async (prefix: string) => (prefix.includes('head') ? HEAD_DIR : BASE_DIR)),
    removeDir: vi.fn(async () => undefined),
  };
}

function makeLog() {
  return {
    info: vi.fn(),
    warning: vi.fn(),
    setFailed: vi.fn(),
    summary: vi.fn(async () => undefined),
  };
}

const prContext: ActionContext = {
  eventName: 'pull_request',
  ref: 'refs/pull/7/merge',
  repo: { owner: 'acme', repo: 'app' },
  payload: {
    pull_request: {
      number: 7,
      base: { sha: 'base123', ref: 'main' },
      head: { sha: 'head456', ref: 'feature' },
    },
    repository: { default_branch: 'main' },
  },
};

const pushContext: ActionContext = {
  eventName: 'push',
  ref: 'refs/heads/main',
  repo: { owner: 'acme', repo: 'app' },
  payload: { repository: { default_branch: 'main' } },
};

function makeDeps(parts: {
  engine: ReturnType<typeof makeEngine>;
  context?: ActionContext;
  octokit?: ReturnType<typeof makeOctokit>;
  git?: ReturnType<typeof makeGit>;
  fs?: ReturnType<typeof makeFs>;
  failOnViolation?: boolean;
  updateReadme?: boolean;
  badge?: boolean;
  badgePath?: string;
}) {
  const deps = {
    engine: parts.engine,
    octokit: parts.octokit ?? makeOctokit(),
    context: parts.context ?? prContext,
    inputs: {
      githubToken: 'token',
      configPath: 'archtide.yml',
      updateReadme: parts.updateReadme ?? true,
      failOnViolation: parts.failOnViolation ?? true,
      badge: parts.badge ?? false,
      badgePath: parts.badgePath ?? '.archtide/badge.json',
    },
    git: parts.git ?? makeGit(),
    fs: parts.fs ?? makeFs(),
    log: makeLog(),
    workspace: WORKSPACE,
  };
  return deps satisfies RunDeps;
}

const violation: Violation = {
  rule: rule('ui -> db', 'ui', 'db'),
  edge: { from: 'ui', to: 'db', weight: 1 },
  files: [{ from: 'src/ui/a.ts', to: 'src/db/b.ts' }],
};

describe('run — pull_request', () => {
  let engine: ReturnType<typeof makeEngine>;
  beforeEach(() => {
    engine = makeEngine(makeConfig());
  });

  it('analyzes head and base, diffs them and creates a new comment', async () => {
    const deps = makeDeps({ engine });
    await run(deps);

    expect(deps.fs.readFile).toHaveBeenCalledWith(join(WORKSPACE, 'archtide.yml'));
    expect(engine.parseProject).toHaveBeenCalledWith(HEAD_DIR, expect.anything());
    expect(deps.git.addWorktree).toHaveBeenCalledWith(WORKSPACE, HEAD_DIR, 'head456');
    expect(deps.git.removeWorktree).toHaveBeenCalledWith(WORKSPACE, HEAD_DIR);
    expect(deps.fs.removeDir).toHaveBeenCalledWith(HEAD_DIR);
    expect(engine.parseProject).toHaveBeenCalledWith(BASE_DIR, expect.anything());
    expect(deps.git.addWorktree).toHaveBeenCalledWith(WORKSPACE, BASE_DIR, 'base123');
    expect(deps.git.removeWorktree).toHaveBeenCalledWith(WORKSPACE, BASE_DIR);
    expect(deps.fs.removeDir).toHaveBeenCalledWith(BASE_DIR);
    expect(engine.diffGraphs).toHaveBeenCalledWith(baseGraph, headGraph);
    expect(engine.renderMermaid).toHaveBeenCalledWith(headGraph, { highlight: diff });

    expect(deps.octokit.rest.issues.createComment).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'app',
      issue_number: 7,
      body: expect.stringContaining(COMMENT_MARKER),
    });
    expect(deps.octokit.rest.issues.updateComment).not.toHaveBeenCalled();
    expect(deps.log.summary).toHaveBeenCalledWith(expect.stringContaining('Architecture changes'));
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });

  it('updates the existing marked comment, paginating to find it', async () => {
    const filler = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, body: 'lgtm' }));
    const octokit = makeOctokit([filler, [{ id: 555, body: `${COMMENT_MARKER}\nold`, user: BOT }]]);
    const deps = makeDeps({ engine, octokit });
    await run(deps);

    expect(octokit.rest.issues.listComments).toHaveBeenCalledTimes(2);
    expect(octokit.rest.issues.updateComment).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'app',
      comment_id: 555,
      body: expect.stringContaining('Architecture changes'),
    });
    expect(octokit.rest.issues.createComment).not.toHaveBeenCalled();
  });

  it('adds the marker when the rendered comment lacks it', async () => {
    engine.renderPrComment.mockReturnValue('## Architecture changes');
    const deps = makeDeps({ engine });
    await run(deps);
    const body = deps.octokit.rest.issues.createComment.mock.calls[0]?.[0] as { body: string };
    expect(body.body.startsWith(COMMENT_MARKER)).toBe(true);
  });

  it('fails the check when violations exist and fail-on-violation is true', async () => {
    engine = makeEngine(makeConfig({ rules: [violation.rule] }), [violation]);
    const deps = makeDeps({ engine });
    await run(deps);

    expect(deps.octokit.rest.issues.createComment).toHaveBeenCalled();
    expect(deps.log.setFailed).toHaveBeenCalledWith(expect.stringContaining('ui -> db'));
  });

  it('only warns on violations when fail-on-violation is false', async () => {
    engine = makeEngine(makeConfig({ rules: [violation.rule] }), [violation]);
    const deps = makeDeps({ engine, failOnViolation: false });
    await run(deps);

    expect(deps.log.setFailed).not.toHaveBeenCalled();
    expect(deps.log.warning).toHaveBeenCalledWith(expect.stringContaining('ui -> db'));
  });

  it('enforces only the first rule and warns about the extra ones in the comment', async () => {
    const rules = [
      rule('ui -> db', 'ui', 'db'),
      rule('db -> ui', 'db', 'ui'),
      rule('a -> b', 'a', 'b'),
    ];
    engine = makeEngine(makeConfig({ rules }));
    const deps = makeDeps({ engine });
    await run(deps);

    expect(engine.evaluateRules).toHaveBeenCalledWith(headGraph, headFiles, [rules[0]]);
    const { body } = deps.octokit.rest.issues.createComment.mock.calls[0]?.[0] as { body: string };
    expect(body).toContain('Only the first rule is enforced');
    expect(body).toContain('2 more rule(s)');
  });

  it('does not add the extra-rules warning with a single rule', async () => {
    engine = makeEngine(makeConfig({ rules: [violation.rule] }));
    const deps = makeDeps({ engine });
    await run(deps);
    const { body } = deps.octokit.rest.issues.createComment.mock.calls[0]?.[0] as { body: string };
    expect(body).not.toContain('Only the first rule is enforced');
  });

  it('warns instead of crashing on a 403 from a fork PR, and still fails on violations', async () => {
    engine = makeEngine(makeConfig({ rules: [violation.rule] }), [violation]);
    const octokit = makeOctokit();
    octokit.rest.issues.createComment.mockRejectedValue(
      Object.assign(new Error('Resource not accessible by integration'), { status: 403 }),
    );
    const deps = makeDeps({ engine, octokit });
    await run(deps);

    expect(deps.log.warning).toHaveBeenCalledWith(
      expect.stringContaining('insufficient permissions'),
    );
    expect(deps.log.summary).toHaveBeenCalled();
    expect(deps.log.setFailed).toHaveBeenCalledTimes(1);
    expect(deps.log.setFailed).toHaveBeenCalledWith(expect.stringContaining('forbidden'));
  });

  it('fails on non-permission API errors', async () => {
    const octokit = makeOctokit();
    octokit.rest.issues.listComments.mockRejectedValue(
      Object.assign(new Error('Server Error'), { status: 500 }),
    );
    const deps = makeDeps({ engine, octokit });
    await run(deps);
    expect(deps.log.setFailed).toHaveBeenCalledWith('Server Error');
  });

  it('fails with a fetch-depth hint when the base commit is missing', async () => {
    const git = makeGit();
    git.hasCommit.mockResolvedValue(false);
    const deps = makeDeps({ engine, git });
    await run(deps);

    expect(deps.log.setFailed).toHaveBeenCalledWith(expect.stringContaining(FETCH_DEPTH_HINT));
    expect(git.addWorktree).not.toHaveBeenCalled();
    expect(deps.octokit.rest.issues.createComment).not.toHaveBeenCalled();
  });

  it('cleans up the base worktree when base analysis throws', async () => {
    engine.parseProject.mockImplementation(async (dir: string) => {
      if (dir === BASE_DIR) throw new Error('parse failed');
      return headFiles;
    });
    const deps = makeDeps({ engine });
    await run(deps);

    expect(deps.git.removeWorktree).toHaveBeenCalledWith(WORKSPACE, BASE_DIR);
    expect(deps.fs.removeDir).toHaveBeenCalledWith(BASE_DIR);
    expect(deps.log.setFailed).toHaveBeenCalledWith('parse failed');
  });
});

describe('run — push', () => {
  const README = 'Intro\n<!-- archtide:start -->\nold\n<!-- archtide:end -->\n';
  const readmePath = join(WORKSPACE, 'README.md');

  it('does not commit when the README is unchanged', async () => {
    const engine = makeEngine(makeConfig());
    const fs = makeFs({ [readmePath]: README });
    const deps = makeDeps({ engine, context: pushContext, fs });
    await run(deps);

    expect(engine.injectIntoReadme).toHaveBeenCalledWith(README, 'graph LR\n  ui --> db');
    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(deps.git.commitAndPush).not.toHaveBeenCalled();
  });

  it('writes, commits and pushes when the README changed', async () => {
    const engine = makeEngine(makeConfig());
    engine.injectIntoReadme.mockReturnValue('new readme');
    const fs = makeFs({ [readmePath]: README });
    const deps = makeDeps({ engine, context: pushContext, fs });
    await run(deps);

    expect(fs.writeFile).toHaveBeenCalledWith(readmePath, 'new readme');
    expect(deps.git.commitAndPush).toHaveBeenCalledWith(
      WORKSPACE,
      'README.md',
      README_COMMIT_MESSAGE,
      'main',
    );
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });

  it('warns instead of crashing when the push is forbidden', async () => {
    const engine = makeEngine(makeConfig());
    engine.injectIntoReadme.mockReturnValue('new readme');
    const git = makeGit();
    git.commitAndPush.mockRejectedValue(new Error('remote: Permission denied ... 403'));
    const deps = makeDeps({
      engine,
      context: pushContext,
      git,
      fs: makeFs({ [readmePath]: README }),
    });
    await run(deps);

    expect(deps.log.warning).toHaveBeenCalledWith(expect.stringContaining('contents: write'));
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });

  it('skips pushes to a non-default branch', async () => {
    const engine = makeEngine(makeConfig());
    const deps = makeDeps({ engine, context: { ...pushContext, ref: 'refs/heads/feature' } });
    await run(deps);
    expect(engine.parseProject).not.toHaveBeenCalled();
  });

  it('skips when update-readme is false', async () => {
    const engine = makeEngine(makeConfig());
    const deps = makeDeps({ engine, context: pushContext, updateReadme: false });
    await run(deps);
    expect(engine.parseProject).not.toHaveBeenCalled();
  });

  it('warns and does not touch a README without markers', async () => {
    const engine = makeEngine(makeConfig());
    const fs = makeFs({ [readmePath]: 'no markers here' });
    const deps = makeDeps({ engine, context: pushContext, fs });
    await run(deps);
    expect(deps.log.warning).toHaveBeenCalledWith(expect.stringContaining('markers'));
    expect(fs.writeFile).not.toHaveBeenCalled();
  });
});

describe('run — T1.12 review fixes', () => {
  it('S1: skips pull_request_target with a clear warning', async () => {
    const engine = makeEngine(makeConfig());
    const deps = makeDeps({ engine, context: { ...prContext, eventName: 'pull_request_target' } });
    await run(deps);
    expect(deps.log.warning).toHaveBeenCalledWith(expect.stringContaining('pull_request_target'));
    expect(engine.loadConfig).not.toHaveBeenCalled();
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });

  it('S2: diffs against HEAD^1 when HEAD is the refs/pull/N/merge commit', async () => {
    const engine = makeEngine(makeConfig());
    const git = makeGit();
    git.getCommit.mockResolvedValue({ sha: 'merge999', parents: ['newbase', 'head456'] });
    const deps = makeDeps({ engine, git });
    await run(deps);
    expect(git.hasCommit).toHaveBeenCalledWith(WORKSPACE, 'newbase');
    expect(git.addWorktree).toHaveBeenCalledWith(WORKSPACE, BASE_DIR, 'newbase');
    expect(git.addWorktree).toHaveBeenCalledWith(WORKSPACE, HEAD_DIR, 'merge999');
  });

  it('S2: keeps pr.base.sha when HEAD is the PR head itself (even a merge commit)', async () => {
    const engine = makeEngine(makeConfig());
    const git = makeGit();
    git.getCommit.mockResolvedValue({ sha: 'head456', parents: ['x', 'y'] });
    const deps = makeDeps({ engine, git });
    await run(deps);
    expect(git.addWorktree).toHaveBeenCalledWith(WORKSPACE, BASE_DIR, 'base123');
  });

  it('S3: cleans up the head worktree when head analysis throws', async () => {
    const engine = makeEngine(makeConfig());
    engine.parseProject.mockRejectedValue(new Error('head parse failed'));
    const deps = makeDeps({ engine });
    await run(deps);
    expect(deps.git.removeWorktree).toHaveBeenCalledWith(WORKSPACE, HEAD_DIR);
    expect(deps.fs.removeDir).toHaveBeenCalledWith(HEAD_DIR);
    expect(deps.log.setFailed).toHaveBeenCalledWith('head parse failed');
  });

  it('S4: resolves modules.root auto once from head and uses it for base and head', async () => {
    const engine = makeEngine(makeConfig({ modules: { root: 'auto', depth: 1, groups: {} } }));
    const deps = makeDeps({ engine });
    await run(deps);
    const roots = engine.buildModuleGraph.mock.calls.map(
      (c) => (c as unknown as [FileGraph, ArchtideConfig])[1].modules.root,
    );
    expect(roots).toEqual(['src', 'src']); // head has src/ui/a.ts
  });

  describe('T2.6: workspace module mode is decided once, from head', () => {
    const autoConfig = makeConfig({ modules: { root: 'auto', depth: 1, groups: {} } });
    const core = { name: '@x/core', dir: 'packages/core' };
    const web = { name: '@x/web', dir: 'apps/web' };
    const legacy = { name: '@x/legacy', dir: 'packages/legacy' };

    function runWith(head: FileGraph, base: FileGraph, config = autoConfig) {
      const engine = makeEngine(config);
      engine.parseProject.mockImplementation(async (dir: string) =>
        dir === BASE_DIR ? base : head,
      );
      const deps = makeDeps({ engine });
      return { engine, done: run(deps), deps };
    }
    const calls = (engine: ReturnType<typeof makeEngine>) =>
      engine.buildModuleGraph.mock.calls as unknown as Array<[FileGraph, ArchtideConfig]>;

    it('keeps root auto and gives base the union of head and base packages', async () => {
      const head: FileGraph = {
        files: ['packages/core/src/a.ts', 'apps/web/src/b.ts'],
        imports: [],
        unresolved: [],
        workspacePackages: [web, core],
      };
      const base: FileGraph = {
        files: ['packages/core/src/a.ts', 'packages/legacy/src/c.ts'],
        imports: [],
        unresolved: [],
        workspacePackages: [core, legacy],
      };
      const { engine, done, deps } = runWith(head, base);
      await done;
      expect(deps.log.setFailed).not.toHaveBeenCalled();
      const [headCall, baseCall] = calls(engine);
      expect(headCall?.[0]).toBe(head);
      expect(headCall?.[1].modules.root).toBe('auto');
      expect(baseCall?.[1].modules.root).toBe('auto');
      expect(baseCall?.[0].files).toEqual(base.files);
      expect(baseCall?.[0].workspacePackages).toEqual([web, core, legacy]);
    });

    it('carries a root package (dir ".") from head to base so both use the same layout', async () => {
      const rootPkg = { name: 'hono', dir: '.' };
      const adapter = { name: '@hono/bun', dir: 'adapters/bun' };
      const head: FileGraph = {
        files: ['src/router/a.ts', 'adapters/bun/src/index.ts'],
        imports: [],
        unresolved: [],
        workspacePackages: [rootPkg, adapter],
      };
      // Base predates `- '.'` in pnpm-workspace.yaml: only the adapter was a package.
      const base: FileGraph = {
        files: ['src/router/a.ts', 'adapters/bun/src/index.ts'],
        imports: [],
        unresolved: [],
        workspacePackages: [adapter],
      };
      const { engine, done } = runWith(head, base);
      await done;
      const [headCall, baseCall] = calls(engine);
      expect(headCall?.[1].modules.root).toBe('auto');
      expect(baseCall?.[1].modules.root).toBe('auto');
      expect(baseCall?.[0].workspacePackages).toEqual([rootPkg, adapter]);
    });

    it('applies the workspace layout to a base that was not a monorepo yet', async () => {
      const head: FileGraph = {
        files: ['packages/core/src/a.ts', 'src/old.ts'],
        imports: [],
        unresolved: [],
        workspacePackages: [core],
      };
      const base: FileGraph = { files: ['src/old.ts'], imports: [], unresolved: [] };
      const { engine, done } = runWith(head, base);
      await done;
      const [, baseCall] = calls(engine);
      expect(baseCall?.[1].modules.root).toBe('auto');
      expect(baseCall?.[0].workspacePackages).toEqual([core]);
    });

    it('drops the workspace layout from base when head is no longer a monorepo', async () => {
      const head: FileGraph = { files: ['src/ui/a.ts'], imports: [], unresolved: [] };
      const base: FileGraph = {
        files: ['packages/core/src/a.ts'],
        imports: [],
        unresolved: [],
        workspacePackages: [core],
      };
      const { engine, done } = runWith(head, base);
      await done;
      const [headCall, baseCall] = calls(engine);
      expect(headCall?.[1].modules.root).toBe('src');
      expect(baseCall?.[1].modules.root).toBe('src');
      expect(baseCall?.[0].workspacePackages).toBeUndefined();
    });

    it('lets explicit module config win: no workspace layout on either side', async () => {
      const head: FileGraph = {
        files: ['packages/core/src/a.ts'],
        imports: [],
        unresolved: [],
        workspacePackages: [core],
      };
      const config = makeConfig({ modules: { root: 'packages', depth: 1, groups: {} } });
      const { engine, done } = runWith(head, { ...head }, config);
      await done;
      expect(calls(engine).map(([, c]) => c.modules.root)).toEqual(['packages', 'packages']);
    });
  });

  it('LA-02: passes pre-existing violations as not blocking and does not fail', async () => {
    const old: Violation = { ...violation, edge: { from: 'a', to: 'b', weight: 1 } };
    const engine = makeEngine(makeConfig({ rules: [violation.rule] }), [old]);
    const deps = makeDeps({ engine });
    await run(deps);
    expect(engine.renderPrComment).toHaveBeenCalledWith(diff, [], expect.any(String), {
      existingViolations: [old],
      notes: [],
    });
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });

  it('LA-06: writes the job summary before the comment, even when the API fails', async () => {
    const engine = makeEngine(makeConfig());
    const octokit = makeOctokit();
    octokit.rest.issues.listComments.mockRejectedValue(
      Object.assign(new Error('Server Error'), { status: 500 }),
    );
    const deps = makeDeps({ engine, octokit });
    await run(deps);
    expect(deps.log.summary).toHaveBeenCalledWith(expect.stringContaining('Architecture changes'));
    expect(deps.log.setFailed).toHaveBeenCalledWith('Server Error');
  });

  it('S5: a rejected README push (protected branch / non-fast-forward) only warns', async () => {
    const engine = makeEngine(makeConfig());
    engine.injectIntoReadme.mockReturnValue('new readme');
    const git = makeGit();
    git.commitAndPush.mockRejectedValue(
      new Error(
        'git push failed: ! [remote rejected] HEAD -> main (protected branch hook declined)',
      ),
    );
    const readmePath = join(WORKSPACE, 'README.md');
    const fs = makeFs({ [readmePath]: '<!-- archtide:start -->\n<!-- archtide:end -->\n' });
    const deps = makeDeps({ engine, context: pushContext, git, fs });
    await run(deps);
    expect(deps.log.warning).toHaveBeenCalledWith(expect.stringContaining('may be protected'));
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });
});

describe('run — push with badge', () => {
  const README = 'Intro\n<!-- archtide:start -->\nold\n<!-- archtide:end -->\n';
  const readmePath = join(WORKSPACE, 'README.md');
  const badgeAbs = join(WORKSPACE, '.archtide/badge.json');

  it('does not commit when README and badge are both unchanged', async () => {
    const engine = makeEngine(makeConfig());
    const fs = makeFs({ [readmePath]: README, [badgeAbs]: CLEAN_BADGE_JSON });
    const deps = makeDeps({ engine, context: pushContext, fs, badge: true });
    await run(deps);

    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(deps.git.commitAndPush).not.toHaveBeenCalled();
  });

  it('commits only the badge when the README is unchanged', async () => {
    const engine = makeEngine(makeConfig());
    const fs = makeFs({ [readmePath]: README });
    const deps = makeDeps({ engine, context: pushContext, fs, badge: true });
    await run(deps);

    expect(fs.writeFile).toHaveBeenCalledTimes(1);
    expect(fs.writeFile).toHaveBeenCalledWith(badgeAbs, CLEAN_BADGE_JSON);
    expect(deps.git.commitAndPush).toHaveBeenCalledWith(
      WORKSPACE,
      '.archtide/badge.json',
      README_COMMIT_MESSAGE,
      'main',
    );
  });

  it('commits README and badge together in one commit', async () => {
    const engine = makeEngine(makeConfig());
    engine.injectIntoReadme.mockReturnValue('new readme');
    const fs = makeFs({ [readmePath]: README });
    const deps = makeDeps({ engine, context: pushContext, fs, badge: true });
    await run(deps);

    expect(deps.git.commitAndPush).toHaveBeenCalledTimes(1);
    expect(deps.git.commitAndPush).toHaveBeenCalledWith(
      WORKSPACE,
      ['README.md', '.archtide/badge.json'],
      README_COMMIT_MESSAGE,
      'main',
    );
  });

  it('writes the badge even when update-readme is false', async () => {
    const engine = makeEngine(makeConfig());
    const deps = makeDeps({ engine, context: pushContext, updateReadme: false, badge: true });
    await run(deps);

    expect(engine.injectIntoReadme).not.toHaveBeenCalled();
    expect(deps.fs.writeFile).toHaveBeenCalledWith(badgeAbs, CLEAN_BADGE_JSON);
  });

  it('does not write a badge unless the badge input is true', async () => {
    const engine = makeEngine(makeConfig());
    const deps = makeDeps({ engine, context: pushContext, fs: makeFs({ [readmePath]: README }) });
    await run(deps);
    expect(engine.renderBadge).not.toHaveBeenCalled();
  });

  it('rejects a badge-path outside the workspace with a warning', async () => {
    const engine = makeEngine(makeConfig());
    const fs = makeFs({ [readmePath]: README });
    const deps = makeDeps({
      engine,
      context: pushContext,
      fs,
      badge: true,
      badgePath: '../outside/badge.json',
    });
    await run(deps);

    expect(deps.log.warning).toHaveBeenCalledWith(expect.stringContaining('badge-path'));
    expect(engine.renderBadge).not.toHaveBeenCalled();
    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(deps.git.commitAndPush).not.toHaveBeenCalled();
  });

  it('evaluates only the first rule, over all head violations', async () => {
    const second = rule('db -> ui', 'db', 'ui');
    const engine = makeEngine(makeConfig({ rules: [violation.rule, second] }), [violation]);
    const deps = makeDeps({ engine, context: pushContext, badge: true, updateReadme: false });
    await run(deps);

    expect(engine.evaluateRules).toHaveBeenCalledWith(headGraph, headFiles, [violation.rule]);
    expect(engine.renderBadge).toHaveBeenCalledWith(headGraph, [violation]);
  });

  it('keeps a failed push as a warning', async () => {
    const engine = makeEngine(makeConfig());
    const git = makeGit();
    git.commitAndPush.mockRejectedValue(new Error('remote: Permission denied ... 403'));
    const deps = makeDeps({
      engine,
      context: pushContext,
      git,
      updateReadme: false,
      badge: true,
    });
    await run(deps);

    expect(deps.log.warning).toHaveBeenCalledWith(expect.stringContaining('contents: write'));
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });
});

describe('run — other events', () => {
  it('does nothing for unrelated events', async () => {
    const engine = makeEngine(makeConfig());
    const deps = makeDeps({ engine, context: { ...pushContext, eventName: 'schedule' } });
    await run(deps);
    expect(engine.loadConfig).not.toHaveBeenCalled();
    expect(deps.log.setFailed).not.toHaveBeenCalled();
  });
});
