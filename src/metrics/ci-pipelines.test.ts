import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { ghRepositories, ghWorkflowRuns, teamMembers, teams, users } from '../db/schema.js';
import { computeCiPipelines } from './ci-pipelines.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-ci-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db.insert(ghRepositories).values([
    { id: 1, fullName: 'a/repo1', ownerLogin: 'a', defaultBranch: 'main', rawJson: '{}' },
    { id: 2, fullName: 'a/repo2', ownerLogin: 'a', defaultBranch: 'main', rawJson: '{}' },
  ]);
});
afterEach(() => h.close());

const scope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-04-01T00:00:00.000Z',
  to: '2026-12-31T00:00:00.000Z',
  ...overrides,
});

async function seedRun(
  id: number,
  repoId: number,
  conclusion: string | null,
  headSha: string,
  runAttempt = 1,
  runStartedAt = '2026-04-15T10:00:00.000Z',
  updatedAt = '2026-04-15T10:05:00.000Z',
  triggeringActorId: number | null = null,
  name: string | null = null,
): Promise<void> {
  await h.db.insert(ghWorkflowRuns).values({
    id,
    repoId,
    name,
    headSha,
    event: 'push',
    runNumber: id,
    runAttempt,
    runStartedAt,
    createdAt: runStartedAt,
    updatedAt,
    conclusion,
    triggeringActorId,
    rawJson: '{}',
  });
}

describe('computeCiPipelines', () => {
  it('counts split workflow runs by conclusion', async () => {
    await seedRun(1, 1, 'success', 'sha1');
    await seedRun(2, 1, 'success', 'sha2');
    await seedRun(3, 1, 'failure', 'sha3');
    await seedRun(4, 1, 'cancelled', 'sha4');
    await seedRun(5, 1, 'skipped', 'sha5');

    const r = await computeCiPipelines(h.db, scope());
    expect(r.counts.success).toBe(2);
    expect(r.counts.failure).toBe(1);
    expect(r.counts.cancelled).toBe(1);
    expect(r.counts.other).toBe(1);
    expect(r.counts.total).toBe(5);
    // 2 / (2 + 1 cancelled + 1 failure) — pass rate uses success / (success+failure+cancelled), excludes 'other'/null
    expect(r.passRate).toBeCloseTo(2 / 4, 4);
  });

  it('flakyShas surfaces SHAs producing both success and failure across run_attempt', async () => {
    // Same SHA, two attempts with opposite conclusions.
    await seedRun(10, 1, 'failure', 'flaky-sha', 1);
    await seedRun(11, 1, 'success', 'flaky-sha', 2);
    // Single-attempt SHA — not flaky.
    await seedRun(12, 1, 'failure', 'stable-fail', 1);
    await seedRun(13, 1, 'success', 'stable-pass', 1);

    const r = await computeCiPipelines(h.db, scope());
    expect(r.flakyShas).toHaveLength(1);
    expect(r.flakyShas[0]?.sha).toBe('flaky-sha');
    expect(r.flakyShas[0]?.conclusions.sort()).toEqual(['failure', 'success']);
    expect(r.flakyShas[0]?.runIds.sort()).toEqual([10, 11]);
  });

  it('does NOT flag a SHA as flaky when success and failure are on DIFFERENT workflow names', async () => {
    // Real-world: the 'update-feature-branches' workflow fails when branches drift,
    // but 'mobile-ci' passes on the same SHA. That is not test flakiness.
    await seedRun(
      14,
      1,
      'failure',
      'not-flaky-sha',
      1,
      '2026-04-15T10:00:00.000Z',
      '2026-04-15T10:05:00.000Z',
      null,
      'update-feature-branches',
    );
    await seedRun(
      15,
      1,
      'success',
      'not-flaky-sha',
      1,
      '2026-04-15T11:00:00.000Z',
      '2026-04-15T11:05:00.000Z',
      null,
      'mobile-ci',
    );

    const r = await computeCiPipelines(h.db, scope());
    expect(r.flakyShas).toHaveLength(0);
  });

  it('flags a SHA as flaky only when the SAME workflow name flipped conclusions', async () => {
    // Genuine CI flakiness: two attempts of mobile-ci on the same SHA with opposite results.
    await seedRun(
      16,
      1,
      'failure',
      'genuinely-flaky',
      1,
      '2026-04-15T10:00:00.000Z',
      '2026-04-15T10:05:00.000Z',
      null,
      'mobile-ci',
    );
    await seedRun(
      17,
      1,
      'success',
      'genuinely-flaky',
      2,
      '2026-04-15T10:10:00.000Z',
      '2026-04-15T10:15:00.000Z',
      null,
      'mobile-ci',
    );
    // Irrelevant workflow with only success — must not change the verdict.
    await seedRun(
      18,
      1,
      'success',
      'genuinely-flaky',
      1,
      '2026-04-15T10:00:00.000Z',
      '2026-04-15T10:01:00.000Z',
      null,
      'lint-pr-name',
    );

    const r = await computeCiPipelines(h.db, scope());
    expect(r.flakyShas).toHaveLength(1);
    expect(r.flakyShas[0]?.sha).toBe('genuinely-flaky');
    expect(r.flakyShas[0]?.workflows?.sort()).toEqual(['mobile-ci']);
  });

  it('duration distribution computed from run_started_at to updated_at', async () => {
    await seedRun(20, 1, 'success', 'a', 1, '2026-04-15T10:00:00.000Z', '2026-04-15T10:05:00.000Z');
    await seedRun(21, 1, 'success', 'b', 1, '2026-04-15T11:00:00.000Z', '2026-04-15T11:10:00.000Z');
    await seedRun(22, 1, 'success', 'c', 1, '2026-04-15T12:00:00.000Z', '2026-04-15T12:30:00.000Z');

    const r = await computeCiPipelines(h.db, scope());
    expect(r.duration.n).toBe(3);
    // sorted: [300, 600, 1800] — median = 600
    expect(r.duration.p50).toBe(600);
  });

  it('repo filter narrows correctly', async () => {
    await seedRun(30, 1, 'success', 'a');
    await seedRun(31, 2, 'success', 'b');
    const r = await computeCiPipelines(h.db, scope({ repos: ['a/repo1'] }));
    expect(r.counts.total).toBe(1);
  });

  it('team filter narrows by triggering_actor_id', async () => {
    await h.db.insert(users).values([
      { id: 1, login: 'alice', rawJson: '{}' },
      { id: 2, login: 'bob', rawJson: '{}' },
    ]);
    await h.db.insert(teams).values({ id: 1, name: 'platform', timezone: 'Etc/UTC' });
    await h.db.insert(teamMembers).values({ teamId: 1, userId: 1 });
    await seedRun(40, 1, 'success', 'a', 1, undefined, undefined, 1);
    await seedRun(41, 1, 'failure', 'b', 1, undefined, undefined, 2);

    const r = await computeCiPipelines(h.db, scope({ team: 'platform' }));
    expect(r.counts.total).toBe(1);
    expect(r.counts.success).toBe(1);
  });
});
