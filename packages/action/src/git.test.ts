import { describe, expect, it, vi } from 'vitest';
import { BOT_EMAIL, BOT_NAME, createGitHelpers } from './git.js';

describe('createGitHelpers', () => {
  it('hasCommit returns false when git fails', async () => {
    const runner = vi.fn(async () => {
      throw new Error('fatal: not a valid object');
    });
    expect(await createGitHelpers(runner).hasCommit('/repo', 'abc')).toBe(false);
    expect(runner).toHaveBeenCalledWith(['cat-file', '-e', 'abc^{commit}'], '/repo');
  });

  it('getCommit returns the SHA and parents of a revision', async () => {
    const runner = vi.fn(async () => 'm1 p1 p2\n');
    expect(await createGitHelpers(runner).getCommit('/repo', 'HEAD')).toEqual({
      sha: 'm1',
      parents: ['p1', 'p2'],
    });
    expect(runner).toHaveBeenCalledWith(
      ['rev-list', '--parents', '-n', '1', 'HEAD', '--'],
      '/repo',
    );
  });

  it('getCommit throws when git prints nothing', async () => {
    const runner = vi.fn(async () => '');
    await expect(createGitHelpers(runner).getCommit('/repo', 'HEAD')).rejects.toThrow(
      'Could not resolve HEAD',
    );
  });

  it('adds and removes a detached worktree', async () => {
    const runner = vi.fn(async () => '');
    const git = createGitHelpers(runner);
    await git.addWorktree('/repo', '/tmp/x', 'abc');
    await git.removeWorktree('/repo', '/tmp/x');
    expect(runner.mock.calls).toEqual([
      [['worktree', 'add', '--detach', '/tmp/x', 'abc'], '/repo'],
      [['worktree', 'remove', '--force', '/tmp/x'], '/repo'],
    ]);
  });

  it('commits as github-actions[bot] and pushes to the branch', async () => {
    const runner = vi.fn(async () => '');
    await createGitHelpers(runner).commitAndPush('/repo', 'README.md', 'msg', 'main');
    const calls = runner.mock.calls.map((c) => (c as unknown as [string[]])[0]);
    expect(calls[0]).toEqual(['add', '--', 'README.md']);
    expect(calls[1]).toContain('commit');
    expect(calls[1]).toContain(`${BOT_NAME} <${BOT_EMAIL}>`);
    expect(calls[1]).toContain('msg');
    expect(calls[2]).toEqual(['push', 'origin', 'HEAD:refs/heads/main']);
  });
});
