import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { ghPullRequests, ghRepositories } from '../db/schema.js';
import { computeBottlenecks } from './bottlenecks.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-bottlenecks-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db
    .insert(ghRepositories)
    .values({ id: 1, fullName: 'a/b', ownerLogin: 'a', defaultBranch: 'main', rawJson: '{}' });
});
afterEach(() => h.close());

const scope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-04-01T00:00:00.000Z',
  to: '2026-04-30T00:00:00.000Z',
  repos: ['a/b'],
  ...overrides,
});

async function seedOpenPr(
  id: number,
  updatedDaysAgo: number,
  draft: boolean,
  title = `PR ${id}`,
): Promise<void> {
  const updatedAt = new Date(Date.now() - updatedDaysAgo * 86400000).toISOString();
  await h.db.insert(ghPullRequests).values({
    id,
    repoId: 1,
    number: id,
    state: 'open',
    merged: false,
    mergedAt: null,
    draft,
    createdAt: new Date(Date.now() - (updatedDaysAgo + 5) * 86400000).toISOString(),
    updatedAt,
    title,
    headSha: `sha-${id}`,
    rawJson: '{}',
  });
}

describe('computeBottlenecks — stale PR handling', () => {
  it('excludes drafts from the default stale-PR list', async () => {
    await seedOpenPr(1, 40, false, 'Real stale PR');
    await seedOpenPr(2, 40, true, 'Draft — parked WIP');

    const r = await computeBottlenecks(h.db, scope());
    const titles = r.stalePrs.map((p) => p.title);
    expect(titles).toContain('Real stale PR');
    expect(titles).not.toContain('Draft — parked WIP');
  });

  it('includes drafts when staleDays=0 or by default… no, confirm default excludes', async () => {
    // Stronger form of the above: a repository where every stale PR is draft
    // should report zero stale PRs by default.
    await seedOpenPr(10, 40, true);
    await seedOpenPr(11, 30, true);
    await seedOpenPr(12, 20, true);

    const r = await computeBottlenecks(h.db, scope());
    expect(r.stalePrs).toHaveLength(0);
  });

  it('a non-draft PR idle <staleDays is still excluded (staleness threshold still applies)', async () => {
    await seedOpenPr(20, 3, false); // under default 7-day staleness threshold

    const r = await computeBottlenecks(h.db, scope());
    expect(r.stalePrs).toHaveLength(0);
  });
});
