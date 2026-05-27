import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { ghPullRequests, ghRepositories, ghTimelineEvents } from '../db/schema.js';
import { computeForcePush } from './force-push.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-force-push-'));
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

async function seedPr(id: number, mergedAt: string | null): Promise<void> {
  await h.db.insert(ghPullRequests).values({
    id,
    repoId: 1,
    number: id,
    state: mergedAt ? 'closed' : 'open',
    merged: mergedAt !== null,
    mergedAt,
    createdAt: '2026-04-10T00:00:00.000Z',
    updatedAt: mergedAt ?? '2026-04-15T00:00:00.000Z',
    title: `PR ${id}`,
    headSha: `sha-${id}`,
    rawJson: '{}',
  });
}

async function seedForcePushes(prId: number, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await h.db.insert(ghTimelineEvents).values({
      issueOrPrId: prId,
      repoId: 1,
      event: 'head_ref_force_pushed',
      createdAt: `2026-04-${String(11 + i).padStart(2, '0')}T00:00:00.000Z`,
      externalId: `${prId}-${i}`,
      rawJson: '{}',
    });
  }
}

describe('computeForcePush', () => {
  it('count per PR = number of head_ref_force_pushed events', async () => {
    await seedPr(100, '2026-04-15T00:00:00.000Z');
    await seedForcePushes(100, 3);
    await seedPr(101, '2026-04-15T00:00:00.000Z');
    await seedForcePushes(101, 1);
    await seedPr(102, '2026-04-15T00:00:00.000Z'); // zero force-pushes

    const r = await computeForcePush(h.db, scope());
    expect(r.n).toBe(3);
    // sorted: [0, 1, 3] — median = 1
    expect(r.dist.p50).toBe(1);
    expect(r.dist.max).toBe(3);
  });

  it('only PRs merged in window are counted', async () => {
    await seedPr(100, '2025-01-01T00:00:00.000Z'); // merged outside window
    await seedForcePushes(100, 5);
    await seedPr(101, '2026-04-15T00:00:00.000Z');
    await seedForcePushes(101, 2);

    const r = await computeForcePush(h.db, scope());
    expect(r.n).toBe(1);
  });

  it('ignores non-force-push timeline events', async () => {
    await seedPr(100, '2026-04-15T00:00:00.000Z');
    await h.db.insert(ghTimelineEvents).values([
      {
        issueOrPrId: 100,
        repoId: 1,
        event: 'committed',
        createdAt: '2026-04-12T00:00:00.000Z',
        externalId: 'x1',
        rawJson: '{}',
      },
      {
        issueOrPrId: 100,
        repoId: 1,
        event: 'head_ref_force_pushed',
        createdAt: '2026-04-13T00:00:00.000Z',
        externalId: 'x2',
        rawJson: '{}',
      },
    ]);
    const r = await computeForcePush(h.db, scope());
    expect(r.dist.max).toBe(1);
  });
});
