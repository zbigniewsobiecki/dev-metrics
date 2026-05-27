import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import {
  ghCommits,
  ghPullRequests,
  ghRepositories,
  jiraIssueCommitLinks,
  jiraIssuePrLinks,
  jiraIssues,
  jiraProjects,
} from '../../db/schema.js';
import type { JiraClient } from '../client.js';
import { ingestDevStatusLinks } from './dev-status.js';

interface FakeResponse {
  detail?: Array<{
    branches?: Array<{ name?: string; lastCommit?: { id?: string } }>;
    pullRequests?: Array<{ id?: string; url?: string }>;
  }>;
}

function fakeClient(
  handler: (path: string, opts: { query?: Record<string, unknown> }) => FakeResponse | null,
): JiraClient {
  return {
    requestDevStatus: async <T>(path: string, opts: { query?: Record<string, unknown> }) => {
      return handler(path, opts) as T | null;
    },
  } as unknown as JiraClient;
}

async function seedBase(h: DatabaseHandle): Promise<void> {
  await h.db.insert(jiraProjects).values({
    id: 'P1',
    key: 'ACME',
    name: 'Acme',
    rawJson: '{}',
  });
  await h.db.insert(jiraIssues).values({
    id: 'I1',
    key: 'ACME-1',
    projectId: 'P1',
    created: '2026-04-01T00:00:00Z',
    updated: '2026-04-10T00:00:00Z',
    rawJson: '{}',
  });
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'acme/core',
    ownerLogin: 'acme',
    defaultBranch: 'main',
    rawJson: '{}',
  });
  await h.db.insert(ghCommits).values({
    sha: 'abc123def456',
    repoId: 1,
    rawJson: '{}',
  });
  await h.db.insert(ghPullRequests).values({
    id: 42,
    repoId: 1,
    number: 7,
    state: 'closed',
    title: 't',
    createdAt: '2026-04-01T00:00:00Z',
    updatedAt: '2026-04-02T00:00:00Z',
    rawJson: '{}',
  });
}

describe('ingestDevStatusLinks', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dm-devstatus-'));
    const path = join(dir, 't.db');
    await runMigrations(path);
    h = await openDatabase(path);
    await seedBase(h);
  });

  it('corroborates commits when branch.lastCommit.id matches a local commit', async () => {
    const client = fakeClient((_path, opts) => {
      if (opts.query?.dataType === 'branch') {
        return {
          detail: [
            {
              branches: [{ name: 'feat/x', lastCommit: { id: 'abc123def456' } }],
              pullRequests: [],
            },
          ],
        };
      }
      return { detail: [{ branches: [], pullRequests: [] }] };
    });
    const result = await ingestDevStatusLinks(client, h.db, {
      window: {
        from: '2026-04-01T00:00:00Z',
        to: '2026-05-01T00:00:00Z',
        fullResync: false,
      },
    });
    expect(result.corroboratedCommits).toBe(1);
    const rows = await h.db
      .select()
      .from(jiraIssueCommitLinks)
      .where(eq(jiraIssueCommitLinks.commitSha, 'abc123def456'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe('dev_status_api');
    expect(rows[0]?.confidence).toBe('strong');
    expect(rows[0]?.contextSnippet).toContain('feat/x');
  });

  it('returns zero when dev-status returns null (404)', async () => {
    const client = fakeClient(() => null);
    const result = await ingestDevStatusLinks(client, h.db, {
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
    });
    expect(result.corroboratedCommits).toBe(0);
    expect(result.corroboratedPrs).toBe(0);
    expect(result.skipped404).toBeGreaterThan(0);
  });

  it('returns zero when dev-status returns empty branches + PRs', async () => {
    const client = fakeClient(() => ({ detail: [{ branches: [], pullRequests: [] }] }));
    const result = await ingestDevStatusLinks(client, h.db, {
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
    });
    expect(result.corroboratedCommits).toBe(0);
    expect(result.corroboratedPrs).toBe(0);
  });

  it('maps PR URL to local PR id and writes PR link', async () => {
    const client = fakeClient((_path, opts) => {
      if (opts.query?.dataType === 'pullrequest') {
        return {
          detail: [
            {
              branches: [],
              pullRequests: [{ id: '42', url: 'https://github.com/acme/core/pull/7' }],
            },
          ],
        };
      }
      return { detail: [{ branches: [], pullRequests: [] }] };
    });
    const result = await ingestDevStatusLinks(client, h.db, {
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
    });
    expect(result.corroboratedPrs).toBe(1);
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 42));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe('dev_status_api');
    expect(rows[0]?.confidence).toBe('strong');
  });

  it('does not overwrite rows from other sources (local extractor rows survive)', async () => {
    // Seed an existing local-source row.
    await h.db.insert(jiraIssuePrLinks).values({
      issueKey: 'ACME-1',
      prId: 42,
      source: 'branch',
      confidence: 'strong',
      isPrimary: true,
      contextSnippet: 'feat/ACME-1',
      extractedAt: '2026-04-19T00:00:00Z',
    });
    const client = fakeClient((_path, opts) => {
      if (opts.query?.dataType === 'pullrequest') {
        return {
          detail: [
            {
              branches: [],
              pullRequests: [{ id: '42', url: 'https://github.com/acme/core/pull/7' }],
            },
          ],
        };
      }
      return { detail: [{ branches: [], pullRequests: [] }] };
    });
    await ingestDevStatusLinks(client, h.db, {
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
    });
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 42));
    // Two distinct rows: one per source.
    expect(rows).toHaveLength(2);
    const branchRow = rows.find((r) => r.source === 'branch');
    expect(branchRow?.isPrimary).toBe(true);
    expect(branchRow?.contextSnippet).toBe('feat/ACME-1');
    const devRow = rows.find((r) => r.source === 'dev_status_api');
    expect(devRow?.isPrimary).toBe(false);
  });

  it('is idempotent across repeats', async () => {
    const client = fakeClient((_path, opts) => {
      if (opts.query?.dataType === 'branch') {
        return {
          detail: [
            {
              branches: [{ name: 'feat/x', lastCommit: { id: 'abc123def456' } }],
              pullRequests: [],
            },
          ],
        };
      }
      return { detail: [{ branches: [], pullRequests: [] }] };
    });
    const win = { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false };
    await ingestDevStatusLinks(client, h.db, { window: win });
    const after1 = (await h.db.select().from(jiraIssueCommitLinks)).length;
    await ingestDevStatusLinks(client, h.db, { window: win });
    const after2 = (await h.db.select().from(jiraIssueCommitLinks)).length;
    expect(after1).toBe(after2);
  });

  it('skips PR URLs that do not map to any local PR (silent)', async () => {
    const client = fakeClient((_path, opts) => {
      if (opts.query?.dataType === 'pullrequest') {
        return {
          detail: [
            {
              branches: [],
              pullRequests: [{ id: '999', url: 'https://github.com/other/repo/pull/123' }],
            },
          ],
        };
      }
      return { detail: [{ branches: [], pullRequests: [] }] };
    });
    const result = await ingestDevStatusLinks(client, h.db, {
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
    });
    expect(result.corroboratedPrs).toBe(0);
    expect(result.skippedNoLocalTarget).toBeGreaterThan(0);
    const rows = await h.db.select().from(jiraIssuePrLinks);
    expect(rows).toHaveLength(0);
  });
});
