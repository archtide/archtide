import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '@actions/core';
import * as github from '@actions/github';
import { loadEngine } from './engine.js';
import { createGitHelpers, type GitRunner } from './git.js';
import { run, type ActionContext, type FileSystem, type OctokitLike } from './run.js';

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
  writeFile: (path, content) => writeFile(path, content, 'utf8'),
  makeTempDir: (prefix) => mkdtemp(join(tmpdir(), prefix)),
  removeDir: (path) => rm(path, { recursive: true, force: true }),
};

async function main(): Promise<void> {
  try {
    const inputs = {
      githubToken: core.getInput('github-token', { required: true }),
      configPath: core.getInput('config-path') || 'archtide.yml',
      updateReadme: core.getBooleanInput('update-readme'),
      failOnViolation: core.getBooleanInput('fail-on-violation'),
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
