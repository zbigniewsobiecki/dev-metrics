import { lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraComments, jiraIssueChangelog, jiraIssues, jiraWorklogs } from '../db/schema.js';
import { createChildLogger } from '../util/logger.js';
import { phase } from '../util/phase.js';
import type { ProgressSink } from '../util/progress.js';
import { effectiveFrom, type TimeWindow } from '../util/window.js';
import type { JiraClient } from './client.js';
import { discoverFields } from './custom-fields.js';
import { ingestBoardConfiguration, ingestBoardsForProject } from './ingest/boards.js';
import { ingestChangelogBulk } from './ingest/changelog.js';
import { ingestCommentsForIssue } from './ingest/comments.js';
import { ingestDevStatusLinks } from './ingest/dev-status.js';
import { ingestIssuesForProject } from './ingest/issues.js';
import { ingestProject } from './ingest/projects.js';
import { ingestSprintReports } from './ingest/sprint-reports.js';
import { ingestSprintsForBoard } from './ingest/sprints.js';
import { backfillUsers } from './ingest/users.js';
import { ingestWorklogsDeleted, ingestWorklogsForProject } from './ingest/worklogs.js';

const log = createChildLogger({ component: 'jira-sync' });

export interface JiraSyncSummary {
  project: string;
  issues: number;
  changelog: number;
  comments: number;
  worklogsUpdated: number;
  worklogsDeleted: number;
  sprints: number;
  boards: number;
  errors: string[];
}

export interface SyncJiraOptions {
  projects: string[];
  window: TimeWindow;
  progress?: ProgressSink;
  /**
   * Opt-in: after the standard per-project sync, query Atlassian's
   * dev-status API for each issue in the window and persist corroborating
   * link rows (source='dev_status_api'). Off by default.
   */
  devStatusLinking?: boolean;
}

export async function syncJira(
  client: JiraClient,
  db: Db,
  opts: SyncJiraOptions,
): Promise<JiraSyncSummary[]> {
  opts.progress?.start('jira-fields', 0, 'Jira fields discovery');
  try {
    await phase(log, {}, 'fields', () => discoverFields(client, db));
  } finally {
    opts.progress?.end('jira-fields');
  }

  const summaries: JiraSyncSummary[] = [];

  // Worklog deletions are instance-wide (the API has no project filter), but
  // a DELETE by ID is safe regardless of whether we still have the parent.
  // Run once per sync using the effective lower bound.
  const effectiveLower = effectiveFrom(opts.window, null);
  const worklogDeleteSince = effectiveLower
    ? new Date(effectiveLower)
    : new Date(Date.now() - 30 * 24 * 3600 * 1000);

  for (const projectKey of opts.projects) {
    const summary: JiraSyncSummary = {
      project: projectKey,
      issues: 0,
      changelog: 0,
      comments: 0,
      worklogsUpdated: 0,
      worklogsDeleted: 0,
      sprints: 0,
      boards: 0,
      errors: [],
    };
    try {
      opts.progress?.start(`jira-project:${projectKey}`, 0, `Jira project ${projectKey} metadata`);
      const { projectId } = await phase(log, { project: projectKey }, 'project-metadata', () =>
        ingestProject(client, db, projectKey),
      );
      opts.progress?.end(`jira-project:${projectKey}`);

      log.info({ project: projectKey, phase: 'boards' }, 'starting phase');
      opts.progress?.start(`jira-boards:${projectKey}`, 0, `Jira boards ${projectKey}`);
      const boardIds = await ingestBoardsForProject(client, db, projectKey, projectId);
      summary.boards = boardIds.length;
      opts.progress?.note(
        `jira-boards:${projectKey}`,
        `${boardIds.length} boards, fetching configurations + sprints`,
      );
      for (const b of boardIds) {
        await ingestBoardConfiguration(client, db, b);
        try {
          summary.sprints += await ingestSprintsForBoard(client, db, b);
        } catch (e) {
          summary.errors.push(`sprints(board=${b}): ${(e as Error).message}`);
        }
        opts.progress?.tick(`jira-boards:${projectKey}`);
      }
      opts.progress?.end(`jira-boards:${projectKey}`);

      // Snapshot Jira's own sprint-report for every closed sprint we know
      // about. These counts are the authoritative "committed / completed"
      // numbers shown in Jira's Reports UI — the changelog reconstruction
      // systematically drifts from them for boards where issues move between
      // sprints or get completed in a different sprint.
      try {
        const sr = await ingestSprintReports(client, db);
        log.info(
          { project: projectKey, phase: 'sprint-reports', ...sr },
          'sprint reports ingested',
        );
      } catch (e) {
        summary.errors.push(`sprint-reports: ${(e as Error).message}`);
      }
      log.info(
        { project: projectKey, phase: 'boards', boards: summary.boards, sprints: summary.sprints },
        'phase done',
      );

      const { count, issueIds } = await phase(
        log,
        { project: projectKey },
        'issues',
        () =>
          ingestIssuesForProject(client, db, {
            projectKey,
            projectId,
            window: opts.window,
            progress: opts.progress,
          }),
        (r) => ({ count: r.count }),
      );
      summary.issues = count;

      if (issueIds.length > 0) {
        log.info(
          { project: projectKey, phase: 'changelog', issues: issueIds.length },
          'changelog: fetching FULL per-issue history (needed for cycle-time / time-in-status / reopens; see docs/sync.md)',
        );
        summary.changelog = await phase(
          log,
          { project: projectKey },
          'changelog',
          () =>
            ingestChangelogBulk(
              client,
              db,
              issueIds,
              undefined,
              opts.progress,
              `${projectKey} (full history for ${issueIds.length} touched issues)`,
            ),
          (entries) => ({ entries }),
        );

        // Fetch comments only for the issues touched this run (bounded).
        const commentSlice = issueIds.slice(0, 500);
        log.info(
          { project: projectKey, phase: 'comments', issues: commentSlice.length },
          'starting phase — fetching FULL comment thread per touched issue',
        );
        opts.progress?.start(
          `jira-comments:${projectKey}`,
          commentSlice.length,
          `Jira comments ${projectKey} (full thread for ${commentSlice.length} touched issues)`,
        );
        for (const id of commentSlice) {
          try {
            summary.comments += await ingestCommentsForIssue(client, db, id);
          } catch (e) {
            summary.errors.push(`comments(${id}): ${(e as Error).message}`);
          }
          opts.progress?.tick(`jira-comments:${projectKey}`);
        }
        opts.progress?.end(`jira-comments:${projectKey}`);
        log.info({ project: projectKey, phase: 'comments', count: summary.comments }, 'phase done');
      }

      // Worklogs — per-project JQL on `worklogDate`, auto-hydrates missing
      // parent issues (Jira doesn't always bump fields.updated on worklog-only
      // activity, so those parents won't be in issueIds above).
      try {
        summary.worklogsUpdated = await phase(
          log,
          { project: projectKey },
          'worklogs',
          () =>
            ingestWorklogsForProject(client, db, {
              projectKey,
              projectId,
              window: opts.window,
              progress: opts.progress,
            }),
          (count) => ({ count }),
        );
      } catch (e) {
        summary.errors.push(`worklogs(${projectKey}): ${(e as Error).message}`);
        log.warn({ project: projectKey, err: e }, 'worklog ingest failed');
      }

      log.info({ project: projectKey, summary }, 'jira sync summary');
    } catch (e) {
      summary.errors.push(`project(${projectKey}): ${(e as Error).message}`);
      log.error({ project: projectKey, err: e }, 'jira sync failed');
    }
    summaries.push(summary);
  }

  // Instance-wide worklog deletions — run once after all projects are done.
  // Deletes by ID, so it's safe regardless of which issues we have locally.
  log.info(
    { phase: 'worklogs-deleted', since: worklogDeleteSince.toISOString() },
    'starting phase',
  );
  opts.progress?.start('jira-worklogs-deleted', 0, 'Jira worklogs (deletions)');
  try {
    const deleted = await ingestWorklogsDeleted(client, db, worklogDeleteSince);
    for (const s of summaries) s.worklogsDeleted = deleted;
    log.info({ phase: 'worklogs-deleted', deleted }, 'phase done');
  } catch (e) {
    log.warn({ err: e }, 'worklog deletion failed');
  } finally {
    opts.progress?.end('jira-worklogs-deleted');
  }

  // Backfill the jira_users table from every accountId we now reference.
  // Without this, runAutoMatch (called from syncAll after both sources finish)
  // can never produce mappings because jira_users stays empty.
  log.info({ phase: 'jira-users-backfill' }, 'starting phase');
  opts.progress?.start('jira-users-backfill', 0, 'Jira users backfill');
  try {
    const accountIds = new Set<string>();
    const issueRows = await db
      .select({
        reporter: jiraIssues.reporterAccountId,
        assignee: jiraIssues.assigneeAccountId,
        creator: jiraIssues.creatorAccountId,
      })
      .from(jiraIssues);
    for (const r of issueRows) {
      for (const id of [r.reporter, r.assignee, r.creator]) if (id) accountIds.add(id);
    }
    const commentRows = await db.select({ a: jiraComments.authorAccountId }).from(jiraComments);
    for (const r of commentRows) if (r.a) accountIds.add(r.a);
    const changelogRows = await db
      .select({ a: jiraIssueChangelog.authorAccountId })
      .from(jiraIssueChangelog);
    for (const r of changelogRows) if (r.a) accountIds.add(r.a);
    const worklogRows = await db.select({ a: jiraWorklogs.authorAccountId }).from(jiraWorklogs);
    for (const r of worklogRows) if (r.a) accountIds.add(r.a);

    if (accountIds.size > 0) {
      opts.progress?.note(
        'jira-users-backfill',
        `${accountIds.size} distinct accountIds to hydrate`,
      );
      const ids = [...accountIds];
      const fetched = await backfillUsers(client, db, ids);
      log.info({ phase: 'jira-users-backfill', requested: ids.length, fetched }, 'phase done');
    } else {
      log.info({ phase: 'jira-users-backfill' }, 'phase done (no account IDs)');
    }
  } catch (e) {
    log.warn({ err: e }, 'jira users backfill failed');
  } finally {
    opts.progress?.end('jira-users-backfill');
  }

  // Surface the "full per-issue history is retained" trade-off in the logs.
  // Operators expecting --from to bound EVERY table get a clear note that
  // changelog and comments deliberately keep the full history of touched issues.
  if (opts.window.from) {
    const [oldChg] = await db
      .select({ c: sql<number>`count(*)` })
      .from(jiraIssueChangelog)
      .where(lt(jiraIssueChangelog.created, opts.window.from));
    const [oldCom] = await db
      .select({ c: sql<number>`count(*)` })
      .from(jiraComments)
      .where(lt(jiraComments.created, opts.window.from));
    const oldChangelog = oldChg?.c ?? 0;
    const oldComments = oldCom?.c ?? 0;
    if (oldChangelog > 0 || oldComments > 0) {
      log.info(
        { oldChangelog, oldComments, windowFrom: opts.window.from },
        'note: jira_issue_changelog and jira_comments retain FULL per-issue history (needed for cycle-time / time-in-status). Run `dev-metrics sync --prune-before <date>` AFTER sync if you want strict windowing.',
      );
    }
  }

  if (opts.devStatusLinking) {
    try {
      const devStatus = await ingestDevStatusLinks(client, db, { window: opts.window });
      log.info(devStatus, 'dev-status corroboration complete');
    } catch (e) {
      log.warn({ err: e }, 'dev-status ingest failed — continuing');
    }
  }

  return summaries;
}
