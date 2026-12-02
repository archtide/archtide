// Smoke test: runs the full Action `run()` with the real engine against the fixtures
// (base = fixtures/cycle-base, head = fixtures/cycle). Only GitHub (Octokit), git and the
// temp-dir handling are mocked; config and sources are read from disk.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { loadEngine } from '../src/engine.js';
import type { GitHelpers } from '../src/git.js';
import { COMMENT_MARKER, run, type FileSystem, type OctokitLike } from '../src/run.js';

const FIXTURES_DIR = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const HEAD_DIR = `${FIXTURES_DIR}cycle`;
const BASE_DIR = `${FIXTURES_DIR}cycle-base`;

describe('smoke: run() on fixtures/cycle-base -> fixtures/cycle', () => {
  it('renders and posts the PR comment with the real engine', async () => {
    const createComment = vi.fn(async (_: { body: string }) => ({}));
    const octokit: OctokitLike = {
      rest: {
        issues: {
          listComments: vi.fn(async () => ({ data: [] })),
          createComment,
          updateComment: vi.fn(async () => ({})),
        },
      },
    };
    const git: GitHelpers = {
      hasCommit: vi.fn(async () => true),
      getCommit: vi.fn(async () => ({ sha: 'head-sha', parents: ['base-sha'] })),
      // The head "worktree" is fixtures/cycle and the base one is fixtures/cycle-base.
      addWorktree: vi.fn(async () => undefined),
      removeWorktree: vi.fn(async () => undefined),
      commitAndPush: vi.fn(async () => undefined),
    };
    const fs: FileSystem = {
      readFile: async (path) => {
        try {
          return await readFile(path, 'utf8');
        } catch {
          return undefined;
        }
      },
      writeFile: vi.fn(async () => undefined),
      makeTempDir: async (prefix) => (prefix.includes('head') ? HEAD_DIR : BASE_DIR),
      removeDir: vi.fn(async () => undefined),
    };
    const log = {
      info: vi.fn(),
      warning: vi.fn(),
      setFailed: vi.fn(),
      summary: vi.fn(async () => undefined),
    };

    await run({
      engine: await loadEngine(),
      octokit,
      context: {
        eventName: 'pull_request',
        ref: 'refs/pull/1/merge',
        repo: { owner: 'acme', repo: 'shop' },
        payload: {
          pull_request: {
            number: 1,
            base: { sha: 'base-sha', ref: 'main' },
            head: { sha: 'head-sha', ref: 'feature' },
          },
        },
      },
      inputs: {
        githubToken: 'token',
        configPath: 'archtide.yml',
        updateReadme: false,
        failOnViolation: true,
      },
      git,
      fs,
      log,
      workspace: HEAD_DIR,
    });

    expect(createComment).toHaveBeenCalledTimes(1);
    const body = createComment.mock.calls[0]?.[0].body ?? '';
    console.log(`\n----- rendered PR comment -----\n${body}\n----- end -----`);

    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain('ui');
    expect(body).toContain('db');
    expect(body.match(/```mermaid/g)).toHaveLength(1); // fenced exactly once
    expect(body).toContain('graph LR');
    expect(log.setFailed).toHaveBeenCalledWith(expect.stringContaining('ui -> db'));
  });
});
