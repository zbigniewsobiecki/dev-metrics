import { and, asc, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { ghPullRequests, ghRepositories, ghReviews } from '../db/schema.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface ReviewIterationsResult {
  dist: Distribution;
  n: number;
}

/**
 * Distribution of CHANGES_REQUESTED → resubmission cycles per merged PR.
 *
 * The "iteration count" for a PR is the number of CHANGES_REQUESTED reviews
 * that were followed by another non-author review (any state). This is the
 * direct, observable form of LinearB's "PR Maturity": surfaces PRs that bounced
 * through many review rounds.
 */
export async function computeReviewIterations(
  db: Db,
  scope: MetricScope,
): Promise<ReviewIterationsResult> {
  const repoRows = scope.repos?.length
    ? await db
        .select({ id: ghRepositories.id })
        .from(ghRepositories)
        .where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select({ id: ghRepositories.id }).from(ghRepositories);
  const repoIds = repoRows.map((r) => r.id);
  if (repoIds.length === 0) return { dist: percentiles([]), n: 0 };

  const teamIds = await resolveTeamUserIds(db, scope.team);
  if (teamIds && teamIds.githubUserIds.length === 0) return { dist: percentiles([]), n: 0 };

  const conds = [
    inArray(ghPullRequests.repoId, repoIds),
    eq(ghPullRequests.merged, true),
    isNotNull(ghPullRequests.mergedAt),
    gte(ghPullRequests.mergedAt, scope.from),
    lt(ghPullRequests.mergedAt, scope.to),
  ];
  if (teamIds) conds.push(inArray(ghPullRequests.userId, teamIds.githubUserIds));

  const prs = await db
    .select({ id: ghPullRequests.id, userId: ghPullRequests.userId })
    .from(ghPullRequests)
    .where(and(...conds));
  if (prs.length === 0) return { dist: percentiles([]), n: 0 };

  const prIds = prs.map((p) => p.id);
  const reviews = await db
    .select({
      prId: ghReviews.prId,
      userId: ghReviews.userId,
      state: ghReviews.state,
      submittedAt: ghReviews.submittedAt,
    })
    .from(ghReviews)
    .where(and(inArray(ghReviews.prId, prIds), isNotNull(ghReviews.submittedAt)))
    .orderBy(asc(ghReviews.submittedAt));

  const iterationsPerPr = new Map<number, number>();
  for (const pr of prs) iterationsPerPr.set(pr.id, 0);

  // Group reviews per PR, walk chronologically; count CHANGES_REQUESTED whose
  // next non-author review exists.
  const byPr = new Map<number, typeof reviews>();
  for (const r of reviews) {
    const arr = byPr.get(r.prId) ?? [];
    arr.push(r);
    byPr.set(r.prId, arr);
  }
  for (const pr of prs) {
    const list = byPr.get(pr.id) ?? [];
    const nonAuthor = list.filter((r) => !pr.userId || r.userId !== pr.userId);
    let count = 0;
    for (let i = 0; i < nonAuthor.length; i++) {
      if (nonAuthor[i]?.state !== 'CHANGES_REQUESTED') continue;
      // Look for the next non-author review after this CR.
      if (nonAuthor[i + 1]) count += 1;
    }
    iterationsPerPr.set(pr.id, count);
  }

  const samples = Array.from(iterationsPerPr.values());
  return { dist: percentiles(samples), n: samples.length };
}
