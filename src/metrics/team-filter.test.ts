import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { ghPullRequests, ghRepositories, teamMembers, teams, users } from '../db/schema.js';
import { computeDora } from './dora.js';
import { computePrCycle } from './pr-cycle.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-team-filter-'));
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

async function seedRepoWithMergedPrs(): Promise<void> {
  await h.db.insert(users).values([
    { id: 1, login: 'alice', rawJson: '{}' },
    { id: 2, login: 'bob', rawJson: '{}' },
  ]);
  await h.db.insert(ghRepositories).values({
    id: 1,
    fullName: 'org/repo',
    ownerLogin: 'org',
    defaultBranch: 'main',
    rawJson: '{}',
  });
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
      userId: 1, // alice
      title: 'PR by alice',
      headSha: 'sha1',
      rawJson: '{}',
    },
    {
      id: 101,
      repoId: 1,
      number: 2,
      state: 'closed',
      merged: true,
      mergedAt: '2026-04-15T11:00:00.000Z',
      createdAt: '2026-04-15T09:00:00.000Z',
      updatedAt: '2026-04-15T11:00:00.000Z',
      userId: 2, // bob
      title: 'PR by bob',
      headSha: 'sha2',
      rawJson: '{}',
    },
  ]);
  await h.db.insert(teams).values({ id: 5, name: 'platform', timezone: 'Etc/UTC' });
  await h.db.insert(teamMembers).values({ teamId: 5, userId: 1 }); // only alice
}

describe('team filter — pr-cycle', () => {
  it('without team scope, includes all merged PRs', async () => {
    await seedRepoWithMergedPrs();
    const r = await computePrCycle(h.db, baseScope({ repos: ['org/repo'] }));
    expect(r.n).toBe(2);
  });

  it('with team scope, includes only PRs by team members', async () => {
    await seedRepoWithMergedPrs();
    const r = await computePrCycle(h.db, baseScope({ repos: ['org/repo'], team: 'platform' }));
    expect(r.n).toBe(1);
  });

  it('with team scope but no resolvable members, returns empty', async () => {
    await seedRepoWithMergedPrs();
    // team exists but has no members → MetricScope.team set, but resolver returns 0 ids
    await h.db.insert(teams).values({ id: 6, name: 'empty-team', timezone: 'Etc/UTC' });
    const r = await computePrCycle(h.db, baseScope({ repos: ['org/repo'], team: 'empty-team' }));
    expect(r.n).toBe(0);
  });

  it('with unknown team name, returns empty (filter matches nothing — not silently disabled)', async () => {
    await seedRepoWithMergedPrs();
    const r = await computePrCycle(h.db, baseScope({ repos: ['org/repo'], team: 'nonexistent' }));
    expect(r.n).toBe(0);
  });
});

describe('team filter — dora', () => {
  it('with team scope, returns prereq:false on every per-repo entry', async () => {
    await seedRepoWithMergedPrs();
    const r = await computeDora(h.db, baseScope({ repos: ['org/repo'], team: 'platform' }));
    expect(r.perRepo).toHaveLength(1);
    expect(r.perRepo[0]?.prereq.ok).toBe(false);
    expect(r.perRepo[0]?.prereq.reason).toMatch(/repo-level/i);
    expect(r.aggregate.df.totalDeploys).toBe(0);
  });
});
