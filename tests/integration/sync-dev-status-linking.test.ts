import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import {
  ghCommits,
  ghPullRequests,
  ghRepositories,
  jiraIssueCommitLinks,
  jiraIssuePrLinks,
  jiraIssues,
  jiraProjects,
} from '../../src/db/schema.js';
import type { JiraClient } from '../../src/jira/client.js';
import { ingestDevStatusLinks } from '../../src/jira/ingest/dev-status.js';

function fakeClient(payload: {
  branches?: Array<{ name: string; sha: string }>;
  prs?: Array<{ id: string; url: string }>;
}): JiraClient {
  return {
    requestDevStatus: async <T>(_path: string, opts: { query?: Record<string, unknown> }) => {
      if (opts.query?.dataType === 'branch') {
        return {
          detail: [
            {
              branches: (payload.branches ?? []).map((b) => ({
                name: b.name,
                lastCommit: { id: b.sha },
              })),
              pullRequests: [],
            },
          ],
        } as unknown as T;
      }
      if (opts.query?.dataType === 'pullrequest') {
        return {
          detail: [
            {
              branches: [],
              pullRequests: payload.prs ?? [],
            },
          ],
        } as unknown as T;
      }
      return null;
    },
  } as unknown as JiraClient;
}

async function seed(h: DatabaseHandle): Promise<void> {
  await h.db.insert(jiraProjects).values({
    id: 'P1',
    key: 'ACME',
    name: 'Acme',
    rawJson: '{}',
  });
  await h.db.insert(jiraIssues).values([
    {
      id: 'I1',
      key: 'ACME-1',
      projectId: 'P1',
      created: '2026-04-01T00:00:00Z',
      updated: '2026-04-10T00:00:00Z',
      rawJson: '{}',
    },
    {
      id: 'I2',
      key: 'ACME-2',
      projectId: 'P1',
      created: '2026-04-01T00:00:00Z',
      updated: '2026-04-10T00:00:00Z',
      rawJson: '{}',
    },
  ]);
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'acme/core',
    ownerLogin: 'acme',
    defaultBranch: 'main',
    rawJson: '{}',
  });
  await h.db.insert(ghCommits).values([
    { sha: 'sha_acme1_head', repoId: 1, rawJson: '{}' },
    { sha: 'sha_acme2_head', repoId: 1, rawJson: '{}' },
  ]);
  await h.db.insert(ghPullRequests).values({
    id: 99,
    repoId: 1,
    number: 7,
    state: 'closed',
    title: 't',
    createdAt: '2026-04-01T00:00:00Z',
    updatedAt: '2026-04-02T00:00:00Z',
    rawJson: '{}',
  });
}

describe('integration: dev-status corroboration', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dm-int-devstatus-'));
    const path = join(dir, 't.db');
    await runMigrations(path);
    h = await openDatabase(path);
    await seed(h);
  });

  it('healthy tenant: writes strong-tier rows for branches and PRs', async () => {
    const clientForAcme1 = fakeClient({
      branches: [{ name: 'feat/ACME-1', sha: 'sha_acme1_head' }],
      prs: [{ id: '99', url: 'https://github.com/acme/core/pull/7' }],
    });
    const win = {
      from: '2026-04-01T00:00:00Z',
      to: '2026-05-01T00:00:00Z',
      fullResync: false,
    };
    await ingestDevStatusLinks(clientForAcme1, h.db, { window: win });

    const commitRows = await h.db.select().from(jiraIssueCommitLinks);
    expect(commitRows.length).toBeGreaterThan(0);
    expect(commitRows.every((r) => r.source === 'dev_status_api')).toBe(true);
    expect(commitRows.every((r) => r.confidence === 'strong')).toBe(true);

    const prRows = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(eq(jiraIssuePrLinks.prId, 99));
    expect(prRows.length).toBeGreaterThan(0);
    expect(prRows.every((r) => r.source === 'dev_status_api')).toBe(true);
  });

  it('empty tenant: silent, no rows, no errors', async () => {
    const emptyClient = fakeClient({ branches: [], prs: [] });
    const win = {
      from: '2026-04-01T00:00:00Z',
      to: '2026-05-01T00:00:00Z',
      fullResync: false,
    };
    const result = await ingestDevStatusLinks(emptyClient, h.db, { window: win });
    expect(result.corroboratedCommits).toBe(0);
    expect(result.corroboratedPrs).toBe(0);
    const commitRows = await h.db.select().from(jiraIssueCommitLinks);
    const prRows = await h.db.select().from(jiraIssuePrLinks);
    expect(commitRows).toHaveLength(0);
    expect(prRows).toHaveLength(0);
  });

  it('idempotent across repeats', async () => {
    const c = fakeClient({ branches: [{ name: 'feat/ACME-1', sha: 'sha_acme1_head' }] });
    const win = {
      from: '2026-04-01T00:00:00Z',
      to: '2026-05-01T00:00:00Z',
      fullResync: false,
    };
    await ingestDevStatusLinks(c, h.db, { window: win });
    const rows1 = await h.db.select().from(jiraIssueCommitLinks);
    await ingestDevStatusLinks(c, h.db, { window: win });
    const rows2 = await h.db.select().from(jiraIssueCommitLinks);
    expect(rows1.length).toBe(rows2.length);
  });
});
