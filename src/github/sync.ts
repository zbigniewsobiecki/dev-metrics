import { and, eq, gte, inArray } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { ghPullRequests } from '../db/schema.js';
import { createChildLogger } from '../util/logger.js';
import { phase } from '../util/phase.js';
import { type ProgressSink, withProgress } from '../util/progress.js';
import { effectiveFrom, type TimeWindow } from '../util/window.js';
import type { GitHubOctokit } from './client.js';
import {
  ingestCheckRunsForSha,
  ingestDeployments,
  ingestStatusesForSha,
  ingestWorkflowRuns,
} from './ingest/ci.js';
import { ingestDefaultBranchCommits } from './ingest/commits.js';
import { ingestPrCommits } from './ingest/pr-commits.js';
import { ingestPullRequests } from './ingest/pull-requests.js';
import { ingestRepository } from './ingest/repositories.js';
import { ingestIssueComments, ingestReviewComments, ingestReviewsForPr } from './ingest/reviews.js';
import { ingestTimeline } from './ingest/timeline.js';
import { backfillUserEmails } from './ingest/users.js';
import { readWatermark } from './watermark.js';

const log = createChildLogger({ component: 'gh-sync' });

export interface SyncSummary {
  repo: string;
  prs: number;
  reviews: number;
  reviewComments: number;
  issueComments: number;
  timelineEvents: number;
  commits: number;
  prCommits: number;
  workflowRuns: number;
  deployments: number;
  checkRuns: number;
  statuses: number;
  errors: string[];
}

export interface SyncGitHubOptions {
  repos: string[]; // owner/repo
  window: TimeWindow;
  progress?: ProgressSink;
  /**
   * Jira-project allowlist for link extraction. Must be built from config
   * (via `allowlistFromProjects`) not from the DB — `syncGitHub` runs
   * concurrently with `syncJira`, so on a fresh DB the projects table may
   * not yet be populated.
   */
  allowlist: ReadonlySet<string>;
}

export async function syncGitHub(
  client: GitHubOctokit,
  db: Db,
  opts: SyncGitHubOptions,
): Promise<SyncSummary[]> {
  const { allowlist } = opts;
  const summaries: SyncSummary[] = [];
  for (const full of opts.repos) {
    const [owner, repo] = full.split('/');
    if (!owner || !repo) throw new Error(`invalid repo: ${full}`);
    const summary: SyncSummary = {
      repo: full,
      prs: 0,
      reviews: 0,
      reviewComments: 0,
      issueComments: 0,
      timelineEvents: 0,
      commits: 0,
      prCommits: 0,
      workflowRuns: 0,
      deployments: 0,
      checkRuns: 0,
      statuses: 0,
      errors: [],
    };
    try {
      const { repoId, defaultBranch } = await ingestRepository(client, db, { owner, repo });
      log.info({ repo: full, repoId, defaultBranch }, 'ingested repository metadata');

      // Capture the watermark BEFORE ingestPullRequests bumps it; otherwise the
      // post-bump value equals the latest PR's updated_at and `recentPrs` below
      // matches only that single PR. (Regression discovered via DB audit: only
      // 2 of 35 PRs got their reviews/timeline fetched — see plan doc.)
      const prWatermarkBefore = await readWatermark(db, 'gh_prs', `${owner}/${repo}`);

      const prRes = await ingestPullRequests(client, db, {
        owner,
        repo,
        repoId,
        window: opts.window,
        progress: opts.progress,
        allowlist,
      });
      summary.prs = prRes.count;

      // For each PR touched in this window (or newer than the prior watermark),
      // fetch its reviews + timeline. Using the PRE-bump watermark means we cover
      // every PR the ingestor just inserted/updated, while still skipping
      // already-stable older PRs on incremental runs.
      const recentCutoff =
        effectiveFrom(opts.window, prWatermarkBefore) ??
        prRes.latestUpdatedAt ??
        '1970-01-01T00:00:00Z';
      const recentPrs = await db
        .select({ id: ghPullRequests.id, number: ghPullRequests.number })
        .from(ghPullRequests)
        .where(and(eq(ghPullRequests.repoId, repoId), gte(ghPullRequests.updatedAt, recentCutoff)));
      await withProgress(
        opts.progress,
        'gh-pr-details',
        recentPrs.length,
        `Reviews + timeline ${full}`,
        async (tick, note) => {
          let idx = 0;
          for (const p of recentPrs) {
            idx += 1;
            try {
              summary.reviews += await ingestReviewsForPr(client, db, {
                owner,
                repo,
                repoId,
                prId: p.id,
                prNumber: p.number,
              });
              summary.timelineEvents += await ingestTimeline(client, db, {
                owner,
                repo,
                repoId,
                issueOrPrId: p.id,
                number: p.number,
              });
              summary.prCommits += await ingestPrCommits(client, db, {
                owner,
                repo,
                repoId,
                prId: p.id,
                prNumber: p.number,
                allowlist,
              });
            } catch (e) {
              summary.errors.push(`pr-detail(${p.number}): ${(e as Error).message}`);
            }
            tick();
            if (idx % 25 === 0) {
              note(
                `${idx}/${recentPrs.length} PRs processed (reviews=${summary.reviews}, timeline=${summary.timelineEvents}, pr-commits=${summary.prCommits})`,
              );
            }
          }
        },
      );

      const rc = await phase(
        log,
        { repo: full },
        'review-comments',
        () =>
          ingestReviewComments(client, db, {
            owner,
            repo,
            repoId,
            window: opts.window,
            progress: opts.progress,
          }),
        (r) => ({ count: r.count }),
      );
      summary.reviewComments = rc.count;

      const ic = await phase(
        log,
        { repo: full },
        'issue-comments',
        () =>
          ingestIssueComments(client, db, {
            owner,
            repo,
            repoId,
            window: opts.window,
            progress: opts.progress,
          }),
        (r) => ({ count: r.count }),
      );
      summary.issueComments = ic.count;

      const cm = await phase(
        log,
        { repo: full },
        'commits',
        () =>
          ingestDefaultBranchCommits(client, db, {
            owner,
            repo,
            repoId,
            defaultBranch,
            window: opts.window,
            progress: opts.progress,
            allowlist,
          }),
        (r) => ({ count: r.count }),
      );
      summary.commits = cm.count;

      summary.workflowRuns = await phase(
        log,
        { repo: full },
        'workflow-runs',
        () =>
          ingestWorkflowRuns(client, db, {
            owner,
            repo,
            repoId,
            window: opts.window,
            progress: opts.progress,
          }),
        (count) => ({ count }),
      );

      summary.deployments = await phase(
        log,
        { repo: full },
        'deployments',
        () =>
          ingestDeployments(client, db, {
            owner,
            repo,
            repoId,
            window: opts.window,
            progress: opts.progress,
          }),
        (count) => ({ count }),
      );

      // check runs + statuses for each merged-PR head SHA we've synced (bounded).
      const shaRows = recentPrs.slice(0, 50);
      // Batch the per-PR sha lookup into a single IN-query (was N round-trips).
      const shaLookup = shaRows.length
        ? await db
            .select({ id: ghPullRequests.id, sha: ghPullRequests.headSha })
            .from(ghPullRequests)
            .where(
              inArray(
                ghPullRequests.id,
                shaRows.map((p) => p.id),
              ),
            )
        : [];
      const shaById = new Map(shaLookup.map((r) => [r.id, r.sha]));

      log.info(
        { repo: full, phase: 'check-runs+statuses', shas: shaRows.length },
        'starting phase',
      );
      await withProgress(
        opts.progress,
        `gh-check-runs:${full}`,
        shaRows.length,
        `Check-runs + statuses ${full}`,
        async (tick) => {
          for (const p of shaRows) {
            try {
              const sha = shaById.get(p.id);
              if (sha) {
                summary.checkRuns += await ingestCheckRunsForSha(client, db, {
                  owner,
                  repo,
                  repoId,
                  sha,
                });
                summary.statuses += await ingestStatusesForSha(client, db, {
                  owner,
                  repo,
                  repoId,
                  sha,
                });
              }
            } catch (err) {
              log.debug({ err, prId: p.id }, 'check-runs/statuses lookup failed for PR');
            }
            tick();
          }
        },
      );
      log.info(
        {
          repo: full,
          phase: 'check-runs+statuses',
          checkRuns: summary.checkRuns,
          statuses: summary.statuses,
        },
        'phase done',
      );

      log.info({ repo: full, summary }, 'github sync summary');
    } catch (e) {
      summary.errors.push(`repo(${full}): ${(e as Error).message}`);
      log.error({ repo: full, err: e }, 'github sync failed');
    }
    summaries.push(summary);
  }

  // Backfill user emails from `/users/{login}` for any non-bot user we don't
  // have an email for yet. The PR / commit endpoints don't include email; this
  // gives runAutoMatch (GitHub ↔ Jira) something to match on.
  try {
    await phase(
      log,
      {},
      'gh-user-emails',
      () => backfillUserEmails(client, db, opts.progress),
      (r) => ({ requested: r.requested, emailsFound: r.emailsFound }),
    );
  } catch (e) {
    log.warn({ err: e }, 'github user email backfill failed');
  }

  return summaries;
}
