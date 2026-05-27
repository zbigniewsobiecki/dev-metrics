import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { ghPullRequests, ghRepositories, ghTimelineEvents } from '../db/schema.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface ForcePushResult {
  dist: Distribution;
  n: number;
}

/**
 * Distribution of `head_ref_force_pushed` timeline events per merged PR in scope.
 * Indicates rebase pain or re-work intensity. Surfaced as a supplementary metric
 * next to PR Cycle Pickup Time per spec strategic decision #11.
 */
export async function computeForcePush(db: Db, scope: MetricScope): Promise<ForcePushResult> {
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
    .select({ id: ghPullRequests.id })
    .from(ghPullRequests)
    .where(and(...conds));
  if (prs.length === 0) return { dist: percentiles([]), n: 0 };

  const prIds = prs.map((p) => p.id);
  const counts = await db
    .select({
      prId: ghTimelineEvents.issueOrPrId,
      n: sql<number>`count(*)`,
    })
    .from(ghTimelineEvents)
    .where(
      and(
        inArray(ghTimelineEvents.issueOrPrId, prIds),
        eq(ghTimelineEvents.event, 'head_ref_force_pushed'),
      ),
    )
    .groupBy(ghTimelineEvents.issueOrPrId);

  const byPr = new Map<number, number>();
  for (const c of counts) byPr.set(c.prId, c.n);
  const samples = prs.map((p) => byPr.get(p.id) ?? 0);

  return { dist: percentiles(samples), n: samples.length };
}
