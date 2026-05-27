import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { ghPrRequestedReviewers, ghPullRequests, ghRepositories, users } from '../db/schema.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface StalePr {
  id: number;
  number: number;
  repo: string;
  title: string;
  daysIdle: number;
}

export interface ReviewerLoad {
  login: string;
  openRequests: number;
}

export interface BottlenecksResult {
  stalePrs: StalePr[];
  reviewerLoad: ReviewerLoad[];
  uiHint: 'operational-triage';
}

export async function computeBottlenecks(
  db: Db,
  scope: MetricScope,
  staleDays = 7,
): Promise<BottlenecksResult> {
  const repoRows = scope.repos?.length
    ? await db.select().from(ghRepositories).where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select().from(ghRepositories);
  const repoIds = repoRows.map((r) => r.id);
  const repoName = new Map(repoRows.map((r) => [r.id, r.fullName]));

  const stalePrs: StalePr[] = [];
  const reviewerLoad: ReviewerLoad[] = [];

  const teamIds = await resolveTeamUserIds(db, scope.team);
  const teamFilterMatchesNothing = teamIds && teamIds.githubUserIds.length === 0;

  if (repoIds.length > 0 && !teamFilterMatchesNothing) {
    const cutoff = new Date(Date.now() - staleDays * 86400000).toISOString();
    const staleConds = [
      inArray(ghPullRequests.repoId, repoIds),
      eq(ghPullRequests.state, 'open'),
      eq(ghPullRequests.draft, false),
      lt(ghPullRequests.updatedAt, cutoff),
    ];
    if (teamIds) staleConds.push(inArray(ghPullRequests.userId, teamIds.githubUserIds));
    const stale = await db
      .select({
        id: ghPullRequests.id,
        number: ghPullRequests.number,
        repoId: ghPullRequests.repoId,
        title: ghPullRequests.title,
        updatedAt: ghPullRequests.updatedAt,
      })
      .from(ghPullRequests)
      .where(and(...staleConds))
      .orderBy(ghPullRequests.updatedAt)
      .limit(100);
    for (const pr of stale) {
      stalePrs.push({
        id: pr.id,
        number: pr.number,
        repo: repoName.get(pr.repoId) ?? `repo#${pr.repoId}`,
        title: pr.title,
        daysIdle: (Date.now() - new Date(pr.updatedAt).getTime()) / 86400000,
      });
    }

    // Reviewer load: open review requests per reviewer.
    // When a team filter is set, we narrow to reviewers IN the team — operational
    // triage focuses on "who on this team is overloaded with review requests."
    const loadConds = [inArray(ghPullRequests.repoId, repoIds), eq(ghPullRequests.state, 'open')];
    if (teamIds) loadConds.push(inArray(ghPrRequestedReviewers.userId, teamIds.githubUserIds));
    const loadRows = await db
      .select({
        userId: ghPrRequestedReviewers.userId,
        count: sql<number>`count(*)`,
      })
      .from(ghPrRequestedReviewers)
      .innerJoin(ghPullRequests, eq(ghPrRequestedReviewers.prId, ghPullRequests.id))
      .where(and(...loadConds))
      .groupBy(ghPrRequestedReviewers.userId);
    for (const lr of loadRows) {
      if (!lr.userId) continue;
      const [u] = await db
        .select({ login: users.login })
        .from(users)
        .where(eq(users.id, lr.userId))
        .limit(1);
      if (u) reviewerLoad.push({ login: u.login, openRequests: lr.count });
    }
    reviewerLoad.sort((a, b) => b.openRequests - a.openRequests);
  }

  return { stalePrs, reviewerLoad, uiHint: 'operational-triage' };
}
