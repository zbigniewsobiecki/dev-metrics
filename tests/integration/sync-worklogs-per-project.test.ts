import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { jiraIssues, jiraWorklogs } from '../../src/db/schema.js';
import { ingestWorklogsForProject } from '../../src/jira/ingest/worklogs.js';
import { makeWindow } from '../../src/util/window.js';
import { type SeedDb, seedDb } from './helpers/seed.js';

let db: SeedDb;

beforeEach(async () => {
  db = await seedDb();
  await db.seedJiraProject({ id: 'P1', key: 'ACME' });
  // One issue is already local (recently updated), one is missing (updated outside --from window).
  await db.seedJiraIssue({
    id: 'I1',
    key: 'ACME-1',
    projectId: 'P1',
    updated: '2026-03-01T10:00:00.000Z',
  });
});
afterEach(() => db.close());

/**
 * Fixture builder: records call counts per endpoint and returns a stub JiraClient.
 */
function makeFakeClient(handlers: Record<string, (opts: Record<string, unknown>) => unknown>) {
  const calls: Record<string, number> = {};
  return {
    calls,
    client: {
      async request<T>(path: string, opts: Record<string, unknown> = {}): Promise<T> {
        // Per-issue worklog path has a variable segment; match by prefix.
        const matchKey =
          path.startsWith('/issue/') && path.endsWith('/worklog')
            ? '/issue/:id/worklog'
            : path === '/issue/bulkfetch'
              ? '/issue/bulkfetch'
              : path;
        calls[matchKey] = (calls[matchKey] ?? 0) + 1;
        const h = handlers[matchKey];
        if (!h) throw new Error(`unexpected path: ${path}`);
        return h({ path, ...opts }) as T;
      },
      // biome-ignore lint/suspicious/noExplicitAny: minimal fake
    } as any,
  };
}

describe('ingestWorklogsForProject', () => {
  it('happy path: harvests via JQL, fetches per-issue worklogs, persists them', async () => {
    const { client } = makeFakeClient({
      '/search/jql': () => ({
        issues: [{ id: 'I1', key: 'ACME-1', fields: {} }],
      }),
      '/issue/:id/worklog': () => ({
        startAt: 0,
        maxResults: 5000,
        total: 1,
        worklogs: [
          {
            id: 'w1',
            issueId: 'I1',
            author: { accountId: 'acct-1' },
            created: '2026-02-10T10:00:00.000Z',
            updated: '2026-02-10T10:00:00.000Z',
            started: '2026-02-10T10:00:00.000Z',
            timeSpentSeconds: 3600,
          },
        ],
      }),
    });

    const count = await ingestWorklogsForProject(client, db.db, {
      projectKey: 'ACME',
      projectId: 'P1',
      window: makeWindow({ from: '2026-01-01T00:00:00.000Z' }),
    });

    expect(count).toBe(1);
    const rows = await db.db.select().from(jiraWorklogs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'w1',
      issueId: 'I1',
      authorAccountId: 'acct-1',
      timeSpentSeconds: 3600,
    });
  });

  it('auto-hydrates missing parent issues before inserting worklogs', async () => {
    const { client, calls } = makeFakeClient({
      '/search/jql': () => ({
        issues: [
          { id: 'I1', key: 'ACME-1', fields: {} },
          { id: 'I999', key: 'ACME-999', fields: {} }, // not in local DB
        ],
      }),
      '/issue/bulkfetch': () => ({
        issues: [
          {
            id: 'I999',
            key: 'ACME-999',
            fields: {
              project: { id: 'P1', key: 'ACME' },
              created: '2025-11-01T10:00:00.000Z',
              updated: '2025-11-01T10:00:00.000Z',
              status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
            },
          },
        ],
      }),
      '/issue/:id/worklog': ({ path }) => ({
        startAt: 0,
        maxResults: 5000,
        total: 1,
        worklogs: [
          {
            id: `w-${String(path).split('/')[2]}`,
            issueId: String(path).split('/')[2],
            created: '2026-02-10T10:00:00.000Z',
            started: '2026-02-10T10:00:00.000Z',
            timeSpentSeconds: 1800,
          },
        ],
      }),
    });

    const count = await ingestWorklogsForProject(client, db.db, {
      projectKey: 'ACME',
      projectId: 'P1',
      window: makeWindow({ from: '2026-01-01T00:00:00.000Z' }),
    });

    expect(count).toBe(2);
    expect(calls['/issue/bulkfetch']).toBe(1);
    const hydrated = await db.db.select().from(jiraIssues).where(eq(jiraIssues.id, 'I999'));
    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]?.key).toBe('ACME-999');
    const wrows = await db.db.select().from(jiraWorklogs);
    expect(wrows.map((r) => r.id).sort()).toEqual(['w-I1', 'w-I999']);
  });

  it('paginates /issue/{id}/worklog until all pages are drained', async () => {
    let page = 0;
    const { client } = makeFakeClient({
      '/search/jql': () => ({ issues: [{ id: 'I1', key: 'ACME-1', fields: {} }] }),
      '/issue/:id/worklog': () => {
        page += 1;
        if (page === 1) {
          return {
            startAt: 0,
            maxResults: 2,
            total: 3,
            worklogs: [
              {
                id: 'w1',
                issueId: 'I1',
                created: '2026-02-10T10:00:00.000Z',
                started: '2026-02-10T10:00:00.000Z',
              },
              {
                id: 'w2',
                issueId: 'I1',
                created: '2026-02-11T10:00:00.000Z',
                started: '2026-02-11T10:00:00.000Z',
              },
            ],
          };
        }
        return {
          startAt: 2,
          maxResults: 2,
          total: 3,
          worklogs: [
            {
              id: 'w3',
              issueId: 'I1',
              created: '2026-02-12T10:00:00.000Z',
              started: '2026-02-12T10:00:00.000Z',
            },
          ],
        };
      },
    });

    const count = await ingestWorklogsForProject(client, db.db, {
      projectKey: 'ACME',
      projectId: 'P1',
      window: makeWindow({ from: '2026-01-01T00:00:00.000Z' }),
    });

    expect(count).toBe(3);
    expect(page).toBe(2);
  });

  it('respects window.to by filtering worklogs whose started is after the upper bound', async () => {
    const { client } = makeFakeClient({
      '/search/jql': () => ({ issues: [{ id: 'I1', key: 'ACME-1', fields: {} }] }),
      '/issue/:id/worklog': () => ({
        startAt: 0,
        maxResults: 5000,
        total: 2,
        worklogs: [
          {
            id: 'w-in',
            issueId: 'I1',
            created: '2026-02-10T10:00:00.000Z',
            started: '2026-02-10T10:00:00.000Z',
          },
          {
            id: 'w-out',
            issueId: 'I1',
            created: '2026-05-10T10:00:00.000Z',
            started: '2026-05-10T10:00:00.000Z',
          },
        ],
      }),
    });

    const count = await ingestWorklogsForProject(client, db.db, {
      projectKey: 'ACME',
      projectId: 'P1',
      window: makeWindow({ from: '2026-01-01T00:00:00.000Z', to: '2026-04-30T23:59:59.999Z' }),
    });

    expect(count).toBe(1);
    const rows = await db.db.select({ id: jiraWorklogs.id }).from(jiraWorklogs);
    expect(rows.map((r) => r.id)).toEqual(['w-in']);
  });

  it('is idempotent: a second run does not create duplicates', async () => {
    const handlers = {
      '/search/jql': () => ({ issues: [{ id: 'I1', key: 'ACME-1', fields: {} }] }),
      '/issue/:id/worklog': () => ({
        startAt: 0,
        maxResults: 5000,
        total: 1,
        worklogs: [
          {
            id: 'w1',
            issueId: 'I1',
            created: '2026-02-10T10:00:00.000Z',
            started: '2026-02-10T10:00:00.000Z',
            timeSpentSeconds: 3600,
          },
        ],
      }),
    };
    const fc1 = makeFakeClient(handlers);
    await ingestWorklogsForProject(fc1.client, db.db, {
      projectKey: 'ACME',
      projectId: 'P1',
      window: makeWindow({ from: '2026-01-01T00:00:00.000Z' }),
    });
    const fc2 = makeFakeClient(handlers);
    await ingestWorklogsForProject(fc2.client, db.db, {
      projectKey: 'ACME',
      projectId: 'P1',
      window: makeWindow({ from: '2026-01-01T00:00:00.000Z' }),
    });

    const rows = await db.db.select().from(jiraWorklogs);
    expect(rows).toHaveLength(1);
  });
});
