import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  ghIssueComments,
  ghPullRequests,
  ghRepositories,
  ghReviewComments,
  ghReviews,
} from '../db/schema.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface ReviewHealthResult {
  coverage: { value: number; reviewed: number; total: number };
  depthComments: Distribution;
  depthReviewers: Distribution;
  requestedChangesRate: { value: number; prs_with_changes: number; total: number };
}

export async function computeReviewHealth(db: Db, scope: MetricScope): Promise<ReviewHealthResult> {
  const repos = scope.repos?.length
    ? await db.select().from(ghRepositories).where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select().from(ghRepositories);
  const repoIds = repos.map((r) => r.id);
  if (repoIds.length === 0) return empty();

  const teamIds = await resolveTeamUserIds(db, scope.team);
  if (teamIds && teamIds.githubUserIds.length === 0) return empty();

  const prConds = [
    inArray(ghPullRequests.repoId, repoIds),
    eq(ghPullRequests.merged, true),
    isNotNull(ghPullRequests.mergedAt),
    gte(ghPullRequests.mergedAt, scope.from),
    lt(ghPullRequests.mergedAt, scope.to),
  ];
  if (teamIds) prConds.push(inArray(ghPullRequests.userId, teamIds.githubUserIds));
  const prs = await db
    .select({ id: ghPullRequests.id, userId: ghPullRequests.userId })
    .from(ghPullRequests)
    .where(and(...prConds));

  let reviewed = 0;
  let withChanges = 0;
  const commentsPerPr: number[] = [];
  const reviewersPerPr: number[] = [];

  for (const pr of prs) {
    const reviews = await db
      .select({ userId: ghReviews.userId, state: ghReviews.state })
      .from(ghReviews)
      .where(eq(ghReviews.prId, pr.id));
    const nonAuthor = reviews.filter((r) => !pr.userId || r.userId !== pr.userId);
    if (nonAuthor.length > 0) reviewed += 1;
    if (nonAuthor.some((r) => r.state === 'CHANGES_REQUESTED')) withChanges += 1;
    const distinctReviewers = new Set(nonAuthor.map((r) => r.userId).filter(Boolean));
    reviewersPerPr.push(distinctReviewers.size);

    const [rcRow] = await db
      .select({ c: sql<number>`count(*)` })
      .from(ghReviewComments)
      .where(eq(ghReviewComments.prId, pr.id));
    const [icRow] = await db
      .select({ c: sql<number>`count(*)` })
      .from(ghIssueComments)
      .where(eq(ghIssueComments.issueOrPrId, pr.id));
    commentsPerPr.push((rcRow?.c ?? 0) + (icRow?.c ?? 0));
  }

  return {
    coverage: { value: prs.length ? reviewed / prs.length : 0, reviewed, total: prs.length },
    depthComments: percentiles(commentsPerPr),
    depthReviewers: percentiles(reviewersPerPr),
    requestedChangesRate: {
      value: prs.length ? withChanges / prs.length : 0,
      prs_with_changes: withChanges,
      total: prs.length,
    },
  };
}

function empty(): ReviewHealthResult {
  return {
    coverage: { value: 0, reviewed: 0, total: 0 },
    depthComments: percentiles([]),
    depthReviewers: percentiles([]),
    requestedChangesRate: { value: 0, prs_with_changes: 0, total: 0 },
  };
}
