/** Runs `git <args>` in `cwd` and resolves with stdout; rejects when git exits non-zero. */
export type GitRunner = (args: string[], cwd: string) => Promise<string>;

export interface GitHelpers {
  /** True when `sha` exists as a commit in the local clone. */
  hasCommit(cwd: string, sha: string): Promise<boolean>;
  /** Resolves `rev` (e.g. `HEAD`) to its commit SHA and parent SHAs (`git rev-list --parents -n 1`). */
  getCommit(cwd: string, rev: string): Promise<{ sha: string; parents: string[] }>;
  /** `git worktree add --detach <dir> <sha>`. */
  addWorktree(cwd: string, dir: string, sha: string): Promise<void>;
  /** `git worktree remove --force <dir>`. */
  removeWorktree(cwd: string, dir: string): Promise<void>;
  /** Stages `file` (one path or several), commits as github-actions[bot] and pushes to `branch`. */
  commitAndPush(
    cwd: string,
    file: string | string[],
    message: string,
    branch: string,
  ): Promise<void>;
}

export const BOT_NAME = 'github-actions[bot]';
export const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

export function createGitHelpers(git: GitRunner): GitHelpers {
  return {
    async hasCommit(cwd, sha) {
      try {
        await git(['cat-file', '-e', `${sha}^{commit}`], cwd);
        return true;
      } catch {
        return false;
      }
    },
    async getCommit(cwd, rev) {
      const out = await git(['rev-list', '--parents', '-n', '1', rev, '--'], cwd);
      const [sha, ...parents] = out.trim().split(/\s+/);
      if (!sha) throw new Error(`Could not resolve ${rev} to a commit.`);
      return { sha, parents };
    },
    async addWorktree(cwd, dir, sha) {
      await git(['worktree', 'add', '--detach', dir, sha], cwd);
    },
    async removeWorktree(cwd, dir) {
      await git(['worktree', 'remove', '--force', dir], cwd);
    },
    async commitAndPush(cwd, file, message, branch) {
      await git(['add', '--', ...(Array.isArray(file) ? file : [file])], cwd);
      await git(
        [
          '-c',
          `user.name=${BOT_NAME}`,
          '-c',
          `user.email=${BOT_EMAIL}`,
          'commit',
          '--author',
          `${BOT_NAME} <${BOT_EMAIL}>`,
          '-m',
          message,
        ],
        cwd,
      );
      await git(['push', 'origin', `HEAD:refs/heads/${branch}`], cwd);
    },
  };
}
