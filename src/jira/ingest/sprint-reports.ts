import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { jiraSprintReports, jiraSprints } from '../../db/schema.js';
import { createChildLogger } from '../../util/logger.js';
import type { JiraClient } from '../client.js';

const log = createChildLogger({ component: 'jira-ingest-sprint-reports' });

/**
 * Shape returned by `/rest/greenhopper/1.0/rapid/charts/sprintreport`.
 * We keep just the counts we persist; the full response is archived in rawJson.
 */
interface SprintReportResponse {
  contents?: {
    completedIssues?: unknown[];
    issuesNotCompletedInCurrentSprint?: unknown[];
    puntedIssues?: unknown[];
    issuesCompletedInAnotherSprint?: unknown[];
    issueKeysAddedDuringSprint?: Record<string, unknown>;
  };
}

/**
 * Fetch Jira's own sprint report for a single closed sprint and upsert it into
 * `jira_sprint_reports`. The endpoint is the same one Jira's Reports UI uses
 * to calculate committed / completed — treat it as source of truth whenever
 * available.
 *
 * Silently skips sprints without a known `origin_board_id` (we can't build the
 * URL) and sprints whose state is not `closed` (the endpoint returns
 * inconsistent partial data for in-flight sprints).
 */
export async function ingestSprintReportForSprint(
  client: JiraClient,
  db: Db,
  sprintId: number,
): Promise<boolean> {
  const [sprint] = await db
    .select({ id: jiraSprints.id, state: jiraSprints.state, boardId: jiraSprints.originBoardId })
    .from(jiraSprints)
    .where(eq(jiraSprints.id, sprintId))
    .limit(1);
  if (!sprint) {
    log.warn({ sprintId }, 'sprint not found locally');
    return false;
  }
  if (sprint.state !== 'closed') return false;
  if (!sprint.boardId) {
    log.debug({ sprintId }, 'sprint has no originBoardId; skipping sprint-report fetch');
    return false;
  }

  try {
    const resp = await client.request<SprintReportResponse>('/rapid/charts/sprintreport', {
      api: 'greenhopper',
      query: { rapidViewId: sprint.boardId, sprintId: sprint.id },
    });
    const c = resp.contents ?? {};
    await db
      .insert(jiraSprintReports)
      .values({
        sprintId: sprint.id,
        boardId: sprint.boardId,
        completedCount: (c.completedIssues ?? []).length,
        notCompletedCount: (c.issuesNotCompletedInCurrentSprint ?? []).length,
        puntedCount: (c.puntedIssues ?? []).length,
        completedInAnotherSprintCount: (c.issuesCompletedInAnotherSprint ?? []).length,
        addedDuringSprintCount: Object.keys(c.issueKeysAddedDuringSprint ?? {}).length,
        fetchedAt: new Date().toISOString(),
        rawJson: JSON.stringify(resp),
      })
      .onConflictDoUpdate({
        target: jiraSprintReports.sprintId,
        set: {
          boardId: sprint.boardId,
          completedCount: (c.completedIssues ?? []).length,
          notCompletedCount: (c.issuesNotCompletedInCurrentSprint ?? []).length,
          puntedCount: (c.puntedIssues ?? []).length,
          completedInAnotherSprintCount: (c.issuesCompletedInAnotherSprint ?? []).length,
          addedDuringSprintCount: Object.keys(c.issueKeysAddedDuringSprint ?? {}).length,
          fetchedAt: new Date().toISOString(),
          rawJson: JSON.stringify(resp),
        },
      });
    return true;
  } catch (err) {
    log.warn({ err, sprintId }, 'sprint-report fetch failed');
    return false;
  }
}

/**
 * Fetch sprint reports for all known closed sprints that don't yet have a
 * stored snapshot (or whose snapshot is older than `staleAfterMs`). Concurrency
 * is bounded by the underlying JiraClient.
 */
export async function ingestSprintReports(
  client: JiraClient,
  db: Db,
  opts: { staleAfterMs?: number } = {},
): Promise<{ fetched: number; skipped: number }> {
  const closedSprints = await db
    .select({ id: jiraSprints.id })
    .from(jiraSprints)
    .where(eq(jiraSprints.state, 'closed'));
  const existing = new Map(
    (
      await db
        .select({ sprintId: jiraSprintReports.sprintId, fetchedAt: jiraSprintReports.fetchedAt })
        .from(jiraSprintReports)
    ).map((r) => [r.sprintId, r.fetchedAt]),
  );
  const stale = opts.staleAfterMs ?? 7 * 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - stale;

  let fetched = 0;
  let skipped = 0;
  for (const s of closedSprints) {
    const prev = existing.get(s.id);
    if (prev && new Date(prev).getTime() > cutoff) {
      skipped += 1;
      continue;
    }
    const ok = await ingestSprintReportForSprint(client, db, s.id);
    if (ok) fetched += 1;
    else skipped += 1;
  }
  return { fetched, skipped };
}
