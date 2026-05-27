import { inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { jiraIssues, jiraWorklogs } from '../../db/schema.js';
import { toUtcIso, toUtcIsoOrNull } from '../../util/dates.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import { effectiveFrom, type TimeWindow, withinWindow } from '../../util/window.js';
import type { JiraClient } from '../client.js';
import { resolveSprintFieldId, resolveStoryPointsFieldId } from '../custom-fields.js';
import { hydrateIssues } from './issues.js';

interface SearchJqlResp {
  issues: Array<{ id: string; key: string; fields?: Record<string, unknown> }>;
  nextPageToken?: string;
}

interface IssueWorklogResp {
  startAt: number;
  maxResults: number;
  total: number;
  worklogs: WorklogObj[];
}

interface WorklogObj {
  id: string;
  issueId: string;
  author?: { accountId?: string };
  created: string;
  updated?: string;
  started?: string;
  timeSpentSeconds?: number;
}

interface DeletedResp {
  lastPage: boolean;
  nextPage?: string;
  values: Array<{ worklogId: number }>;
}

/**
 * Harvest issue IDs that have any worklog activity in the window. We drive on
 * `worklogDate` (not `updated`) because Jira does not reliably bump
 * `fields.updated` when a user only logs work — issues with worklog-only
 * changes in the window would otherwise be invisible to an `updated >= from`
 * JQL.
 */
async function harvestIssueIdsByWorklogDate(
  client: JiraClient,
  projectKey: string,
  window: TimeWindow,
  progress: ProgressSink | undefined,
): Promise<string[]> {
  const conds: string[] = [`project = "${projectKey}"`];
  if (window.from) conds.push(`worklogDate >= "${window.from.replace('T', ' ').slice(0, 16)}"`);
  if (window.to) conds.push(`worklogDate <= "${window.to.replace('T', ' ').slice(0, 16)}"`);
  const jql = `${conds.join(' AND ')} ORDER BY updated ASC`;
  const ids: string[] = [];
  const progressId = `jira-worklogs-harvest:${projectKey}`;

  await withProgress(
    progress,
    progressId,
    0,
    `Jira worklog-issue harvest ${projectKey}`,
    async (tick, note) => {
      let nextPageToken: string | undefined;
      let pageNum = 0;
      while (true) {
        const body: Record<string, unknown> = { jql, fields: ['updated'], maxResults: 1000 };
        if (nextPageToken) body.nextPageToken = nextPageToken;
        const resp = await client.request<SearchJqlResp>('/search/jql', {
          method: 'POST',
          body,
        });
        pageNum += 1;
        note(`page ${pageNum} (${resp.issues?.length ?? 0} issues with worklogs)`);
        for (const issue of resp.issues ?? []) {
          ids.push(issue.id);
          tick();
        }
        if (!resp.nextPageToken) break;
        nextPageToken = resp.nextPageToken;
      }
    },
  );
  return ids;
}

/**
 * Ensure every issue ID has a row in `jira_issues`. Missing IDs are hydrated
 * via the shared `hydrateIssues` helper so the FK from `jira_worklogs` is
 * satisfied before we insert.
 */
async function ensureIssuesHydrated(
  client: JiraClient,
  db: Db,
  issueIds: string[],
  projectKey: string,
  projectId: string,
  progress?: ProgressSink,
): Promise<void> {
  if (issueIds.length === 0) return;
  const present = await db
    .select({ id: jiraIssues.id })
    .from(jiraIssues)
    .where(inArray(jiraIssues.id, issueIds));
  const known = new Set(present.map((r) => r.id));
  const missing = issueIds.filter((id) => !known.has(id));
  if (missing.length === 0) return;

  const [sp, spr] = await Promise.all([resolveStoryPointsFieldId(db), resolveSprintFieldId(db)]);
  const projectMap = new Map<string, string>([[projectKey, projectId]]);
  await hydrateIssues(
    client,
    db,
    missing,
    { storyPoints: sp, sprint: spr },
    projectMap,
    progress,
    projectKey,
  );
}

/**
 * Fetch all worklogs for one issue, paginating until `total` is reached.
 * Uses GET /issue/{id}/worklog with `startAt` / `maxResults`.
 */
async function fetchIssueWorklogs(
  client: JiraClient,
  issueId: string,
  window: TimeWindow,
): Promise<WorklogObj[]> {
  const out: WorklogObj[] = [];
  const startedAfterMs = window.from ? Date.parse(window.from) : undefined;
  const startedBeforeMs = window.to ? Date.parse(window.to) : undefined;
  let startAt = 0;
  while (true) {
    const query: Record<string, string | number | undefined> = {
      startAt,
      maxResults: 5000,
    };
    if (startedAfterMs !== undefined) query.startedAfter = startedAfterMs;
    if (startedBeforeMs !== undefined) query.startedBefore = startedBeforeMs;
    const resp = await client.request<IssueWorklogResp>(`/issue/${issueId}/worklog`, { query });
    out.push(...resp.worklogs);
    const fetched = startAt + resp.worklogs.length;
    if (fetched >= resp.total || resp.worklogs.length === 0) break;
    startAt = fetched;
  }
  return out;
}

export interface IngestWorklogsForProjectOpts {
  projectKey: string;
  projectId: string;
  window: TimeWindow;
  progress?: ProgressSink;
}

/**
 * Per-project worklog sync. Replaces the old instance-wide /worklog/updated
 * strategy, which silently dropped worklogs on parent issues missing from
 * the local DB and also missed historical worklogs whose `updated` timestamp
 * predated the window. This implementation is scoped to a single project,
 * auto-hydrates missing parents, and respects the window's upper bound.
 */
export async function ingestWorklogsForProject(
  client: JiraClient,
  db: Db,
  opts: IngestWorklogsForProjectOpts,
): Promise<number> {
  const { projectKey, projectId, window, progress } = opts;
  const issueIds = await harvestIssueIdsByWorklogDate(client, projectKey, window, progress);
  if (issueIds.length === 0) return 0;

  await ensureIssuesHydrated(client, db, issueIds, projectKey, projectId, progress);

  let total = 0;
  const progressId = `jira-worklogs:${projectKey}`;
  await withProgress(
    progress,
    progressId,
    issueIds.length,
    `Jira worklogs ${projectKey}`,
    async (tick, note) => {
      for (const issueId of issueIds) {
        note(`fetching worklogs for ${issueId}`);
        const worklogs = await fetchIssueWorklogs(client, issueId, window);
        for (const w of worklogs) {
          const createdIso = toUtcIso(w.created);
          const updatedIso = toUtcIsoOrNull(w.updated);
          const startedIso = toUtcIsoOrNull(w.started);
          // Enforce upper bound client-side — Jira's startedBefore is a hint,
          // and we want the same invariant as every other windowed ingest.
          if (!withinWindow(startedIso ?? createdIso, window)) continue;
          await db
            .insert(jiraWorklogs)
            .values({
              id: w.id,
              issueId: w.issueId,
              authorAccountId: w.author?.accountId ?? null,
              created: createdIso,
              updated: updatedIso,
              started: startedIso,
              timeSpentSeconds: w.timeSpentSeconds ?? null,
              rawJson: JSON.stringify(w),
            })
            .onConflictDoUpdate({
              target: jiraWorklogs.id,
              set: {
                updated: updatedIso,
                started: startedIso,
                timeSpentSeconds: w.timeSpentSeconds ?? null,
                rawJson: JSON.stringify(w),
              },
            });
          total += 1;
        }
        tick();
      }
    },
  );
  return total;
}

/**
 * Delete worklogs the Jira server reports as deleted since `since`. Worklog
 * deletions are still instance-wide — the endpoint has no project filter —
 * but a DELETE by ID is safe regardless of whether we have the parent issue.
 */
export async function ingestWorklogsDeleted(
  client: JiraClient,
  db: Db,
  since: Date,
): Promise<number> {
  const sinceMs = since.getTime();
  const deletedIds: number[] = [];
  let pageSince = sinceMs;
  while (true) {
    const resp = await client.request<DeletedResp>('/worklog/deleted', {
      query: { since: pageSince },
    });
    for (const v of resp.values) deletedIds.push(v.worklogId);
    if (resp.lastPage || resp.values.length === 0) break;
    if (!resp.nextPage) break;
    const u = new URL(resp.nextPage);
    const ns = u.searchParams.get('since');
    if (!ns) break;
    pageSince = Number(ns);
  }
  if (deletedIds.length === 0) return 0;
  const idsAsStrings = deletedIds.map(String);
  await db.delete(jiraWorklogs).where(inArray(jiraWorklogs.id, idsAsStrings));
  return deletedIds.length;
}

// Re-exported to keep `effectiveFrom` live for the sync orchestrator.
export { effectiveFrom };
