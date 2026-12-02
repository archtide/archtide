import { isAbsolute, join, relative, resolve } from 'node:path';
import {
  GITHUB_COMMENT_LIMIT,
  resolveRoot,
  usesWorkspaceModules,
  type FileGraph,
  type FilePath,
  type ArchtideConfig,
  type ModuleEdge,
  type Violation,
} from '@archtide/core';
import type { Engine } from './engine.js';
import type { GitHelpers } from './git.js';

export const COMMENT_MARKER = '<!-- archtide:comment -->';
export const README_START = '<!-- archtide:start -->';
export const README_END = '<!-- archtide:end -->';
export const README_COMMIT_MESSAGE = 'docs: update architecture diagram [skip ci]';
export const DEFAULT_BADGE_PATH = '.archtide/badge.json';
export const EXTRA_RULES_WARNING =
  '> ⚠️ Only the first rule is enforced on the free plan; {count} more rule(s) in your config were ignored.';
export const FETCH_DEPTH_HINT =
  'Set `fetch-depth: 0` on actions/checkout so the base commit is available.';
export const PULL_REQUEST_TARGET_WARNING =
  'Archtide does not support the pull_request_target event in v0.1.0 ' +
  '(actions/checkout checks out the base branch there, so the diff would be wrong). ' +
  'Use the pull_request event instead; skipping.';
const TRUNCATED_NOTE = '\n\n_Comment truncated: it exceeded the GitHub comment size limit._';
const MERGE_REF = /^refs\/pull\/\d+\/merge$/;

export interface ActionInputs {
  githubToken: string;
  configPath: string;
  updateReadme: boolean;
  failOnViolation: boolean;
  /** Write the shields.io endpoint badge JSON on default-branch pushes (default false). */
  badge?: boolean;
  /** Badge JSON path relative to the workspace (default `.archtide/badge.json`). */
  badgePath?: string;
}

export interface ActionLogger {
  info(message: string): void;
  warning(message: string): void;
  setFailed(message: string): void;
  /** Appends markdown to the job summary. */
  summary(markdown: string): Promise<void>;
}

export interface PullRequestPayload {
  number: number;
  base: { sha: string; ref: string };
  head: { sha: string; ref: string };
}

export interface ActionContext {
  eventName: string;
  ref: string;
  repo: { owner: string; repo: string };
  payload: {
    pull_request?: PullRequestPayload;
    repository?: { default_branch?: string };
  };
}

export interface IssueComment {
  id: number;
  body?: string | null;
  user?: { login: string; type: string } | null;
}

/** The subset of Octokit used by the Action (structurally compatible with `getOctokit()`). */
export interface OctokitLike {
  rest: {
    issues: {
      listComments(params: {
        owner: string;
        repo: string;
        issue_number: number;
        per_page: number;
        page: number;
      }): Promise<{ data: IssueComment[] }>;
      createComment(params: {
        owner: string;
        repo: string;
        issue_number: number;
        body: string;
      }): Promise<unknown>;
      updateComment(params: {
        owner: string;
        repo: string;
        comment_id: number;
        body: string;
      }): Promise<unknown>;
    };
  };
}

export interface FileSystem {
  /** Resolves `undefined` when the file does not exist. */
  readFile(path: string): Promise<string | undefined>;
  writeFile(path: string, content: string): Promise<void>;
  /** Creates a fresh temporary directory and returns its path. */
  makeTempDir(prefix: string): Promise<string>;
  removeDir(path: string): Promise<void>;
}

export interface RunDeps {
  engine: Engine;
  octokit: OctokitLike;
  context: ActionContext;
  inputs: ActionInputs;
  git: GitHelpers;
  fs: FileSystem;
  log: ActionLogger;
  /** Absolute path of the checked-out repository (GITHUB_WORKSPACE). */
  workspace: string;
}

const PAGE_SIZE = 100;

export async function run(deps: RunDeps): Promise<void> {
  try {
    const { context } = deps;
    if (context.eventName === 'pull_request_target') {
      deps.log.warning(PULL_REQUEST_TARGET_WARNING);
      return;
    }
    if (context.eventName === 'pull_request') {
      await runPullRequest(deps);
      return;
    }
    if (context.eventName === 'push') {
      await runPush(deps);
      return;
    }
    deps.log.info(`Archtide: nothing to do for event "${context.eventName}".`);
  } catch (error) {
    deps.log.setFailed(errorMessage(error));
  }
}

async function loadConfig(deps: RunDeps): Promise<ArchtideConfig> {
  const yamlText = await deps.fs.readFile(join(deps.workspace, deps.inputs.configPath));
  return deps.engine.loadConfig(yamlText);
}

/**
 * The base to diff against. On `refs/pull/N/merge` the checkout is GitHub's merge commit of the
 * PR into the *current* base tip, so its first parent is the exact base (`pr.base.sha` can be
 * older when the base branch moved since the last PR sync). Otherwise `pr.base.sha`.
 */
export function pickBaseSha(
  ref: string,
  head: { sha: string; parents: string[] },
  pr: PullRequestPayload,
): string {
  const firstParent = head.parents[0];
  if (MERGE_REF.test(ref) && head.parents.length >= 2 && head.sha !== pr.head.sha && firstParent) {
    return firstParent;
  }
  return pr.base.sha;
}

/** Returns `config` with `modules.root: auto` replaced by the root resolved from `files`. */
export function withResolvedRoot(config: ArchtideConfig, files: FilePath[]): ArchtideConfig {
  const root = resolveRoot(config.modules.root, files);
  if (root === config.modules.root) return config;
  return { ...config, modules: { ...config.modules, root } };
}

/**
 * Base file graph adjusted to head's module mode. In workspace mode base gets the union of head
 * and base packages (head first), so a package added by the PR is a new module and a removed one
 * keeps its id; otherwise base's packages are dropped. Returns `base` itself when unchanged.
 */
export function alignWorkspaces(
  base: FileGraph,
  head: FileGraph,
  workspaceMode: boolean,
): FileGraph {
  if (!workspaceMode) {
    if (base.workspacePackages === undefined) return base;
    const { workspacePackages: _dropped, ...rest } = base;
    return rest;
  }
  const byDir = new Map<string, { name: string; dir: string }>();
  for (const p of [...(head.workspacePackages ?? []), ...(base.workspacePackages ?? [])]) {
    if (!byDir.has(p.dir)) byDir.set(p.dir, p);
  }
  return { ...base, workspacePackages: [...byDir.values()] };
}

const edgeKey = (e: Pick<ModuleEdge, 'from' | 'to'>): string => `${e.from}\u0000${e.to}`;

/** Splits violations into the ones the PR adds (blocking) and the ones already in base. */
export function splitViolations(
  violations: Violation[],
  addedEdges: ModuleEdge[],
): { blocking: Violation[]; existing: Violation[] } {
  const added = new Set(addedEdges.map(edgeKey));
  return {
    blocking: violations.filter((v) => added.has(edgeKey(v.edge))),
    existing: violations.filter((v) => !added.has(edgeKey(v.edge))),
  };
}

async function runPullRequest(deps: RunDeps): Promise<void> {
  const { engine, context, inputs, log, git, workspace } = deps;
  const pr = context.payload.pull_request;
  if (!pr) throw new Error('pull_request event without a pull_request payload.');

  const config = await loadConfig(deps);

  const head = await git.getCommit(workspace, 'HEAD');
  const baseSha = pickBaseSha(context.ref, head, pr);
  if (baseSha !== pr.base.sha) {
    log.info(`Archtide: HEAD is a merge commit; diffing against its first parent ${baseSha}.`);
  }
  if (!(await git.hasCommit(workspace, baseSha))) {
    throw new Error(`Base commit ${baseSha} is not in the local clone. ${FETCH_DEPTH_HINT}`);
  }

  // Both sides are analyzed from clean worktrees, so untracked or ignored files in the
  // workspace (build outputs, generated code) never show up as spurious changes.
  const headFiles = await inWorktree(deps, 'archtide-head-', head.sha, (dir) =>
    engine.parseProject(dir, config),
  );
  // The module layout is decided once, from the head tree, so base and head use the same one:
  // one module per workspace package (monorepo default), else `modules.root: auto` resolved.
  const workspaceMode = usesWorkspaceModules(config, headFiles);
  const resolved = workspaceMode ? config : withResolvedRoot(config, headFiles.files);
  const headGraph = engine.buildModuleGraph(headFiles, resolved);
  const baseFiles = await inWorktree(deps, 'archtide-base-', baseSha, (dir) =>
    engine.parseProject(dir, resolved),
  );
  const baseGraph = engine.buildModuleGraph(
    alignWorkspaces(baseFiles, headFiles, workspaceMode),
    resolved,
  );

  const diff = engine.diffGraphs(baseGraph, headGraph);
  const enforced = config.rules.slice(0, 1); // free plan: first rule only
  const { blocking, existing } = splitViolations(
    engine.evaluateRules(headGraph, headFiles, enforced),
    diff.addedEdges,
  );
  const mermaid = engine.renderMermaid(headGraph, { highlight: diff });

  const note = extraRulesNote(config);
  const rendered = engine.renderPrComment(diff, blocking, mermaid, {
    existingViolations: existing,
    notes: note ? [note] : [],
  });
  const body = buildCommentBody(rendered, config);
  // The job summary is written first so the report survives a failing comment API call.
  await log.summary(body).catch((error: unknown) => {
    log.warning(`Archtide could not write the job summary: ${errorMessage(error)}`);
  });
  await upsertComment(deps, pr.number, body);

  if (existing.length > 0) {
    log.info(
      `Archtide: ${existing.length} existing violation(s) not added by this PR ` +
        `(not blocking): ${existing.map((v) => `${v.edge.from} -> ${v.edge.to}`).join(', ')}.`,
    );
  }
  if (blocking.length > 0) {
    const message = `Archtide: ${blocking.length} forbidden dependency(ies) found (${blocking
      .map((v) => `${v.edge.from} -> ${v.edge.to}`)
      .join(', ')}).`;
    if (inputs.failOnViolation) log.setFailed(message);
    else log.warning(message);
  }
}

/** Checks `sha` out into a temporary worktree, runs `fn` on it and always cleans up. */
async function inWorktree<T>(
  deps: RunDeps,
  prefix: string,
  sha: string,
  fn: (dir: string) => Promise<T>,
): Promise<T> {
  const { git, fs, workspace } = deps;
  const dir = await fs.makeTempDir(prefix);
  let added = false;
  try {
    await git.addWorktree(workspace, dir, sha);
    added = true;
    return await fn(dir);
  } finally {
    if (added) {
      await git.removeWorktree(workspace, dir).catch((error: unknown) => {
        deps.log.warning(`Could not remove worktree ${dir}: ${errorMessage(error)}`);
      });
    }
    await fs.removeDir(dir).catch(() => undefined);
  }
}

function extraRulesNote(config: ArchtideConfig): string | undefined {
  const extra = config.rules.length - 1;
  return extra > 0 ? EXTRA_RULES_WARNING.replace('{count}', String(extra)) : undefined;
}

/** Cuts `text` to at most `max` UTF-16 units without splitting a surrogate pair. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const unit = text.charCodeAt(max - 1);
  return text.slice(0, unit >= 0xd800 && unit <= 0xdbff ? max - 1 : max);
}

/**
 * Final comment body: guarantees the marker and the extra-rules note are present and that the
 * result never exceeds GitHub's comment limit.
 */
export function buildCommentBody(rendered: string, config: ArchtideConfig): string {
  let body = rendered.includes(COMMENT_MARKER) ? rendered : `${COMMENT_MARKER}\n${rendered}`;
  const note = extraRulesNote(config);
  if (note && !body.includes(note)) {
    const suffix = `\n\n${note}\n`;
    let main = body.trimEnd();
    if (main.length + suffix.length > GITHUB_COMMENT_LIMIT) {
      main = truncate(main, GITHUB_COMMENT_LIMIT - suffix.length - TRUNCATED_NOTE.length);
      main += TRUNCATED_NOTE;
    }
    body = `${main}${suffix}`;
  }
  return truncate(body, GITHUB_COMMENT_LIMIT);
}

async function upsertComment(deps: RunDeps, issueNumber: number, body: string): Promise<void> {
  const { octokit, context, log } = deps;
  const { owner, repo } = context.repo;
  try {
    const existing = await findMarkedComment(deps, issueNumber);
    if (existing) {
      await octokit.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
      log.info(`Updated architecture comment ${existing.id}.`);
    } else {
      await octokit.rest.issues.createComment({ owner, repo, issue_number: issueNumber, body });
      log.info('Created architecture comment.');
    }
  } catch (error) {
    if (!isPermissionError(error)) throw error;
    log.warning(
      `Archtide could not comment on PR #${issueNumber} (insufficient permissions, ` +
        'common for PRs from forks). The report is in the job summary instead.',
    );
  }
}

/** The Action's previous comment: carries the marker AND was written by a bot account. */
async function findMarkedComment(
  deps: RunDeps,
  issueNumber: number,
): Promise<IssueComment | undefined> {
  const { owner, repo } = deps.context.repo;
  for (let page = 1; ; page++) {
    const { data } = await deps.octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: issueNumber,
      per_page: PAGE_SIZE,
      page,
    });
    const found = data.find((c) => c.user?.type === 'Bot' && c.body?.includes(COMMENT_MARKER));
    if (found) return found;
    if (data.length < PAGE_SIZE) return undefined;
  }
}

/** True when `path` (relative to `workspace`) resolves inside the workspace. */
export function isInsideWorkspace(workspace: string, path: string): boolean {
  const rel = relative(resolve(workspace), resolve(workspace, path));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

async function runPush(deps: RunDeps): Promise<void> {
  const { engine, context, inputs, log, fs, git, workspace } = deps;
  const defaultBranch = context.payload.repository?.default_branch;
  if (!defaultBranch || context.ref !== `refs/heads/${defaultBranch}`) {
    log.info(`Archtide: push to ${context.ref} is not the default branch; skipping.`);
    return;
  }
  if (!inputs.updateReadme && !inputs.badge) {
    log.info('Archtide: update-readme and badge are false; skipping the push flow.');
    return;
  }

  const config = await loadConfig(deps);
  const readmeTarget = inputs.updateReadme ? await checkReadme(deps, config) : undefined;
  const badgeTarget = inputs.badge ? checkBadgePath(deps) : undefined;
  if (!readmeTarget && !badgeTarget) return;

  const files = await engine.parseProject(workspace, config);
  const graph = engine.buildModuleGraph(files, config);

  const changed: string[] = [];
  if (readmeTarget) {
    // injectIntoReadme adds the ```mermaid fence itself: pass the raw Mermaid source.
    const updated = engine.injectIntoReadme(readmeTarget.content, engine.renderMermaid(graph));
    if (updated === readmeTarget.content) {
      log.info('Archtide: architecture diagram is up to date.');
    } else {
      await fs.writeFile(readmeTarget.absPath, updated);
      changed.push(readmeTarget.relPath);
    }
  }
  if (badgeTarget) {
    // Same first-rule-only semantics as the PR flow (free plan), over ALL head violations.
    const violations = engine.evaluateRules(graph, files, config.rules.slice(0, 1));
    const next = `${JSON.stringify(engine.renderBadge(graph, violations), null, 2)}\n`;
    if ((await fs.readFile(badgeTarget.absPath)) === next) {
      log.info('Archtide: badge is up to date.');
    } else {
      await fs.writeFile(badgeTarget.absPath, next);
      changed.push(badgeTarget.relPath);
    }
  }
  if (changed.length === 0) return;

  const what = changed.join(', ');
  try {
    await git.commitAndPush(
      workspace,
      changed.length === 1 ? (changed[0] as string) : changed,
      README_COMMIT_MESSAGE,
      defaultBranch,
    );
    log.info(`Archtide: updated ${what}.`);
  } catch (error) {
    if (isPermissionError(error)) {
      log.warning(
        `Archtide could not push the update to ${what} (insufficient permissions). ` +
          'Grant `contents: write` to the workflow.',
      );
    } else {
      log.warning(
        `Archtide could not push the update to ${what} to ${defaultBranch} ` +
          '(the branch may be protected, or another commit landed during the run). ' +
          `It will be refreshed on the next push. Details: ${errorMessage(error)}`,
      );
    }
  }
}

interface PushTarget {
  relPath: string;
  absPath: string;
}

/** Validates the README for the push flow; undefined (after logging) when it must not be touched. */
async function checkReadme(
  deps: RunDeps,
  config: ArchtideConfig,
): Promise<(PushTarget & { content: string }) | undefined> {
  const { log, fs, workspace } = deps;
  if (!config.readme.enabled) {
    log.info('Archtide: readme.enabled is false in the config; skipping.');
    return undefined;
  }
  if (!isInsideWorkspace(workspace, config.readme.path)) {
    log.warning(
      `Archtide: readme.path "${config.readme.path}" resolves outside the repository; ` +
        'README not updated.',
    );
    return undefined;
  }
  const absPath = join(workspace, config.readme.path);
  const content = await fs.readFile(absPath);
  if (content === undefined) {
    log.warning(`Archtide: ${config.readme.path} not found; README not updated.`);
    return undefined;
  }
  if (!content.includes(README_START) || !content.includes(README_END)) {
    log.warning(
      `Archtide: ${config.readme.path} has no ${README_START} … ${README_END} markers; ` +
        'README not updated.',
    );
    return undefined;
  }
  return { relPath: config.readme.path, absPath, content };
}

/** Same policy as `readme.path`: a badge path outside the workspace is rejected with a warning. */
function checkBadgePath(deps: RunDeps): PushTarget | undefined {
  const { log, workspace, inputs } = deps;
  const badgePath = inputs.badgePath || DEFAULT_BADGE_PATH;
  if (!isInsideWorkspace(workspace, badgePath)) {
    log.warning(
      `Archtide: badge-path "${badgePath}" resolves outside the repository; badge not written.`,
    );
    return undefined;
  }
  return { relPath: badgePath, absPath: join(workspace, badgePath) };
}

export function isPermissionError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status: unknown }).status;
    if (status === 403) return true;
  }
  return /\b403\b|Resource not accessible by integration|permission denied/i.test(
    errorMessage(error),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
