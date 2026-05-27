import { and, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraIssues, jiraProjects } from '../db/schema.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

export interface CycleTimeByTypeBucket {
  type: string;
  dist: Distribution;
  n: number;
}

export interface CycleTimeByTypeResult {
  perType: CycleTimeByTypeBucket[];
  nTotal: number;
}

const DEFAULT_TOP_N = 5;

/**
 * Cycle-time distribution computed per top-N issue type. Replaces the
 * aggregated cycle-time figure on the Flow page because issue-type cohorts
 * (Bug vs Story vs Task) have inherently different shapes.
 *
 * Cycle time = resolutiondate − created, per resolved issue in scope.
 * Returned cohorts are ordered by sample count descending; smaller cohorts
 * beyond `topN` are dropped (their data still contributes to nTotal).
 */
export async function computeCycleTimeByType(
  db: Db,
  scope: MetricScope,
  topN: number = DEFAULT_TOP_N,
): Promise<CycleTimeByTypeResult> {
  const projRows = scope.jiraProjects?.length
    ? await db
        .select({ id: jiraProjects.id })
        .from(jiraProjects)
        .where(inArray(jiraProjects.key, scope.jiraProjects))
    : await db.select({ id: jiraProjects.id }).from(jiraProjects);
  const projectIds = projRows.map((p) => p.id);
  if (projectIds.length === 0) return { perType: [], nTotal: 0 };

  const teamIds = await resolveTeamUserIds(db, scope.team);
  if (teamIds && teamIds.jiraAccountIds.length === 0) return { perType: [], nTotal: 0 };

  const conds = [
    inArray(jiraIssues.projectId, projectIds),
    eq(jiraIssues.statusCategoryKey, 'done'),
    isNotNull(jiraIssues.resolutiondate),
    gte(jiraIssues.resolutiondate, scope.from),
    lt(jiraIssues.resolutiondate, scope.to),
  ];
  if (teamIds) conds.push(inArray(jiraIssues.assigneeAccountId, teamIds.jiraAccountIds));

  const issues = await db
    .select({
      issuetype: jiraIssues.issuetype,
      created: jiraIssues.created,
      resolutiondate: jiraIssues.resolutiondate,
    })
    .from(jiraIssues)
    .where(and(...conds));

  // Group by type → array of cycle-times in seconds.
  const samplesByType = new Map<string, number[]>();
  for (const iss of issues) {
    if (!iss.resolutiondate) continue;
    const cycle = (new Date(iss.resolutiondate).getTime() - new Date(iss.created).getTime()) / 1000;
    if (cycle < 0) continue;
    const type = iss.issuetype ?? 'Other';
    const arr = samplesByType.get(type) ?? [];
    arr.push(cycle);
    samplesByType.set(type, arr);
  }

  const buckets: CycleTimeByTypeBucket[] = Array.from(samplesByType.entries())
    .map(([type, samples]) => ({ type, dist: percentiles(samples), n: samples.length }))
    .sort((a, b) => b.n - a.n)
    .slice(0, topN);

  return { perType: buckets, nTotal: issues.length };
}
