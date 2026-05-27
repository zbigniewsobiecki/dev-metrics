import { and, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  ghPullRequests,
  ghRepositories,
  ghWorkflowRuns,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import type { MetricScope } from './scope.js';

export interface ScopeSummary {
  prs: number;
  issues: number;
  workflowRuns: number;
  repos: number;
  jiraProjects: number;
  team?: string;
  from: string;
  to: string;
}

/**
 * Single-pass count queries narrowed by the active scope filters. Powers the
 * one-line scope-summary header below the filter controls.
 */
export async function computeScopeSummary(db: Db, scope: MetricScope): Promise<ScopeSummary> {
  const repoRows = scope.repos?.length
    ? await db
        .select({ id: ghRepositories.id })
        .from(ghRepositories)
        .where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select({ id: ghRepositories.id }).from(ghRepositories);
  const repoIds = repoRows.map((r) => r.id);

  let prs = 0;
  let workflowRuns = 0;
  if (repoIds.length > 0) {
    const [prRow] = await db
      .select({ c: sql<number>`count(*)` })
      .from(ghPullRequests)
      .where(
        and(
          inArray(ghPullRequests.repoId, repoIds),
          // Count any PR touched in the window: created OR merged OR last-updated.
          // Use updatedAt as the canonical "in window" check.
          gte(ghPullRequests.updatedAt, scope.from),
          lt(ghPullRequests.updatedAt, scope.to),
        ),
      );
    prs = prRow?.c ?? 0;

    const [wfRow] = await db
      .select({ c: sql<number>`count(*)` })
      .from(ghWorkflowRuns)
      .where(
        and(
          inArray(ghWorkflowRuns.repoId, repoIds),
          isNotNull(ghWorkflowRuns.createdAt),
          gte(ghWorkflowRuns.createdAt, scope.from),
          lt(ghWorkflowRuns.createdAt, scope.to),
        ),
      );
    workflowRuns = wfRow?.c ?? 0;
  }

  const projRows = scope.jiraProjects?.length
    ? await db
        .select({ id: jiraProjects.id })
        .from(jiraProjects)
        .where(inArray(jiraProjects.key, scope.jiraProjects))
    : await db.select({ id: jiraProjects.id }).from(jiraProjects);
  const projIds = projRows.map((p) => p.id);

  let issues = 0;
  if (projIds.length > 0) {
    const [issRow] = await db
      .select({ c: sql<number>`count(*)` })
      .from(jiraIssues)
      .where(
        and(
          inArray(jiraIssues.projectId, projIds),
          gte(jiraIssues.updated, scope.from),
          lt(jiraIssues.updated, scope.to),
        ),
      );
    issues = issRow?.c ?? 0;
  }

  return {
    prs,
    issues,
    workflowRuns,
    repos: repoIds.length,
    jiraProjects: projIds.length,
    team: scope.team ?? undefined,
    from: scope.from,
    to: scope.to,
  };
}
