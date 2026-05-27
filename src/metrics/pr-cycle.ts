import { and, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  ghCommits,
  ghPrCommits,
  ghPullRequests,
  ghRepositories,
  ghReviews,
  ghTimelineEvents,
  users,
} from '../db/schema.js';
import { isBot } from './bot-filter.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface PrCycleResult {
  coding: Distribution;
  pickup: Distribution;
  review: Distribution;
  merge: Distribution;
  n: number;
  nullBreakdown: {
    noCommits: number;
    noReview: number;
    noApproval: number;
  };
}

export async function computePrCycle(db: Db, scope: MetricScope): Promise<PrCycleResult> {
  const repoRows = scope.repos?.length
    ? await db.select().from(ghRepositories).where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select().from(ghRepositories);
  const repoIds = repoRows.map((r) => r.id);
  if (repoIds.length === 0) {
    return emptyPrCycleResult();
  }

  const teamIds = await resolveTeamUserIds(db, scope.team);
  // Team filter selected but no resolvable members → return empty rather than ignoring filter.
  if (teamIds && teamIds.githubUserIds.length === 0) {
    return emptyPrCycleResult();
  }

  const conditions = [
    inArray(ghPullRequests.repoId, repoIds),
    eq(ghPullRequests.merged, true),
    isNotNull(ghPullRequests.mergedAt),
    gte(ghPullRequests.mergedAt, scope.from),
    lt(ghPullRequests.mergedAt, scope.to),
  ];
  if (teamIds) conditions.push(inArray(ghPullRequests.userId, teamIds.githubUserIds));

  const prs = await db
    .select({
      id: ghPullRequests.id,
      createdAt: ghPullRequests.createdAt,
      mergedAt: ghPullRequests.mergedAt,
      userId: ghPullRequests.userId,
      draft: ghPullRequests.draft,
    })
    .from(ghPullRequests)
    .where(and(...conditions));

  const coding: number[] = [];
  const pickup: number[] = [];
  const review: number[] = [];
  const merge: number[] = [];
  const breakdown = { noCommits: 0, noReview: 0, noApproval: 0 };

  for (const pr of prs) {
    if (!pr.mergedAt) continue;
    if (scope.includeBots === false || scope.includeBots === undefined) {
      // Default: exclude bot PRs
      if (pr.userId) {
        const [u] = await db
          .select({ login: users.login, type: users.type })
          .from(users)
          .where(eq(users.id, pr.userId))
          .limit(1);
        if (u && isBot({ login: u.login, type: u.type })) continue;
      }
    }

    // 1. First commit authored_at
    const firstCommit = await db
      .select({ authored: ghCommits.authoredAt })
      .from(ghPrCommits)
      .innerJoin(ghCommits, eq(ghPrCommits.sha, ghCommits.sha))
      .where(eq(ghPrCommits.prId, pr.id))
      .orderBy(ghCommits.authoredAt)
      .limit(1);

    // 2. Ready-for-review timestamp (drafts)
    const readyRow = await db
      .select({ createdAt: ghTimelineEvents.createdAt })
      .from(ghTimelineEvents)
      .where(
        and(
          eq(ghTimelineEvents.issueOrPrId, pr.id),
          eq(ghTimelineEvents.event, 'ready_for_review'),
        ),
      )
      .orderBy(ghTimelineEvents.createdAt)
      .limit(1);
    const readyAt = readyRow[0]?.createdAt ?? null;
    const openedAt = readyAt ?? pr.createdAt;

    // 3. First non-author review
    const reviews = await db
      .select({
        userId: ghReviews.userId,
        submittedAt: ghReviews.submittedAt,
        state: ghReviews.state,
      })
      .from(ghReviews)
      .where(and(eq(ghReviews.prId, pr.id), isNotNull(ghReviews.submittedAt)))
      .orderBy(ghReviews.submittedAt);
    const nonAuthorReviews = reviews.filter(
      (r) => r.submittedAt && (!pr.userId || r.userId !== pr.userId),
    );
    const firstReview = nonAuthorReviews[0]?.submittedAt ?? null;
    // nonAuthorReviews is already pre-filtered to entries with non-null submittedAt
    // (line 119), so the comparator can safely compare strings — but TS can't see
    // through the filter. Pull a non-null snapshot to keep the sort total.
    const approvalsWithTs = nonAuthorReviews
      .filter(
        (r): r is typeof r & { submittedAt: string } =>
          r.state === 'APPROVED' && r.submittedAt !== null,
      )
      .sort((a, b) => (a.submittedAt > b.submittedAt ? -1 : 1));
    const lastApproval = approvalsWithTs[0]?.submittedAt ?? null;

    // Coding
    if (firstCommit[0]?.authored) {
      const sec =
        (new Date(pr.createdAt).getTime() - new Date(firstCommit[0].authored).getTime()) / 1000;
      if (sec >= 0) coding.push(sec);
    } else {
      breakdown.noCommits += 1;
    }
    // Pickup
    if (firstReview) {
      const sec = (new Date(firstReview).getTime() - new Date(openedAt).getTime()) / 1000;
      if (sec >= 0) pickup.push(sec);
    } else {
      breakdown.noReview += 1;
    }
    // Review
    if (firstReview && lastApproval) {
      const sec = (new Date(lastApproval).getTime() - new Date(firstReview).getTime()) / 1000;
      if (sec >= 0) review.push(sec);
    } else if (!lastApproval) {
      breakdown.noApproval += 1;
    }
    // Merge
    if (lastApproval) {
      const sec = (new Date(pr.mergedAt).getTime() - new Date(lastApproval).getTime()) / 1000;
      if (sec >= 0) merge.push(sec);
    }
  }

  return {
    coding: percentiles(coding),
    pickup: percentiles(pickup),
    review: percentiles(review),
    merge: percentiles(merge),
    n: prs.length,
    nullBreakdown: breakdown,
  };
}

function emptyPrCycleResult(): PrCycleResult {
  return {
    coding: percentiles([]),
    pickup: percentiles([]),
    review: percentiles([]),
    merge: percentiles([]),
    n: 0,
    nullBreakdown: { noCommits: 0, noReview: 0, noApproval: 0 },
  };
}
