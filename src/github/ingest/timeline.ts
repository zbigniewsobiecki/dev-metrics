import { createHash } from 'node:crypto';
import type { Db } from '../../db/client.js';
import { ghTimelineEvents } from '../../db/schema.js';
import type { GitHubOctokit } from '../client.js';
import { upsertUser } from './users.js';

interface TimelineOptions {
  owner: string;
  repo: string;
  repoId: number;
  issueOrPrId: number;
  number: number;
}

interface TimelineEvent {
  id?: number;
  event?: string;
  actor?: unknown;
  created_at?: string;
  commit_id?: string;
  [key: string]: unknown;
}

function externalIdFor(e: TimelineEvent): string {
  if (typeof e.id === 'number') return String(e.id);
  // Many event types have no stable id; hash event+created_at+commit_id
  const h = createHash('sha1');
  h.update(String(e.event ?? ''));
  h.update('|');
  h.update(String(e.created_at ?? ''));
  h.update('|');
  h.update(String(e.commit_id ?? ''));
  h.update('|');
  h.update(JSON.stringify((e.actor as { id?: number } | null)?.id ?? ''));
  return h.digest('hex');
}

export async function ingestTimeline(
  client: GitHubOctokit,
  db: Db,
  opts: TimelineOptions,
): Promise<number> {
  let count = 0;
  const it = client.paginate.iterator(client.rest.issues.listEventsForTimeline, {
    owner: opts.owner,
    repo: opts.repo,
    issue_number: opts.number,
    per_page: 100,
  });
  for await (const page of it) {
    for (const raw of page.data) {
      const e = raw as TimelineEvent;
      const actorId = await upsertUser(db, e.actor as Parameters<typeof upsertUser>[1]);
      const externalId = externalIdFor(e);
      await db
        .insert(ghTimelineEvents)
        .values({
          issueOrPrId: opts.issueOrPrId,
          repoId: opts.repoId,
          event: e.event ?? 'unknown',
          actorUserId: actorId,
          createdAt: e.created_at ?? null,
          commitSha: e.commit_id ?? null,
          externalId,
          rawJson: JSON.stringify(e),
        })
        .onConflictDoNothing({
          target: [
            ghTimelineEvents.issueOrPrId,
            ghTimelineEvents.event,
            ghTimelineEvents.externalId,
          ],
        });
      count += 1;
    }
  }
  return count;
}
