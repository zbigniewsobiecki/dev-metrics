import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  ghPullRequests,
  ghRepositories,
  ghReviews,
  teamMembers,
  teams,
  users,
} from '../db/schema.js';
import { computeReviewIterations } from './review-iterations.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-review-iter-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db
    .insert(ghRepositories)
    .values({ id: 1, fullName: 'a/b', ownerLogin: 'a', defaultBranch: 'main', rawJson: '{}' });
  await h.db.insert(users).values([
    { id: 1, login: 'author', rawJson: '{}' },
    { id: 2, login: 'reviewer1', rawJson: '{}' },
    { id: 3, login: 'reviewer2', rawJson: '{}' },
  ]);
});
afterEach(() => h.close());

const scope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-04-01T00:00:00.000Z',
  to: '2026-04-30T00:00:00.000Z',
  repos: ['a/b'],
  ...overrides,
});

async function seedPr(id: number, opts: { merged?: boolean } = {}): Promise<void> {
  await h.db.insert(ghPullRequests).values({
    id,
    repoId: 1,
    number: id,
    state: opts.merged === false ? 'open' : 'closed',
    merged: opts.merged !== false,
    mergedAt: opts.merged === false ? null : '2026-04-15T00:00:00.000Z',
    createdAt: '2026-04-10T00:00:00.000Z',
    updatedAt: '2026-04-15T00:00:00.000Z',
    userId: 1,
    title: `PR ${id}`,
    headSha: `sha-${id}`,
    rawJson: '{}',
  });
}

async function seedReview(
  prId: number,
  reviewId: number,
  state: string,
  ts: string,
  userId: number,
): Promise<void> {
  await h.db.insert(ghReviews).values({
    id: reviewId,
    prId,
    userId,
    state,
    submittedAt: ts,
    rawJson: '{}',
  });
}

describe('computeReviewIterations', () => {
  it('iteration count = number of CHANGES_REQUESTED → next-non-author-review cycles', async () => {
    await seedPr(100);
    // Round 1: CR (reviewer1) → APPROVED (reviewer1) — 1 iteration
    // Round 2: CR (reviewer1) → APPROVED (reviewer2) — 2 iterations
    // Round 3: CR (reviewer2) → APPROVED (reviewer1) — 3 iterations
    await seedReview(100, 1, 'CHANGES_REQUESTED', '2026-04-11T00:00:00.000Z', 2);
    await seedReview(100, 2, 'APPROVED', '2026-04-11T01:00:00.000Z', 2);
    await seedReview(100, 3, 'CHANGES_REQUESTED', '2026-04-12T00:00:00.000Z', 2);
    await seedReview(100, 4, 'APPROVED', '2026-04-12T01:00:00.000Z', 3);
    await seedReview(100, 5, 'CHANGES_REQUESTED', '2026-04-13T00:00:00.000Z', 3);
    await seedReview(100, 6, 'APPROVED', '2026-04-13T01:00:00.000Z', 2);

    const r = await computeReviewIterations(h.db, scope());
    expect(r.n).toBe(1);
    // P50 of [3] = 3
    expect(r.dist.p50).toBe(3);
  });

  it('non-merged PRs are excluded', async () => {
    await seedPr(100, { merged: false });
    await seedReview(100, 1, 'CHANGES_REQUESTED', '2026-04-11T00:00:00.000Z', 2);
    const r = await computeReviewIterations(h.db, scope());
    expect(r.n).toBe(0);
  });

  it('PR with zero CHANGES_REQUESTED contributes 0 to the distribution', async () => {
    await seedPr(100);
    await seedReview(100, 1, 'APPROVED', '2026-04-11T00:00:00.000Z', 2);
    const r = await computeReviewIterations(h.db, scope());
    expect(r.n).toBe(1);
    expect(r.dist.p50).toBe(0);
  });

  it('team filter narrows by PR author', async () => {
    await seedPr(100); // author=user 1
    await seedReview(100, 1, 'CHANGES_REQUESTED', '2026-04-11T00:00:00.000Z', 2);
    await seedReview(100, 2, 'APPROVED', '2026-04-11T01:00:00.000Z', 2);

    await h.db.insert(teams).values({ id: 1, name: 'platform', timezone: 'Etc/UTC' });
    // platform has only user 2 — author 1 NOT in team
    await h.db.insert(teamMembers).values({ teamId: 1, userId: 2 });
    const r = await computeReviewIterations(h.db, scope({ team: 'platform' }));
    expect(r.n).toBe(0);
  });
});
