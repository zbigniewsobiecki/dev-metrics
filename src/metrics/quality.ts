import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  ghPullRequests,
  ghRepositories,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import { createChildLogger } from '../util/logger.js';
import type { MetricScope } from './scope.js';
import { resolveTeamUserIds } from './team-scope.js';

const log = createChildLogger({ component: 'metric-quality' });

export interface QualityResult {
  reopenRate: { value: number | null; reopened: number; total: number };
  revertRate: { value: number | null; reverts: number; total: number };
}

export async function computeQuality(db: Db, scope: MetricScope): Promise<QualityResult> {
  const teamIds = await resolveTeamUserIds(db, scope.team);

  // Reopen rate — find issues with changelog entries transitioning away from done
  let reopened = 0;
  let totalClosed = 0;

  const jiraTeamFilterEmpty = teamIds && teamIds.jiraAccountIds.length === 0;
  if (!jiraTeamFilterEmpty) {
    const projs = scope.jiraProjects?.length
      ? await db
          .select({ id: jiraProjects.id })
          .from(jiraProjects)
          .where(inArray(jiraProjects.key, scope.jiraProjects))
      : await db.select({ id: jiraProjects.id }).from(jiraProjects);
    const projectIds = projs.map((p) => p.id);
    if (projectIds.length > 0) {
      const closedConds = [
        inArray(jiraIssues.projectId, projectIds),
        eq(jiraIssues.statusCategoryKey, 'done'),
        isNotNull(jiraIssues.resolutiondate),
        gte(jiraIssues.resolutiondate, scope.from),
        lt(jiraIssues.resolutiondate, scope.to),
      ];
      if (teamIds) closedConds.push(inArray(jiraIssues.assigneeAccountId, teamIds.jiraAccountIds));
      const closedIssues = await db
        .select({ id: jiraIssues.id })
        .from(jiraIssues)
        .where(and(...closedConds));
      totalClosed = closedIssues.length;
      // Build a status-name → statusCategory map from the team's own data.
      // Custom Jira workflows rename statuses (e.g. Acme's 'Done' belongs to
      // statusCategory=indeterminate, not terminal), so a regex on names cannot
      // decide what is a real reopen. We read truth from the current state of
      // every issue in the DB.
      const statusCategoryByName = new Map<string, string>();
      {
        const rows = await db
          .selectDistinct({
            name: jiraIssues.statusName,
            category: jiraIssues.statusCategoryKey,
          })
          .from(jiraIssues)
          .where(isNotNull(jiraIssues.statusName));
        for (const row of rows) {
          if (row.name && row.category) statusCategoryByName.set(row.name, row.category);
        }
      }
      const isDoneCategory = (statusName: string | undefined): boolean => {
        if (!statusName) return false;
        const mapped = statusCategoryByName.get(statusName);
        if (mapped) return mapped === 'done';
        // Fallback for statuses unseen in live data: conservative default-Jira
        // vocabulary only.
        return /^(done|closed|resolved|won'?t do|won'?t fix|cancell?ed|rejected)$/i.test(
          statusName,
        );
      };
      for (const iss of closedIssues) {
        const changes = await db
          .select({ itemsJson: jiraIssueChangelog.itemsJson })
          .from(jiraIssueChangelog)
          .where(eq(jiraIssueChangelog.issueId, iss.id));
        // Reopen = any status transition from a done-category status to a
        // non-done-category status. Count each issue at most once regardless
        // of how many times it bounced.
        let reopenedThisIssue = false;
        for (const c of changes) {
          if (reopenedThisIssue) break;
          try {
            const items = JSON.parse(c.itemsJson) as Array<{
              field?: string;
              fromString?: string;
              toString?: string;
            }>;
            for (const item of items) {
              if (
                item.field === 'status' &&
                isDoneCategory(item.fromString) &&
                !isDoneCategory(item.toString)
              ) {
                reopenedThisIssue = true;
                break;
              }
            }
          } catch (err) {
            log.warn({ err, issueId: iss.id }, 'malformed changelog items_json');
          }
        }
        if (reopenedThisIssue) reopened += 1;
      }
    }
  }

  // Revert rate — PRs whose title starts with "Revert"
  const repos = scope.repos?.length
    ? await db.select().from(ghRepositories).where(inArray(ghRepositories.fullName, scope.repos))
    : await db.select().from(ghRepositories);
  const repoIds = repos.map((r) => r.id);
  let reverts = 0;
  let totalMerged = 0;
  const ghTeamFilterEmpty = teamIds && teamIds.githubUserIds.length === 0;
  if (repoIds.length > 0 && !ghTeamFilterEmpty) {
    const baseConds = [
      inArray(ghPullRequests.repoId, repoIds),
      eq(ghPullRequests.merged, true),
      isNotNull(ghPullRequests.mergedAt),
      gte(ghPullRequests.mergedAt, scope.from),
      lt(ghPullRequests.mergedAt, scope.to),
    ];
    if (teamIds) baseConds.push(inArray(ghPullRequests.userId, teamIds.githubUserIds));
    const [totalRow] = await db
      .select({ c: sql<number>`count(*)` })
      .from(ghPullRequests)
      .where(and(...baseConds));
    totalMerged = totalRow?.c ?? 0;
    const [revertsRow] = await db
      .select({ c: sql<number>`count(*)` })
      .from(ghPullRequests)
      .where(and(...baseConds, sql`lower(${ghPullRequests.title}) like 'revert %'`));
    reverts = revertsRow?.c ?? 0;
  }

  return {
    reopenRate: {
      value: totalClosed > 0 ? reopened / totalClosed : null,
      reopened,
      total: totalClosed,
    },
    revertRate: {
      value: totalMerged > 0 ? reverts / totalMerged : null,
      reverts,
      total: totalMerged,
    },
  };
}
