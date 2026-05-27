import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { ghCommits, ghRepositories } from '../db/schema.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface Hotspot {
  repo: string;
  path: string;
  churn: number;
  score: number;
}

/**
 * v1 hotspot: commits in the scope × (avg additions+deletions per commit, if available).
 * Without per-file-stats ingestion (deferred to v2), we rank by commit count alone
 * and expose a 0 complexity proxy. This leaves the shape stable for plan 5.
 */
export async function computeHotspots(db: Db, scope: MetricScope): Promise<Hotspot[]> {
  const repoRows = scope.repos?.length
    ? await db.select().from(ghRepositories).where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select().from(ghRepositories);
  if (repoRows.length === 0) return [];

  const teamIds = await resolveTeamUserIds(db, scope.team);
  if (teamIds && teamIds.githubUserIds.length === 0) return [];

  const hotspots: Hotspot[] = [];
  for (const repo of repoRows) {
    const conds = [
      eq(ghCommits.repoId, repo.id),
      gte(ghCommits.committedAt, scope.from),
      lt(ghCommits.committedAt, scope.to),
    ];
    if (teamIds) conds.push(inArray(ghCommits.authorUserId, teamIds.githubUserIds));
    const [row] = await db
      .select({
        count: sql<number>`count(*)`,
        avgAdd: sql<number>`avg(coalesce(${ghCommits.additions}, 0) + coalesce(${ghCommits.deletions}, 0))`,
      })
      .from(ghCommits)
      .where(and(...conds));
    if (row && row.count > 0) {
      hotspots.push({
        repo: repo.fullName,
        path: '(repo-level)',
        churn: row.count,
        score: row.count * (row.avgAdd || 1),
      });
    }
  }
  return hotspots.sort((a, b) => b.score - a.score).slice(0, 50);
}
