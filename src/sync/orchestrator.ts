import type { Config } from '../config/schema.js';
import type { CredentialStore } from '../credentials/keyring.js';
import type { Db } from '../db/client.js';
import {
  createClient as createGithubClient,
  GitHubAuthError,
  type GitHubOctokit,
} from '../github/client.js';
import { type SyncSummary as GhSyncSummary, syncGitHub } from '../github/sync.js';
import { createJiraClient, JiraAuthError, type JiraClient } from '../jira/client.js';
import { type JiraSyncSummary, syncJira } from '../jira/sync.js';
import { allowlistFromProjects } from '../stitching/allowlist-loader.js';
import { runAutoMatch } from '../user-mapping/auto-match.js';
import { createChildLogger } from '../util/logger.js';
import type { ProgressSink } from '../util/progress.js';
import type { TimeWindow } from '../util/window.js';

const log = createChildLogger({ component: 'orchestrator' });

export interface OrchestratorScope {
  repos: string[];
  jiraProjects: string[];
  window: TimeWindow;
}

export interface OrchestratorResult {
  github?: GhSyncSummary[];
  jira?: JiraSyncSummary[];
  userMapping?: { matched: number; skipped: number };
  errors: string[];
}

export async function syncAll(
  db: Db,
  credentialStore: CredentialStore,
  scope: OrchestratorScope,
  opts: { source: 'all' | 'github' | 'jira'; cfg: Config; progress?: ProgressSink },
): Promise<OrchestratorResult> {
  const result: OrchestratorResult = { errors: [] };

  let ghClient: GitHubOctokit | null = null;
  let jiraClient: JiraClient | null = null;

  if (opts.source === 'all' || opts.source === 'github') {
    const token = await credentialStore.retrieve('github', 'token');
    if (!token) {
      result.errors.push('github: no token — run `dev-metrics init`');
    } else {
      try {
        ghClient = createGithubClient({ token });
      } catch (e) {
        result.errors.push(`github: ${(e as Error).message}`);
      }
    }
  }

  if (opts.source === 'all' || opts.source === 'jira') {
    const base = await credentialStore.retrieve('jira', 'baseUrl');
    const email = await credentialStore.retrieve('jira', 'email');
    const token = await credentialStore.retrieve('jira', 'token');
    if (!base || !email || !token) {
      result.errors.push('jira: missing credentials — run `dev-metrics init`');
    } else {
      try {
        jiraClient = createJiraClient({ baseUrl: base, email, token });
      } catch (e) {
        result.errors.push(`jira: ${(e as Error).message}`);
      }
    }
  }

  // Run sources concurrently
  const tasks: Array<Promise<void>> = [];
  if (ghClient && scope.repos.length > 0) {
    const client = ghClient;
    // Build the link-extraction allowlist from config, not from the DB:
    // `syncGitHub` runs concurrently with `syncJira`, so a DB read would
    // race the Jira project insert on a fresh DB.
    const allowlist = allowlistFromProjects(scope.jiraProjects);
    tasks.push(
      (async () => {
        try {
          result.github = await syncGitHub(client, db, {
            repos: scope.repos,
            window: scope.window,
            progress: opts.progress,
            allowlist,
          });
          for (const s of result.github) {
            for (const e of s.errors) result.errors.push(`github/${s.repo}: ${e}`);
          }
        } catch (e) {
          if (e instanceof GitHubAuthError) result.errors.push(`github: ${e.message}`);
          else result.errors.push(`github: ${(e as Error).message}`);
        }
      })(),
    );
  } else if (ghClient && scope.repos.length === 0) {
    result.errors.push('github: no repos configured');
  }

  if (jiraClient && scope.jiraProjects.length > 0) {
    const client = jiraClient;
    tasks.push(
      (async () => {
        try {
          result.jira = await syncJira(client, db, {
            projects: scope.jiraProjects,
            window: scope.window,
            progress: opts.progress,
            devStatusLinking: opts.cfg.jira?.devStatusLinking ?? false,
          });
          for (const s of result.jira) {
            for (const e of s.errors) result.errors.push(`jira/${s.project}: ${e}`);
          }
        } catch (e) {
          if (e instanceof JiraAuthError) result.errors.push(`jira: ${e.message}`);
          else result.errors.push(`jira: ${(e as Error).message}`);
        }
      })(),
    );
  } else if (jiraClient && scope.jiraProjects.length === 0) {
    result.errors.push('jira: no projects configured');
  }

  await Promise.all(tasks);

  // User-mapping auto-match runs after both sources (best-effort).
  try {
    result.userMapping = await runAutoMatch(db);
  } catch (e) {
    log.warn({ err: e }, 'user mapping auto-match failed');
  }

  return result;
}
