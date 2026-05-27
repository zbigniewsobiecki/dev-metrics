import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import {
  ghPrAssignees,
  ghPrLabels,
  ghPrRequestedReviewers,
  ghPullRequests,
} from '../../db/schema.js';
import { extract } from '../../stitching/extract.js';
import { writeLinksForPr } from '../../stitching/store.js';
import type { ExtractorResult } from '../../stitching/types.js';
import { createChildLogger } from '../../util/logger.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import { effectiveFrom, type TimeWindow, withinWindow } from '../../util/window.js';
import type { GitHubOctokit } from '../client.js';
import { bumpWatermark, readWatermark } from '../watermark.js';
import { upsertUser } from './users.js';

const log = createChildLogger({ component: 'gh-ingest-prs' });

export interface IngestPullRequestsOptions {
  owner: string;
  repo: string;
  repoId: number;
  window: TimeWindow;
  progress?: ProgressSink;
  /**
   * Jira-project allowlist for link extraction. Pass an empty set to
   * disable link persistence (the extractor still runs but produces
   * zero links, so the junction tables stay untouched).
   */
  allowlist?: ReadonlySet<string>;
}

export async function ingestPullRequests(
  client: GitHubOctokit,
  db: Db,
  opts: IngestPullRequestsOptions,
): Promise<{ count: number; latestUpdatedAt: string | null }> {
  const scope = `${opts.owner}/${opts.repo}`;
  const wmark = await readWatermark(db, 'gh_prs', scope);
  const lowerBound = effectiveFrom(opts.window, wmark);
  let count = 0;
  let latestUpdatedAt: string | null = null;

  await withProgress(opts.progress, 'gh-prs', 0, `GitHub PRs ${scope}`, async (tick) => {
    const iterator = client.paginate.iterator(client.rest.pulls.list, {
      owner: opts.owner,
      repo: opts.repo,
      state: 'all',
      sort: 'updated',
      direction: 'desc',
      per_page: 100,
    });

    outer: for await (const page of iterator) {
      for (const pr of page.data) {
        if (lowerBound && pr.updated_at <= lowerBound) {
          // Sorted desc — once we cross the lower bound, we're done.
          break outer;
        }
        // Upper bound: skip PRs updated after window.to (don't break — older PRs may follow).
        if (!withinWindow(pr.updated_at, opts.window)) continue;
        if (!latestUpdatedAt) latestUpdatedAt = pr.updated_at;

        const userId = await upsertUser(db, pr.user ?? null);
        const body = pr.body ?? null;

        await db
          .insert(ghPullRequests)
          .values({
            id: pr.id,
            repoId: opts.repoId,
            number: pr.number,
            state: pr.state,
            draft: pr.draft ?? false,
            merged: Boolean(pr.merged_at),
            mergedAt: pr.merged_at ?? null,
            closedAt: pr.closed_at ?? null,
            createdAt: pr.created_at,
            updatedAt: pr.updated_at,
            userId,
            title: pr.title,
            body,
            baseRef: pr.base.ref,
            headRef: pr.head.ref,
            baseSha: pr.base.sha,
            headSha: pr.head.sha,
            mergeCommitSha: pr.merge_commit_sha ?? null,
            additions: null, // only populated on single-PR GET — fetched lazily below
            deletions: null,
            changedFiles: null,
            commitsCount: null,
            authorAssociation: pr.author_association ?? null,
            mergeableState: null,
            reviewDecision: null,
            autoMergeEnabled: Boolean(pr.auto_merge),
            rawJson: JSON.stringify(pr),
          })
          .onConflictDoUpdate({
            target: ghPullRequests.id,
            set: {
              repoId: opts.repoId,
              number: pr.number,
              state: pr.state,
              draft: pr.draft ?? false,
              merged: Boolean(pr.merged_at),
              mergedAt: pr.merged_at ?? null,
              closedAt: pr.closed_at ?? null,
              updatedAt: pr.updated_at,
              title: pr.title,
              body,
              authorAssociation: pr.author_association ?? null,
              mergeCommitSha: pr.merge_commit_sha ?? null,
              autoMergeEnabled: Boolean(pr.auto_merge),
              rawJson: JSON.stringify(pr),
            },
          });

        // Labels
        await db.delete(ghPrLabels).where(eq(ghPrLabels.prId, pr.id));
        if (Array.isArray(pr.labels)) {
          for (const label of pr.labels) {
            if (label && typeof label === 'object' && typeof label.name === 'string') {
              await db.insert(ghPrLabels).values({ prId: pr.id, labelName: label.name });
            }
          }
        }

        // Assignees
        await db.delete(ghPrAssignees).where(eq(ghPrAssignees.prId, pr.id));
        for (const a of pr.assignees ?? []) {
          const aid = await upsertUser(db, a);
          if (aid) {
            await db.insert(ghPrAssignees).values({ prId: pr.id, userId: aid });
          }
        }

        // Requested reviewers
        await db.delete(ghPrRequestedReviewers).where(eq(ghPrRequestedReviewers.prId, pr.id));
        for (const r of pr.requested_reviewers ?? []) {
          const uid = await upsertUser(db, r);
          if (uid) {
            await db
              .insert(ghPrRequestedReviewers)
              .values({ prId: pr.id, userId: uid, kind: 'user' });
          }
        }
        for (const t of pr.requested_teams ?? []) {
          if (typeof t.id === 'number') {
            await db
              .insert(ghPrRequestedReviewers)
              .values({ prId: pr.id, teamId: t.id, kind: 'team' });
          }
        }

        // Fetch PR detail for additions/deletions/changedFiles
        try {
          const detail = await client.rest.pulls.get({
            owner: opts.owner,
            repo: opts.repo,
            pull_number: pr.number,
          });
          await db
            .update(ghPullRequests)
            .set({
              additions: detail.data.additions,
              deletions: detail.data.deletions,
              changedFiles: detail.data.changed_files,
              commitsCount: detail.data.commits,
              mergeableState: detail.data.mergeable_state ?? null,
            })
            .where(eq(ghPullRequests.id, pr.id));
        } catch (e) {
          log.warn({ pr: pr.number, err: e }, 'failed to fetch PR detail');
        }

        // Extract Jira links from head-ref, title, and body.
        if (opts.allowlist && opts.allowlist.size > 0) {
          const aggregated: ExtractorResult = { links: [], rejected: [] };
          const collect = (text: string | null, source: 'branch' | 'title' | 'body'): void => {
            if (!text) return;
            const r = extract({ source, text, allowlist: opts.allowlist ?? new Set<string>() });
            aggregated.links.push(...r.links);
            aggregated.rejected.push(...r.rejected);
          };
          collect(pr.head.ref, 'branch');
          collect(pr.title, 'title');
          collect(body, 'body');
          await writeLinksForPr(db, pr.id, aggregated, { now: new Date().toISOString() });
        }

        count += 1;
        tick();
      }
    }
  });

  if (latestUpdatedAt) {
    await bumpWatermark(db, 'gh_prs', scope, latestUpdatedAt);
  }
  return { count, latestUpdatedAt };
}
