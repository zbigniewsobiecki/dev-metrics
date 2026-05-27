import { gte, inArray, lte } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { ghCommits, ghPullRequests, ghRepositories, jiraIssues } from '../../db/schema.js';
import { writeLinksForCommit, writeLinksForPr } from '../../stitching/store.js';
import { createChildLogger } from '../../util/logger.js';
import type { TimeWindow } from '../../util/window.js';
import type { JiraClient } from '../client.js';

const log = createChildLogger({ component: 'jira-dev-status' });

interface DevStatusBranch {
  name?: string;
  lastCommit?: { id?: string };
}

interface DevStatusPullRequest {
  id?: string;
  url?: string;
}

interface DevStatusDetail {
  branches?: DevStatusBranch[];
  pullRequests?: DevStatusPullRequest[];
}

interface DevStatusResponse {
  detail?: DevStatusDetail[];
}

export interface IngestDevStatusOpts {
  window: TimeWindow;
}

export interface IngestDevStatusResult {
  corroboratedCommits: number;
  corroboratedPrs: number;
  skippedNoLocalTarget: number;
  skipped404: number;
}

const NOW = (): string => new Date().toISOString();

/**
 * Parse a GitHub PR URL like `https://github.com/owner/repo/pull/7` into
 * `{ ownerRepo, number }`. Returns null on malformed URLs.
 */
function parsePrUrl(url: string | undefined): { ownerRepo: string; number: number } | null {
  if (!url) return null;
  const m = url.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/);
  if (!m?.[1] || !m[2]) return null;
  return { ownerRepo: m[1], number: Number(m[2]) };
}

/**
 * Iterate synced Jira issues in the window, call the dev-status API per
 * (issue, dataType), and persist corroborating links via the existing
 * store helpers. Never overwrites rows from other sources (the store PK
 * includes `source`, so dev_status_api rows coexist with branch/title/etc.).
 */
export async function ingestDevStatusLinks(
  client: JiraClient,
  db: Db,
  opts: IngestDevStatusOpts,
): Promise<IngestDevStatusResult> {
  const result: IngestDevStatusResult = {
    corroboratedCommits: 0,
    corroboratedPrs: 0,
    skippedNoLocalTarget: 0,
    skipped404: 0,
  };

  // Issues updated within the window.
  const issues = await db
    .select({ id: jiraIssues.id, key: jiraIssues.key })
    .from(jiraIssues)
    .where(
      opts.window.from && opts.window.to
        ? gte(jiraIssues.updated, opts.window.from)
        : gte(jiraIssues.updated, '1970-01-01T00:00:00Z'),
    );
  const filtered = opts.window.to
    ? issues.filter((i) => i.key) // placeholder to keep type narrow
    : issues;
  // Apply upper bound if given.
  const inWindow = opts.window.to
    ? (
        await db
          .select({ id: jiraIssues.id, key: jiraIssues.key })
          .from(jiraIssues)
          .where(lte(jiraIssues.updated, opts.window.to))
      ).filter((i) => filtered.some((f) => f.id === i.id))
    : filtered;

  // Pre-load local-PR URL→id map for this run.
  const repos = await db
    .select({ id: ghRepositories.id, fullName: ghRepositories.fullName })
    .from(ghRepositories);
  const repoIds = repos.map((r) => r.id);
  const prs =
    repoIds.length === 0
      ? []
      : await db
          .select({
            id: ghPullRequests.id,
            number: ghPullRequests.number,
            repoId: ghPullRequests.repoId,
          })
          .from(ghPullRequests)
          .where(inArray(ghPullRequests.repoId, repoIds));
  const prByOwnerRepoNumber = new Map<string, number>();
  for (const pr of prs) {
    const repo = repos.find((r) => r.id === pr.repoId);
    if (!repo) continue;
    prByOwnerRepoNumber.set(`${repo.fullName}#${pr.number}`, pr.id);
  }

  // Pre-load commit SHAs present locally.
  const commits = await db.select({ sha: ghCommits.sha }).from(ghCommits);
  const commitShas = new Set(commits.map((c) => c.sha));

  const applicationType = 'GitHub';

  for (const issue of inWindow) {
    for (const dataType of ['branch', 'pullrequest'] as const) {
      const resp = await client.requestDevStatus<DevStatusResponse>('/issue/detail', {
        query: { issueId: issue.id, applicationType, dataType },
      });
      if (resp === null) {
        result.skipped404 += 1;
        continue;
      }
      for (const detail of resp.detail ?? []) {
        if (dataType === 'branch') {
          for (const branch of detail.branches ?? []) {
            const sha = branch.lastCommit?.id;
            if (!sha || !commitShas.has(sha)) {
              if (sha) result.skippedNoLocalTarget += 1;
              continue;
            }
            await writeLinksForCommit(
              db,
              sha,
              {
                links: [
                  {
                    issueKey: issue.key,
                    source: 'dev_status_api',
                    confidence: 'strong',
                    contextSnippet: `dev-status branch: ${branch.name ?? sha}`,
                  },
                ],
                rejected: [],
              },
              { now: NOW() },
            );
            result.corroboratedCommits += 1;
          }
        }
        if (dataType === 'pullrequest') {
          for (const pr of detail.pullRequests ?? []) {
            const parsed = parsePrUrl(pr.url);
            if (!parsed) {
              result.skippedNoLocalTarget += 1;
              continue;
            }
            const prId = prByOwnerRepoNumber.get(`${parsed.ownerRepo}#${parsed.number}`);
            if (prId === undefined) {
              result.skippedNoLocalTarget += 1;
              continue;
            }
            await writeLinksForPr(
              db,
              prId,
              {
                links: [
                  {
                    issueKey: issue.key,
                    source: 'dev_status_api',
                    confidence: 'strong',
                    contextSnippet: `dev-status PR: ${pr.url ?? ''}`,
                  },
                ],
                rejected: [],
              },
              { now: NOW() },
            );
            result.corroboratedPrs += 1;
          }
        }
      }
    }
  }

  log.info(result, 'dev-status ingest complete');
  return result;
}
