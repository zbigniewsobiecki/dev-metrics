import type { Db } from '../../db/client.js';
import { jiraComments } from '../../db/schema.js';
import { toUtcIso, toUtcIsoOrNull } from '../../util/dates.js';
import type { JiraClient } from '../client.js';

interface CommentsResp {
  startAt: number;
  maxResults: number;
  total: number;
  comments: Array<{
    id: string;
    author?: { accountId?: string };
    created: string;
    updated?: string;
    body?: unknown;
  }>;
}

export async function ingestCommentsForIssue(
  client: JiraClient,
  db: Db,
  issueId: string,
): Promise<number> {
  let startAt = 0;
  let total = 0;
  while (true) {
    const resp = await client.request<CommentsResp>(
      `/issue/${encodeURIComponent(issueId)}/comment`,
      { query: { startAt, maxResults: 100 } },
    );
    for (const c of resp.comments) {
      const updatedIso = toUtcIsoOrNull(c.updated);
      await db
        .insert(jiraComments)
        .values({
          id: c.id,
          issueId,
          authorAccountId: c.author?.accountId ?? null,
          created: toUtcIso(c.created),
          updated: updatedIso,
          bodyAdf: c.body ? JSON.stringify(c.body) : null,
          rawJson: JSON.stringify(c),
        })
        .onConflictDoUpdate({
          target: jiraComments.id,
          set: {
            updated: updatedIso,
            bodyAdf: c.body ? JSON.stringify(c.body) : null,
            rawJson: JSON.stringify(c),
          },
        });
      total += 1;
    }
    startAt += resp.comments.length;
    if (startAt >= resp.total || resp.comments.length === 0) break;
  }
  return total;
}
