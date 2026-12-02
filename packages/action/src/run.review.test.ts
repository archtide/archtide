/**
 * T1.9a pre-release review: regression tests for the bugs confirmed in the Action flow.
 * All of them were fixed in T1.12; the tests now guard the correct behavior.
 * See docs/qa/v0.1.0-review.md for the findings table.
 */
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { FileGraph, ArchtideConfig } from '@archtide/core';
import { loadEngine, type Engine } from './engine.js';
import type { GitHelpers } from './git.js';
import {
  COMMENT_MARKER,
  buildCommentBody,
  run,
  type ActionContext,
  type IssueComment,
  type RunDeps,
} from './run.js';

const WORKSPACE = '/repo';
const BASE_DIR = '/tmp/archtide-base-review';
const HEAD_DIR = '/tmp/archtide-head-review';
const GITHUB_COMMENT_LIMIT = 65_536;

function config(overrides: Partial<ArchtideConfig> = {}): ArchtideConfig {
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

function makeGit(): GitHelpers {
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
    writeFile: vi.fn(async (_path: string, _content: string) => undefined),
    makeTempDir: vi.fn(async (prefix: string) => (prefix.includes('head') ? HEAD_DIR : BASE_DIR)),
    removeDir: vi.fn(async () => undefined),
  };
}

function makeOctokit(comments: IssueComment[] = []) {
  return {
    rest: {
      issues: {
        listComments: vi.fn(async () => ({ data: comments })),
        createComment: vi.fn(async (_p: { body: string }) => ({})),
        updateComment: vi.fn(async (_p: { comment_id: number; body: string }) => ({})),
      },
    },
  };
}

function makeLog() {
  return {
    info: vi.fn(),
    warning: vi.fn(),
    setFailed: vi.fn(),
    summary: vi.fn(async (_md: string) => undefined),
  };
}

/** Real core engine, with parseProject replaced so no file system is needed. */
async function realEngineWith(head: FileGraph, base: FileGraph, cfg: ArchtideConfig) {
  const real = await loadEngine();
  const engine: Engine = {
    ...real,
    loadConfig: () => cfg,
    parseProject: async (dir: string) => (dir === BASE_DIR ? base : head),
  };
  return engine;
}

function deps(partial: Partial<RunDeps> & Pick<RunDeps, 'engine' | 'context'>): RunDeps {
  return {
    octokit: makeOctokit(),
    inputs: {
      githubToken: 't',
      configPath: 'archtide.yml',
      updateReadme: true,
      failOnViolation: true,
      badge: false,
      badgePath: '.archtide/badge.json',
    },
    git: makeGit(),
    fs: makeFs(),
    log: makeLog(),
    workspace: WORKSPACE,
    ...partial,
  };
}

const uiToDb: FileGraph = {
  files: ['src/db/repo.ts', 'src/ui/page.ts'],
  imports: [{ from: 'src/ui/page.ts', to: 'src/db/repo.ts' }],
  unresolved: [],
};

describe('review: push flow writes a valid README (real engine)', () => {
  it('LA-01: the README gets exactly one ```mermaid fence', async () => {
    const readmePath = join(WORKSPACE, 'README.md');
    const readme = 'Intro\n<!-- archtide:start -->\n<!-- archtide:end -->\n';
    const fs = makeFs({ [readmePath]: readme });
    const engine = await realEngineWith(uiToDb, uiToDb, config());
    await run(deps({ engine, context: pushContext, fs }));

    const written = fs.writeFile.mock.calls[0]?.[1] ?? '';
    expect(written).toContain('graph LR');
    // Was (LA-01): toMermaidBlock() fences the source and injectIntoReadme() fences it again,
    // producing "```mermaid\n```mermaid\ngraph LR ...\n```\n```" (broken rendering).
    expect(written.match(/```mermaid/g)?.length).toBe(1);
  });
});

describe('review: rule enforcement on PRs (real engine)', () => {
  it('LA-02: a PR that does not add the forbidden edge does not fail the check', async () => {
    // ui -> db already exists on the base branch; the PR changes nothing.
    const cfg = config({ rules: [{ kind: 'forbid', from: 'ui', to: 'db', raw: 'ui -> db' }] });
    const engine = await realEngineWith(uiToDb, uiToDb, cfg);
    const log = makeLog();
    const octokit = makeOctokit();
    await run(deps({ engine, context: prContext, log, octokit }));
    // README promises: "the check fails when a PR adds that dependency".
    expect(log.setFailed).not.toHaveBeenCalled();
    const body = octokit.rest.issues.createComment.mock.calls[0]?.[0].body ?? '';
    expect(body).toContain('### Existing violations (not blocking)');
    expect(body).toContain('- `ui -> db`: `ui` → `db` (1 import)');
    expect(body).not.toContain('### Rule violations');
  });

  it('control: a PR that adds the forbidden edge fails the check', async () => {
    const cfg = config({ rules: [{ kind: 'forbid', from: 'ui', to: 'db', raw: 'ui -> db' }] });
    const base: FileGraph = { files: uiToDb.files, imports: [], unresolved: [] };
    const engine = await realEngineWith(uiToDb, base, cfg);
    const log = makeLog();
    await run(deps({ engine, context: prContext, log }));
    expect(log.setFailed).toHaveBeenCalledTimes(1);
  });
});

describe('review: comment upsert', () => {
  it('LA-03: a human comment quoting the marker is not overwritten / does not block the report', async () => {
    const engine = await realEngineWith(uiToDb, uiToDb, config());
    const human = {
      id: 1,
      body: `Why does the bot use ${COMMENT_MARKER}?`,
      user: { login: 'alice', type: 'User' },
    } as IssueComment;
    const octokit = makeOctokit([human]);
    await run(deps({ engine, context: prContext, octokit }));
    // Was (LA-03): the Action called updateComment(comment_id: 1): with a normal token it gets 403
    // (treated as "fork, no permission" → warning, no comment at all); with an admin/PAT
    // token it overwrites the human's comment.
    expect(octokit.rest.issues.updateComment).not.toHaveBeenCalledWith(
      expect.objectContaining({ comment_id: 1 }),
    );
    expect(octokit.rest.issues.createComment).toHaveBeenCalledTimes(1);
  });
});

describe('review: comment size limit', () => {
  it('LA-04: the posted body never exceeds the GitHub comment limit', async () => {
    const real = await loadEngine();
    // 100 long module names force renderPrComment down its truncation path (exactly 65 536).
    const modules = Array.from({ length: 100 }, (_, i) => `m${i}-${'x'.repeat(1000)}`);
    const rendered = real.renderPrComment(
      {
        addedEdges: [],
        removedEdges: [],
        newCycles: [],
        addedModules: modules,
        removedModules: [],
      },
      [],
      'graph LR',
    );
    expect(rendered.length).toBeLessThanOrEqual(GITHUB_COMMENT_LIMIT);

    const twoRules = config({
      rules: [
        { kind: 'forbid', from: 'ui', to: 'db', raw: 'ui -> db' },
        { kind: 'forbid', from: 'db', to: 'ui', raw: 'db -> ui' },
      ],
    });
    // buildCommentBody appends the free-plan warning AFTER the limit was applied.
    expect(buildCommentBody(rendered, twoRules).length).toBeLessThanOrEqual(GITHUB_COMMENT_LIMIT);
  });
});

describe('review: README path stays inside the workspace', () => {
  it('LA-05: readme.path cannot write outside GITHUB_WORKSPACE', async () => {
    const outside = join(WORKSPACE, '../outside.md');
    const fs = makeFs({ [outside]: '<!-- archtide:start -->\n<!-- archtide:end -->\n' });
    const engine = await realEngineWith(
      uiToDb,
      uiToDb,
      config({ readme: { path: '../outside.md', enabled: true } }),
    );
    await run(deps({ engine, context: pushContext, fs }));
    expect(fs.writeFile).not.toHaveBeenCalled();
  });
});
