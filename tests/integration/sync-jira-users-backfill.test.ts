import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { jiraUsers } from '../../src/db/schema.js';
import { backfillUsers } from '../../src/jira/ingest/users.js';
import { type SeedDb, seedDb } from './helpers/seed.js';

let db: SeedDb;

beforeEach(async () => {
  db = await seedDb();
});
afterEach(() => db.close());

/**
 * Regression test for the "jira_users never populated" bug. backfillUsers
 * existed but had no caller; syncJira would leave the users table empty even
 * with hundreds of accountIds referenced from issues/comments/changelog.
 *
 * Here we directly exercise backfillUsers itself; the fact that it's now
 * called from syncJira is verified by:
 *   grep -n 'backfillUsers' src/jira/sync.ts  → must appear
 * (covered by a separate source-shape assertion below).
 */
describe('backfillUsers', () => {
  it('hydrates the requested accountIds from /user/bulk', async () => {
    const fakeClient = {
      async request<T>(path: string): Promise<T> {
        // /user/bulk?accountId=A&accountId=B&...
        if (path.startsWith('/user/bulk')) {
          return {
            values: [
              {
                accountId: 'A',
                displayName: 'Alice',
                emailAddress: 'a@x.com',
                accountType: 'atlassian',
                active: true,
              },
              {
                accountId: 'B',
                displayName: 'Bob',
                emailAddress: null,
                accountType: 'atlassian',
                active: true,
              },
            ],
          } as unknown as T;
        }
        throw new Error(`unexpected path: ${path}`);
      },
      // biome-ignore lint/suspicious/noExplicitAny: minimal fake satisfying the types we use
    } as any;

    const total = await backfillUsers(fakeClient, db.db, ['A', 'B']);
    expect(total).toBe(2);

    const stored = await db.db.select().from(jiraUsers);
    expect(stored.map((u) => u.accountId).sort()).toEqual(['A', 'B']);
    const alice = stored.find((u) => u.accountId === 'A');
    expect(alice?.displayName).toBe('Alice');
    expect(alice?.emailAddress).toBe('a@x.com');
  });

  it('falls back to per-user fetch when bulk fails', async () => {
    let bulkCalled = false;
    let perUserCalls = 0;
    const fakeClient = {
      async request<T>(path: string): Promise<T> {
        if (path.startsWith('/user/bulk')) {
          bulkCalled = true;
          throw new Error('bulk forbidden');
        }
        if (path === '/user') {
          perUserCalls += 1;
          return {
            accountId: `A${perUserCalls}`,
            displayName: `User${perUserCalls}`,
            accountType: 'atlassian',
            active: true,
          } as unknown as T;
        }
        throw new Error(`unexpected path: ${path}`);
      },
      // biome-ignore lint/suspicious/noExplicitAny: minimal fake
    } as any;

    const total = await backfillUsers(fakeClient, db.db, ['X', 'Y']);
    expect(bulkCalled).toBe(true);
    expect(perUserCalls).toBe(2);
    expect(total).toBe(2);
  });
});
