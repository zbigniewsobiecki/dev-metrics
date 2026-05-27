import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { ghRepositories, jiraIssuePrLinks, jiraProjects } from '../../db/schema.js';
import type { GitHubOctokit } from '../client.js';
import { ingestPullRequests } from './pull-requests.js';

function stubClient(prs: Array<Record<string, unknown>>): GitHubOctokit {
  return {
    paginate: {
      iterator: () => {
        let done = false;
        return {
          async *[Symbol.asyncIterator]() {
            if (!done) {
              yield { data: prs };
              done = true;
            }
          },
        };
      },
    },
    rest: {
      pulls: {
        list: {},
        get: async () => ({ data: { additions: 0, deletions: 0, changed_files: 0, commits: 0 } }),
      },
    },
  } as unknown as GitHubOctokit;
}

function prFixture(overrides: Partial<Record<string, unknown>>): Record<string, unknown> {
  return {
    id: 100,
    number: 42,
    state: 'closed',
    draft: false,
    merged_at: '2026-04-10T13:00:00Z',
    closed_at: '2026-04-10T13:00:00Z',
    created_at: '2026-04-10T12:00:00Z',
    updated_at: '2026-04-10T13:00:00Z',
    title: 'Some PR',
    body: null,
    base: { ref: 'main', sha: 'base-sha' },
    head: { ref: 'feature/foo', sha: 'head-sha' },
    merge_commit_sha: null,
    author_association: 'MEMBER',
    auto_merge: null,
    labels: [],
    assignees: [],
    requested_reviewers: [],
    requested_teams: [],
    user: { id: 1, login: 'alice', type: 'User' },
    ...overrides,
  };
}

describe('ingestPullRequests — link extraction', () => {
  let h: DatabaseHandle;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dev-metrics-prs-'));
    const path = join(dir, 't.db');
    await runMigrations(path);
    h = await openDatabase(path);
    await h.db.insert(ghRepositories).values({
      id: 10,
      fullName: 'acme/core',
      ownerLogin: 'acme',
      defaultBranch: 'main',
      rawJson: '{}',
    });
    await h.db.insert(jiraProjects).values({
      id: 'p1',
      key: 'ACME',
      name: 'Acme',
      rawJson: '{}',
    });
  });

  it('extracts and persists links after PR upsert (branch + title)', async () => {
    const client = stubClient([
      prFixture({
        id: 1001,
        head: { ref: 'feat/ACME-1-setup', sha: 'h' },
        title: '[ACME-2] something',
      }),
    ]);
    await ingestPullRequests(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist: new Set(['ACME']),
    });
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 1001));
    const byKey = new Map(rows.map((r) => [r.issueKey, r]));
    expect(byKey.has('ACME-1')).toBe(true);
    expect(byKey.has('ACME-2')).toBe(true);
    // Primary: branch wins over title.
    const primary = rows.find((r) => r.isPrimary);
    expect(primary?.issueKey).toBe('ACME-1');
  });

  it('ignores tokens outside allowlist', async () => {
    const client = stubClient([
      prFixture({ id: 1002, head: { ref: 'chore/UTF-8-fix', sha: 'h' }, title: 'chore: update' }),
    ]);
    await ingestPullRequests(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist: new Set(['ACME']),
    });
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 1002));
    expect(rows).toHaveLength(0);
  });

  it('re-ingesting same PR is idempotent', async () => {
    const pr = prFixture({
      id: 1003,
      head: { ref: 'feat/ACME-3-x', sha: 'h' },
      title: 'feat(ACME-3): x',
    });
    await ingestPullRequests(stubClient([pr]), h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist: new Set(['ACME']),
    });
    await ingestPullRequests(stubClient([pr]), h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist: new Set(['ACME']),
    });
    const rows = await h.db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, 1003));
    expect(rows).toHaveLength(2); // branch + title, both for ACME-3
    const primaries = rows.filter((r) => r.isPrimary);
    expect(primaries).toHaveLength(1);
  });

  it('rejects keys inside PR body code fences', async () => {
    const client = stubClient([
      prFixture({
        id: 1004,
        body: 'Context\n```\nACME-9 in code\n```\nNothing outside.',
      }),
    ]);
    await ingestPullRequests(client, h.db, {
      owner: 'acme',
      repo: 'core',
      repoId: 10,
      window: { from: '2026-04-01T00:00:00Z', to: '2026-05-01T00:00:00Z', fullResync: false },
      allowlist: new Set(['ACME']),
    });
    const rows = await h.db
      .select()
      .from(jiraIssuePrLinks)
      .where(and(eq(jiraIssuePrLinks.prId, 1004)));
    expect(rows).toHaveLength(0);
  });
});
