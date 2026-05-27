import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { ghPullRequests, ghRepositories } from '../db/schema.js';
import { computeDora } from './dora.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-dora-'));
  const path = join(dir, 't.db');
  await runMigrations(path);
  h = await openDatabase(path);
});
afterEach(() => h.close());

const baseScope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-01-01T00:00:00.000Z',
  to: '2026-12-31T00:00:00.000Z',
  ...overrides,
});

async function seedTwoReposWithDefaultBranchMerges(): Promise<void> {
  await h.db.insert(ghRepositories).values([
    { id: 1, fullName: 'org/repo-a', ownerLogin: 'org', defaultBranch: 'main', rawJson: '{}' },
    { id: 2, fullName: 'org/repo-b', ownerLogin: 'org', defaultBranch: 'preprod', rawJson: '{}' },
  ]);
  await h.db.insert(ghPullRequests).values([
    {
      id: 100,
      repoId: 1,
      number: 1,
      state: 'closed',
      merged: true,
      mergedAt: '2026-04-15T10:00:00.000Z',
      createdAt: '2026-04-15T08:00:00.000Z',
      updatedAt: '2026-04-15T10:00:00.000Z',
      title: 'A1',
      baseRef: 'main',
      mergeCommitSha: 'sha-a1',
      headSha: 'sha-a1-head',
      rawJson: '{}',
    },
    {
      id: 101,
      repoId: 1,
      number: 2,
      state: 'closed',
      merged: true,
      mergedAt: '2026-04-16T10:00:00.000Z',
      createdAt: '2026-04-16T08:00:00.000Z',
      updatedAt: '2026-04-16T10:00:00.000Z',
      title: 'A2',
      baseRef: 'main',
      mergeCommitSha: 'sha-a2',
      headSha: 'sha-a2-head',
      rawJson: '{}',
    },
    {
      id: 200,
      repoId: 2,
      number: 1,
      state: 'closed',
      merged: true,
      mergedAt: '2026-04-15T10:00:00.000Z',
      createdAt: '2026-04-15T08:00:00.000Z',
      updatedAt: '2026-04-15T10:00:00.000Z',
      title: 'B1',
      baseRef: 'preprod',
      mergeCommitSha: 'sha-b1',
      headSha: 'sha-b1-head',
      rawJson: '{}',
    },
  ]);
}

describe('computeDora — repo fallback', () => {
  it('when scope.repos is unset, iterates all synced repos (default-branch-merges strategy)', async () => {
    await seedTwoReposWithDefaultBranchMerges();
    const r = await computeDora(h.db, baseScope());
    expect(r.perRepo).toHaveLength(2);
    expect(r.aggregate.df.totalDeploys).toBe(3);
    const perRepoNames = r.perRepo.map((p) => p.repo).sort();
    expect(perRepoNames).toEqual(['org/repo-a', 'org/repo-b']);
  });

  it('when scope.repos is set, iterates only the specified subset', async () => {
    await seedTwoReposWithDefaultBranchMerges();
    const r = await computeDora(h.db, baseScope({ repos: ['org/repo-a'] }));
    expect(r.perRepo).toHaveLength(1);
    expect(r.perRepo[0]?.repo).toBe('org/repo-a');
    expect(r.aggregate.df.totalDeploys).toBe(2);
  });

  it('when no repos are synced and scope.repos is unset, returns empty without throwing', async () => {
    const r = await computeDora(h.db, baseScope());
    expect(r.perRepo).toHaveLength(0);
    expect(r.aggregate.df.totalDeploys).toBe(0);
  });
});
