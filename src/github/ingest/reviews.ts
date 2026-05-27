import { and, eq, gt, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { ghIssueComments, ghPullRequests, ghReviewComments, ghReviews } from '../../db/schema.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import { effectiveFrom, type TimeWindow, withinWindow } from '../../util/window.js';
import type { GitHubOctokit } from '../client.js';
import { bumpWatermark, readWatermark } from '../watermark.js';
import { upsertUser } from './users.js';

interface RepoOpts {
  owner: string;
  repo: string;
  repoId: number;
  window: TimeWindow;
  progress?: ProgressSink;
}

// ---- PR-scoped reviews ----------------------------------------------------
// Per-PR functions ignore `window`; reviews/timeline for a given PR are always fetched in full.

export async function ingestReviewsForPr(
  client: GitHubOctokit,
  db: Db,
  opts: Omit<RepoOpts, 'window'> & { prId: number; prNumber: number },
): Promise<number> {
  let count = 0;
  const it = client.paginate.iterator(client.rest.pulls.listReviews, {
    owner: opts.owner,
    repo: opts.repo,
    pull_number: opts.prNumber,
    per_page: 100,
  });
  for await (const page of it) {
    for (const review of page.data) {
      if (!review.id || !review.submitted_at) continue;
      const userId = await upsertUser(db, review.user);
      await db
        .insert(ghReviews)
        .values({
          id: review.id,
          prId: opts.prId,
          userId,
          state: review.state,
          submittedAt: review.submitted_at,
          commitId: review.commit_id ?? null,
          body: review.body ?? null,
          authorAssociation: review.author_association ?? null,
          rawJson: JSON.stringify(review),
        })
        .onConflictDoUpdate({
          target: ghReviews.id,
          set: {
            state: review.state,
            submittedAt: review.submitted_at,
            body: review.body ?? null,
            rawJson: JSON.stringify(review),
          },
        });
      count += 1;
    }
  }
  return count;
}

// ---- Repo-wide review comments (since-paginated) -------------------------

export async function ingestReviewComments(
  client: GitHubOctokit,
  db: Db,
  opts: RepoOpts,
): Promise<{ count: number; latestUpdatedAt: string | null }> {
  const scope = `${opts.owner}/${opts.repo}`;
  const wmark = await readWatermark(db, 'gh_review_comments', scope);
  const since = effectiveFrom(opts.window, wmark);
  let count = 0;
  let pageNum = 0;
  let latestUpdatedAt: string | null = null;
  const progressId = `gh-review-comments:${scope}`;

  await withProgress(
    opts.progress,
    progressId,
    0,
    `Review comments ${scope}`,
    async (tick, note) => {
      const it = client.paginate.iterator(client.rest.pulls.listReviewCommentsForRepo, {
        owner: opts.owner,
        repo: opts.repo,
        sort: 'updated',
        direction: 'asc',
        per_page: 100,
        ...(since ? { since } : {}),
      });

      outer: for await (const page of it) {
        pageNum += 1;
        note(`page ${pageNum} (${page.data.length} comments)`);

        // Pre-compute which review_ids on this page actually exist in our DB.
        // We may have ingested only the reviews of PRs touched in this run; comments
        // can reference reviews on PRs outside that set, or reviews of PRs that were
        // pruned. Linking to a non-existent review row would trip the FK; instead we
        // store the comment with reviewId=null so we don't lose the comment.
        const candidateReviewIds = Array.from(
          new Set(
            page.data
              .map((c) => c.pull_request_review_id)
              .filter((x): x is number => typeof x === 'number'),
          ),
        );
        const knownReviewIds = new Set<number>();
        if (candidateReviewIds.length > 0) {
          const found = await db
            .select({ id: ghReviews.id })
            .from(ghReviews)
            .where(inArray(ghReviews.id, candidateReviewIds));
          for (const r of found) knownReviewIds.add(r.id);
        }

        for (const c of page.data) {
          // Sorted asc by updated — stop iterating once we cross the upper bound.
          if (!withinWindow(c.updated_at, opts.window)) break outer;
          const userId = await upsertUser(db, c.user);
          // Resolve pr_id from pull_request_url suffix
          const prNumberMatch = c.pull_request_url.match(/\/pulls\/(\d+)$/);
          if (!prNumberMatch) continue;
          const prNumber = Number(prNumberMatch[1]);
          const pr = await db
            .select({ id: ghPullRequests.id })
            .from(ghPullRequests)
            .where(and(eq(ghPullRequests.repoId, opts.repoId), eq(ghPullRequests.number, prNumber)))
            .limit(1);
          const prId = pr[0]?.id;
          if (!prId) continue; // comment belongs to a PR we haven't synced yet

          const reviewIdLink =
            c.pull_request_review_id != null && knownReviewIds.has(c.pull_request_review_id)
              ? c.pull_request_review_id
              : null;

          await db
            .insert(ghReviewComments)
            .values({
              id: c.id,
              prId,
              reviewId: reviewIdLink,
              inReplyToId: c.in_reply_to_id ?? null,
              userId,
              path: c.path,
              position: c.position ?? null,
              originalPosition: c.original_position ?? null,
              line: c.line ?? null,
              originalLine: c.original_line ?? null,
              startLine: c.start_line ?? null,
              side: c.side ?? null,
              commitId: c.commit_id ?? null,
              originalCommitId: c.original_commit_id ?? null,
              body: c.body,
              createdAt: c.created_at,
              updatedAt: c.updated_at,
              rawJson: JSON.stringify(c),
            })
            .onConflictDoUpdate({
              target: ghReviewComments.id,
              set: {
                // Critical: include reviewId in the update so existing rows whose
                // parent review wasn't yet ingested at first-write get healed on
                // subsequent syncs once the review lands.
                reviewId: reviewIdLink,
                body: c.body,
                position: c.position ?? null,
                line: c.line ?? null,
                updatedAt: c.updated_at,
                rawJson: JSON.stringify(c),
              },
            });
          count += 1;
          tick();
          if (!latestUpdatedAt || c.updated_at > latestUpdatedAt) latestUpdatedAt = c.updated_at;
        }
      }
    },
  );

  if (latestUpdatedAt) await bumpWatermark(db, 'gh_review_comments', scope, latestUpdatedAt);
  return { count, latestUpdatedAt };
}

// ---- Repo-wide issue comments (since-paginated) --------------------------

export async function ingestIssueComments(
  client: GitHubOctokit,
  db: Db,
  opts: RepoOpts,
): Promise<{ count: number; latestUpdatedAt: string | null }> {
  const scope = `${opts.owner}/${opts.repo}`;
  const wmark = await readWatermark(db, 'gh_issue_comments', scope);
  const since = effectiveFrom(opts.window, wmark);
  let count = 0;
  let pageNum = 0;
  let latestUpdatedAt: string | null = null;
  const progressId = `gh-issue-comments:${scope}`;

  await withProgress(
    opts.progress,
    progressId,
    0,
    `Issue comments ${scope}`,
    async (tick, note) => {
      const it = client.paginate.iterator(client.rest.issues.listCommentsForRepo, {
        owner: opts.owner,
        repo: opts.repo,
        sort: 'updated',
        direction: 'asc',
        per_page: 100,
        ...(since ? { since } : {}),
      });

      outer: for await (const page of it) {
        pageNum += 1;
        note(`page ${pageNum} (${page.data.length} comments)`);
        for (const c of page.data) {
          if (!withinWindow(c.updated_at, opts.window)) break outer;
          const userId = await upsertUser(db, c.user);
          // issue_url is of the form https://api.github.com/repos/owner/repo/issues/NUMBER
          const m = c.issue_url.match(/\/issues\/(\d+)$/);
          if (!m) continue;
          const number = Number(m[1]);
          // resolve either a PR or issue to find the row id
          const pr = await db
            .select({ id: ghPullRequests.id })
            .from(ghPullRequests)
            .where(and(eq(ghPullRequests.repoId, opts.repoId), eq(ghPullRequests.number, number)))
            .limit(1);
          // For issues we only store a best-effort value; if we don't know the id, we fall back to the number
          const issueOrPrId = pr[0]?.id ?? number;

          await db
            .insert(ghIssueComments)
            .values({
              id: c.id,
              issueOrPrId,
              repoId: opts.repoId,
              userId,
              body: c.body ?? null,
              createdAt: c.created_at,
              updatedAt: c.updated_at,
              authorAssociation: c.author_association ?? null,
              rawJson: JSON.stringify(c),
            })
            .onConflictDoUpdate({
              target: ghIssueComments.id,
              set: {
                body: c.body ?? null,
                updatedAt: c.updated_at,
                rawJson: JSON.stringify(c),
              },
            });
          count += 1;
          tick();
          if (!latestUpdatedAt || c.updated_at > latestUpdatedAt) latestUpdatedAt = c.updated_at;
        }
      }
    },
  );

  if (latestUpdatedAt) await bumpWatermark(db, 'gh_issue_comments', scope, latestUpdatedAt);
  return { count, latestUpdatedAt };
}

// Re-export `gt` so the orchestrator can use it if needed
export { gt };
