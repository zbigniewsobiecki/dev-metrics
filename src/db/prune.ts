import { and, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import {
  ghCommits,
  ghDeploymentStatuses,
  ghDeployments,
  ghIssueComments,
  ghPullRequests,
  ghReviewComments,
  ghWorkflowRuns,
  jiraComments,
  jiraIssueChangelog,
  jiraIssues,
  jiraWorklogs,
  syncWatermarks,
} from './schema.js';

export interface PruneSummary {
  table: string;
  deleted: number;
}

/**
 * For each table we prune, list the `sync_watermarks.resource_kind` rows that
 * should have their watermark reset (set to NULL). Resetting forces a refetch
 * on the next sync, which is the right behavior because we just removed rows
 * older than the cutoff and want the next sync to backfill anything from
 * the cutoff forward.
 */
const RESOURCE_KIND_FOR_TABLE: Record<string, readonly string[]> = {
  gh_commits: ['gh_commits'],
  gh_workflow_runs: ['gh_workflow_runs'],
  gh_review_comments: ['gh_review_comments'],
  gh_issue_comments: ['gh_issue_comments'],
  gh_deployments: ['gh_deployments'],
  gh_deployment_statuses: [], // no own watermark; piggybacks on gh_deployments
  gh_pull_requests: ['gh_prs'],
  jira_issues: ['jira_issues'],
  // Jira changelog/comments don't have their own watermarks — they're refetched
  // alongside whatever issues are touched. Resetting jira_issues below covers them.
  jira_issue_changelog: [],
  jira_comments: [],
  jira_worklogs: [], // worklogs use per-project worklogDate JQL (self-bounding); no per-resource watermark
};

/**
 * Delete rows from time-bounded tables whose primary timestamp is older than
 * `cutoffIso`. Used by `dev-metrics sync --prune-before` for users whose initial
 * sync over-fetched history, or to roll back a `--from` window.
 *
 * All deletes + watermark reset run inside a single transaction so a crash
 * mid-prune leaves a consistent state.
 *
 * Note on jira_pull_requests: open PRs are NEVER pruned (they represent current
 * state). Only PRs that were merged before the cutoff get removed; FK ON DELETE
 * CASCADE then cleans up reviews / review_comments / pr_commits / timeline events.
 */
export async function pruneBefore(db: Db, cutoffIso: string): Promise<PruneSummary[]> {
  const summaries: PruneSummary[] = [];
  const record = (table: string, deleted: number): void => {
    summaries.push({ table, deleted });
  };

  // better-sqlite3 transactions are sync-only and reject async callbacks. We use
  // explicit BEGIN/COMMIT/ROLLBACK so we keep atomicity while still being able to
  // use the async-shaped drizzle delete builder. better-sqlite3 calls resolve
  // synchronously underneath, so this is safe within a single tick.
  await db.run(sql`BEGIN`);
  try {
    record(
      'gh_commits',
      (await db.delete(ghCommits).where(lt(ghCommits.committedAt, cutoffIso))).changes ?? 0,
    );
    record(
      'gh_workflow_runs',
      (await db.delete(ghWorkflowRuns).where(lt(ghWorkflowRuns.createdAt, cutoffIso))).changes ?? 0,
    );
    record(
      'gh_review_comments',
      (await db.delete(ghReviewComments).where(lt(ghReviewComments.updatedAt, cutoffIso)))
        .changes ?? 0,
    );
    record(
      'gh_issue_comments',
      (await db.delete(ghIssueComments).where(lt(ghIssueComments.updatedAt, cutoffIso))).changes ??
        0,
    );
    record(
      'gh_deployment_statuses',
      (await db.delete(ghDeploymentStatuses).where(lt(ghDeploymentStatuses.createdAt, cutoffIso)))
        .changes ?? 0,
    );
    record(
      'gh_deployments',
      (await db.delete(ghDeployments).where(lt(ghDeployments.createdAt, cutoffIso))).changes ?? 0,
    );
    // PRs: only merged ones with mergedAt < cutoff. Open PRs are current state.
    record(
      'gh_pull_requests',
      (
        await db
          .delete(ghPullRequests)
          .where(and(isNotNull(ghPullRequests.mergedAt), lt(ghPullRequests.mergedAt, cutoffIso)))
      ).changes ?? 0,
    );

    // Jira: now that all writes go through toUtcIso, lex compare against ISO cutoff is correct.
    record(
      'jira_comments',
      (await db.delete(jiraComments).where(lt(jiraComments.created, cutoffIso))).changes ?? 0,
    );
    record(
      'jira_issue_changelog',
      (await db.delete(jiraIssueChangelog).where(lt(jiraIssueChangelog.created, cutoffIso)))
        .changes ?? 0,
    );
    record(
      'jira_worklogs',
      (await db.delete(jiraWorklogs).where(lt(jiraWorklogs.created, cutoffIso))).changes ?? 0,
    );
    // Issues last — FK cascades clean up any remaining changelog/comments/worklogs.
    record(
      'jira_issues',
      (await db.delete(jiraIssues).where(lt(jiraIssues.updated, cutoffIso))).changes ?? 0,
    );

    // Reset watermarks ONLY for resource kinds whose tables had rows pruned.
    const kindsToReset = new Set<string>();
    for (const s of summaries) {
      if (s.deleted > 0) {
        for (const kind of RESOURCE_KIND_FOR_TABLE[s.table] ?? []) kindsToReset.add(kind);
      }
    }
    if (kindsToReset.size > 0) {
      await db
        .update(syncWatermarks)
        .set({ lastUpdatedAt: null })
        .where(inArray(syncWatermarks.resourceKind, [...kindsToReset]));
    }

    await db.run(sql`COMMIT`);
  } catch (e) {
    await db.run(sql`ROLLBACK`);
    throw e;
  }

  return summaries;
}

// Re-export so tests/CLI can import the helper aliases.
export { sql };
