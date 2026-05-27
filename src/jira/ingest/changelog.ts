import type { Db } from '../../db/client.js';
import { jiraIssueChangelog } from '../../db/schema.js';
import { toUtcIso } from '../../util/dates.js';
import { type ProgressSink, withProgress } from '../../util/progress.js';
import type { JiraClient } from '../client.js';

interface BulkChangelogResp {
  issueChangeLogs?: Array<{
    issueId: string;
    changeHistories: Array<{
      id: string;
      author?: { accountId?: string };
      // Atlassian's bulk endpoint returns `created` as a number (epoch ms), unlike
      // most other Jira fields which return ISO strings. We accept both shapes
      // and normalize via toUtcIso() at write time.
      created: string | number;
      items?: Array<Record<string, unknown>>;
    }>;
  }>;
  nextPageToken?: string;
}

export async function ingestChangelogBulk(
  client: JiraClient,
  db: Db,
  issueIds: string[],
  fieldIds?: string[],
  progress?: ProgressSink,
  projectKey?: string,
): Promise<number> {
  let total = 0;
  const progressId = `jira-changelog:${projectKey ?? 'all'}`;
  await withProgress(
    progress,
    progressId,
    issueIds.length,
    `Jira changelog ${projectKey ?? ''}`,
    async (tick, note) => {
      for (let i = 0; i < issueIds.length; i += 1000) {
        const batch = issueIds.slice(i, i + 1000);
        note(
          `batch ${Math.floor(i / 1000) + 1}/${Math.ceil(issueIds.length / 1000)} (${batch.length} issues)`,
        );
        let nextPageToken: string | undefined;
        while (true) {
          const body: Record<string, unknown> = { issueIdsOrKeys: batch };
          if (fieldIds?.length) body.fieldIds = fieldIds;
          if (nextPageToken) body.nextPageToken = nextPageToken;
          const resp = await client.request<BulkChangelogResp>('/changelog/bulkfetch', {
            method: 'POST',
            body,
          });
          for (const entry of resp.issueChangeLogs ?? []) {
            for (const h of entry.changeHistories) {
              await db
                .insert(jiraIssueChangelog)
                .values({
                  id: h.id,
                  issueId: entry.issueId,
                  authorAccountId: h.author?.accountId ?? null,
                  created: toUtcIso(h.created),
                  itemsJson: JSON.stringify(h.items ?? []),
                  rawJson: JSON.stringify(h),
                })
                .onConflictDoNothing();
              total += 1;
            }
            tick();
          }
          if (!resp.nextPageToken) break;
          nextPageToken = resp.nextPageToken;
        }
      }
    },
  );
  return total;
}
