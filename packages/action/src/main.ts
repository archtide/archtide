import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as core from '@actions/core';
import * as github from '@actions/github';
import { loadEngine } from './engine.js';
import { createGitHelpers, type GitRunner } from './git.js';
import {
  DEFAULT_BADGE_PATH,
  run,
  type ActionContext,
  type FileSystem,
  type OctokitLike,
} from './run.js';

const runGit: GitRunner = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(
          new Error(`git ${args.join(' ')} failed: ${String(stderr).trim() || error.message}`),
        );
      } else {
        resolve(String(stdout));
      }
    });
  });

const nodeFs: FileSystem = {
  async readFile(path) {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  },
  async writeFile(path, content) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, 'utf8');
  },
  makeTempDir: (prefix) => mkdtemp(join(tmpdir(), prefix)),
  removeDir: (path) => rm(path, { recursive: true, force: true }),
};

/** Reads an optional boolean input: a missing or empty value means `fallback`. */
function optionalBooleanInput(name: string, fallback: boolean): boolean {
  const value = core.getInput(name).trim().toLowerCase();
  if (value === '') return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new TypeError(`Input "${name}" must be "true" or "false", got "${value}".`);
}

async function main(): Promise<void> {
  try {
    const inputs = {
      githubToken: core.getInput('github-token', { required: true }),
      configPath: core.getInput('config-path') || 'archtide.yml',
      updateReadme: core.getBooleanInput('update-readme'),
      failOnViolation: core.getBooleanInput('fail-on-violation'),
      badge: optionalBooleanInput('badge', false),
      badgePath: core.getInput('badge-path') || DEFAULT_BADGE_PATH,
    };
    const octokit: OctokitLike = github.getOctokit(inputs.githubToken);
    const context: ActionContext = {
      eventName: github.context.eventName,
      ref: github.context.ref,
      repo: github.context.repo,
      payload: github.context.payload as ActionContext['payload'],
    };
    await run({
      engine: await loadEngine(),
      octokit,
      context,
      inputs,
      git: createGitHelpers(runGit),
      fs: nodeFs,
      log: {
        info: (m) => core.info(m),
        warning: (m) => core.warning(m),
        setFailed: (m) => core.setFailed(m),
        summary: async (md) => {
          await core.summary.addRaw(md, true).write();
        },
      },
      workspace: process.env.GITHUB_WORKSPACE ?? process.cwd(),
    });
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}

void main();
