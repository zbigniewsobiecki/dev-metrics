import type { Db } from '../../db/client.js';
import { jiraUsers } from '../../db/schema.js';
import { createChildLogger } from '../../util/logger.js';
import type { JiraClient } from '../client.js';

const log = createChildLogger({ component: 'jira-ingest-users' });

interface JiraUserObj {
  accountId: string;
  displayName?: string;
  emailAddress?: string;
  accountType?: string;
  active?: boolean;
}

export async function upsertJiraUser(db: Db, u: JiraUserObj | null | undefined): Promise<void> {
  if (!u?.accountId) return;
  await db
    .insert(jiraUsers)
    .values({
      accountId: u.accountId,
      displayName: u.displayName ?? null,
      emailAddress: u.emailAddress ?? null,
      accountType: u.accountType ?? null,
      active: u.active ?? true,
      rawJson: JSON.stringify(u),
    })
    .onConflictDoUpdate({
      target: jiraUsers.accountId,
      set: {
        displayName: u.displayName ?? null,
        emailAddress: u.emailAddress ?? null,
        accountType: u.accountType ?? null,
        active: u.active ?? true,
        rawJson: JSON.stringify(u),
      },
    });
}

export async function backfillUsers(
  client: JiraClient,
  db: Db,
  accountIds: string[],
): Promise<number> {
  let total = 0;
  for (let i = 0; i < accountIds.length; i += 90) {
    const batch = accountIds.slice(i, i + 90);
    const url = `/user/bulk?${batch.map((a) => `accountId=${encodeURIComponent(a)}`).join('&')}`;
    try {
      const resp = await client.request<{ values: JiraUserObj[] }>(url);
      for (const u of resp.values ?? []) {
        await upsertJiraUser(db, u);
        total += 1;
      }
    } catch (err) {
      log.debug(
        { err, batchSize: batch.length },
        'bulk user fetch failed; falling back to per-user',
      );
      for (const a of batch) {
        try {
          const u = await client.request<JiraUserObj>('/user', { query: { accountId: a } });
          await upsertJiraUser(db, u);
          total += 1;
        } catch (perUserErr) {
          log.debug({ err: perUserErr, accountId: a }, 'per-user fetch failed');
        }
      }
    }
  }
  return total;
}
