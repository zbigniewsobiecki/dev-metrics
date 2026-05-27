import { eq, max } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { jiraIssues } from '../../db/schema.js';
import { toUtcIso, toUtcIsoOrNull } from '../../util/dates.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import { effectiveFrom, type TimeWindow } from '../../util/window.js';
import type { JiraClient } from '../client.js';
import { resolveSprintFieldId, resolveStoryPointsFieldId } from '../custom-fields.js';
import { bumpWatermark, readWatermark } from '../watermark.js';

const EPOCH_ZERO_ISO = '1970-01-01T00:00:00.000Z';

interface SearchJqlResp {
  issues: Array<{ id: string; key: string; fields?: Record<string, unknown> }>;
  nextPageToken?: string;
}

interface BulkFetchResp {
  issues: Array<IssueDetail>;
}

interface IssueDetail {
  id: string;
  key: string;
  fields?: Record<string, unknown> & {
    project?: { id: string; key: string };
    issuetype?: { name: string };
    status?: {
      id: string;
      name: string;
      statusCategory?: { key: string };
    };
    priority?: { name: string };
    resolution?: { name: string } | null;
    reporter?: { accountId?: string };
    assignee?: { accountId?: string } | null;
    creator?: { accountId?: string };
    created?: string;
    updated?: string;
    resolutiondate?: string | null;
    duedate?: string | null;
    parent?: { key: string };
  };
}

export async function harvestIssueIds(
  client: JiraClient,
  projectKey: string,
  since: string | null,
  to: string | null = null,
  progress?: ProgressSink,
): Promise<{ ids: string[]; keys: string[] }> {
  const ids: string[] = [];
  const keys: string[] = [];
  // JQL accepts datetimes as `"YYYY-MM-DD HH:mm"` in the user's tz; we pass ISO 8601 truncated to minute.
  const conds: string[] = [`project = "${projectKey}"`];
  if (since) conds.push(`updated >= "${since.replace('T', ' ').slice(0, 16)}"`);
  if (to) conds.push(`updated <= "${to.replace('T', ' ').slice(0, 16)}"`);
  const jql = `${conds.join(' AND ')} ORDER BY updated ASC`;
  const progressId = `jira-issues-harvest:${projectKey}`;

  await withProgress(
    progress,
    progressId,
    0,
    `Jira issue-id harvest ${projectKey}`,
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
        note(`page ${pageNum} (${resp.issues?.length ?? 0} IDs)`);
        for (const issue of resp.issues ?? []) {
          ids.push(issue.id);
          keys.push(issue.key);
          tick();
        }
        if (!resp.nextPageToken) break;
        nextPageToken = resp.nextPageToken;
      }
    },
  );
  return { ids, keys };
}

export async function hydrateIssues(
  client: JiraClient,
  db: Db,
  issueIds: string[],
  customFields: { storyPoints: string | null; sprint: string | null },
  projectMap: Map<string, string>,
  progress?: ProgressSink,
  projectKey?: string,
): Promise<number> {
  let total = 0;
  const progressId = `jira-issues-hydrate:${projectKey ?? 'all'}`;
  await withProgress(
    progress,
    progressId,
    issueIds.length,
    `Jira issue hydration ${projectKey ?? ''}`,
    async (tick, note) => {
      for (let i = 0; i < issueIds.length; i += 100) {
        const batch = issueIds.slice(i, i + 100);
        note(`batch ${Math.floor(i / 100) + 1}/${Math.ceil(issueIds.length / 100)}`);
        const resp = await client.request<BulkFetchResp>('/issue/bulkfetch', {
          method: 'POST',
          body: {
            issueIdsOrKeys: batch,
            fields: ['*all'],
            expand: ['names'],
          },
        });
        for (const issue of resp.issues) {
          const f = issue.fields ?? {};
          const issueProjectKey = f.project?.key;
          if (!issueProjectKey) continue;
          const projectId = projectMap.get(issueProjectKey) ?? f.project?.id ?? null;
          if (!projectId) continue;
          const storyPoints =
            customFields.storyPoints && typeof f[customFields.storyPoints] === 'number'
              ? (f[customFields.storyPoints] as number)
              : null;
          const createdIso = f.created ? toUtcIso(f.created) : EPOCH_ZERO_ISO;
          const updatedIso = f.updated ? toUtcIso(f.updated) : EPOCH_ZERO_ISO;
          const resolutiondateIso = toUtcIsoOrNull(f.resolutiondate);
          // duedate is date-only (YYYY-MM-DD) in Jira — leave as-is, it's not used for lex compare.
          await db
            .insert(jiraIssues)
            .values({
              id: issue.id,
              key: issue.key,
              projectId,
              issuetype: f.issuetype?.name ?? null,
              statusId: f.status?.id ?? null,
              statusName: f.status?.name ?? null,
              statusCategoryKey: f.status?.statusCategory?.key ?? null,
              priority: f.priority?.name ?? null,
              resolution: f.resolution?.name ?? null,
              reporterAccountId: f.reporter?.accountId ?? null,
              assigneeAccountId: f.assignee?.accountId ?? null,
              creatorAccountId: f.creator?.accountId ?? null,
              created: createdIso,
              updated: updatedIso,
              resolutiondate: resolutiondateIso,
              duedate: f.duedate ?? null,
              parentKey: f.parent?.key ?? null,
              storyPoints,
              rawJson: JSON.stringify(issue),
            })
            .onConflictDoUpdate({
              target: jiraIssues.id,
              set: {
                issuetype: f.issuetype?.name ?? null,
                statusId: f.status?.id ?? null,
                statusName: f.status?.name ?? null,
                statusCategoryKey: f.status?.statusCategory?.key ?? null,
                priority: f.priority?.name ?? null,
                resolution: f.resolution?.name ?? null,
                assigneeAccountId: f.assignee?.accountId ?? null,
                updated: updatedIso,
                resolutiondate: resolutiondateIso,
                duedate: f.duedate ?? null,
                parentKey: f.parent?.key ?? null,
                storyPoints,
                rawJson: JSON.stringify(issue),
              },
            });
          total += 1;
          tick();
        }
      }
    },
  );
  return total;
}

export async function ingestIssuesForProject(
  client: JiraClient,
  db: Db,
  opts: {
    projectKey: string;
    projectId: string;
    window: TimeWindow;
    progress?: ProgressSink;
  },
): Promise<{ count: number; issueIds: string[]; latestUpdatedAt: string | null }> {
  const scope = opts.projectKey;
  const wmark = await readWatermark(db, 'jira_issues', scope);
  const since = effectiveFrom(opts.window, wmark);
  const { ids, keys: _keys } = await harvestIssueIds(
    client,
    opts.projectKey,
    since,
    opts.window.to,
    opts.progress,
  );
  if (ids.length === 0) {
    return { count: 0, issueIds: [], latestUpdatedAt: null };
  }
  const [sp, spr] = await Promise.all([resolveStoryPointsFieldId(db), resolveSprintFieldId(db)]);
  const projectMap = new Map<string, string>([[opts.projectKey, opts.projectId]]);
  const count = await hydrateIssues(
    client,
    db,
    ids,
    { storyPoints: sp, sprint: spr },
    projectMap,
    opts.progress,
    opts.projectKey,
  );

  // Bump watermark to the latest `updated` we saw — from the DB for simplicity.
  const [mx] = await db
    .select({ m: max(jiraIssues.updated) })
    .from(jiraIssues)
    .where(eq(jiraIssues.projectId, opts.projectId));
  const latestUpdatedAt = mx?.m ?? null;
  if (latestUpdatedAt) await bumpWatermark(db, 'jira_issues', scope, latestUpdatedAt);
  return { count, issueIds: ids, latestUpdatedAt };
}
