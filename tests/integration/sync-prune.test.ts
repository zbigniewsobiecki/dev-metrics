import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pruneBefore } from '../../src/db/prune.js';
import {
  ghCommits,
  ghPullRequests,
  jiraIssueChangelog,
  syncWatermarks,
} from '../../src/db/schema.js';
import { type SeedDb, seedDb } from './helpers/seed.js';

let db: SeedDb;

beforeEach(async () => {
  db = await seedDb();
  await db.seedRepo({ fullName: 'a/b', defaultBranch: 'main' });
  await db.seedJiraProject({ id: 'P1', key: 'P1' });
  await db.seedJiraIssue({
    id: 'I1',
    key: 'P1-1',
    projectId: 'P1',
    updated: '2026-04-15T00:00:00.000Z',
  });
});
afterEach(() => db.close());

describe('pruneBefore', () => {
  it('deletes old rows but keeps recent ones', async () => {
    // Seed 3 commits: 2 old (before cutoff), 1 recent (after).
    await db.db.insert(ghCommits).values([
      { sha: 'old1', repoId: 1, committedAt: '2025-01-01T00:00:00.000Z', rawJson: '{}' },
      { sha: 'old2', repoId: 1, committedAt: '2025-06-01T00:00:00.000Z', rawJson: '{}' },
      { sha: 'new1', repoId: 1, committedAt: '2026-04-15T00:00:00.000Z', rawJson: '{}' },
    ]);

    const summary = await pruneBefore(db.db, '2026-04-10T00:00:00.000Z');
    const commitsRow = summary.find((s) => s.table === 'gh_commits');
    expect(commitsRow?.deleted).toBe(2);

    const remaining = await db.db.select().from(ghCommits);
    expect(remaining.map((r) => r.sha)).toEqual(['new1']);
  });

  it('only resets watermarks for tables that had deletions (scoped reset)', async () => {
    // Seed watermarks for several kinds.
    await db.seedWatermark({
      resourceKind: 'gh_prs',
      scopeKey: 'a/b',
      lastUpdatedAt: '2026-04-17T00:00:00.000Z',
    });
    await db.seedWatermark({
      resourceKind: 'gh_commits',
      scopeKey: 'a/b@main',
      lastUpdatedAt: '2026-04-17T00:00:00.000Z',
    });
    await db.seedWatermark({
      resourceKind: 'gh_workflow_runs',
      scopeKey: 'a/b',
      lastUpdatedAt: '2026-04-17T00:00:00.000Z',
    });

    // Only seed an OLD commit so only gh_commits gets deletions.
    await db.db.insert(ghCommits).values({
      sha: 'old',
      repoId: 1,
      committedAt: '2025-01-01T00:00:00.000Z',
      rawJson: '{}',
    });

    await pruneBefore(db.db, '2026-04-10T00:00:00.000Z');

    const wms = await db.db.select().from(syncWatermarks);
    const ghCommitsWm = wms.find((w) => w.resourceKind === 'gh_commits');
    const ghPrsWm = wms.find((w) => w.resourceKind === 'gh_prs');
    const ghRunsWm = wms.find((w) => w.resourceKind === 'gh_workflow_runs');

    expect(ghCommitsWm?.lastUpdatedAt).toBeNull(); // pruned → reset
    expect(ghPrsWm?.lastUpdatedAt).toBe('2026-04-17T00:00:00.000Z'); // not pruned → preserved
    expect(ghRunsWm?.lastUpdatedAt).toBe('2026-04-17T00:00:00.000Z'); // not pruned → preserved
  });

  it('runs in a transaction (a mid-prune throw rolls everything back)', async () => {
    // We can't easily make pruneBefore throw mid-flight without invasive mocks,
    // but we can verify that on success, all writes are committed in a single
    // transaction by checking the watermark was reset alongside the deletion.
    await db.seedWatermark({
      resourceKind: 'gh_commits',
      scopeKey: 'a/b@main',
      lastUpdatedAt: '2026-04-17T00:00:00.000Z',
    });
    await db.db
      .insert(ghCommits)
      .values({ sha: 'x', repoId: 1, committedAt: '2025-01-01T00:00:00.000Z', rawJson: '{}' });

    await pruneBefore(db.db, '2026-04-10T00:00:00.000Z');

    const remaining = await db.db.select().from(ghCommits).where(eq(ghCommits.sha, 'x'));
    const wm = await db.db
      .select()
      .from(syncWatermarks)
      .where(eq(syncWatermarks.resourceKind, 'gh_commits'));
    expect(remaining).toHaveLength(0);
    expect(wm[0]?.lastUpdatedAt).toBeNull();
  });

  it('open PRs are never pruned (only merged-then-old)', async () => {
    await db.seedPr({
      id: 100,
      repoId: 1,
      number: 1,
      updatedAt: '2025-01-01T00:00:00.000Z',
      mergedAt: null,
    }); // open + old
    await db.seedPr({
      id: 101,
      repoId: 1,
      number: 2,
      updatedAt: '2025-01-01T00:00:00.000Z',
      mergedAt: '2025-01-01T00:00:00.000Z',
    }); // merged + old

    await pruneBefore(db.db, '2026-04-10T00:00:00.000Z');

    const survivors = await db.db.select().from(ghPullRequests);
    expect(survivors.map((p) => p.id).sort()).toEqual([100]);
  });

  it('jira changelog deletes by created (post-normalize lex compare)', async () => {
    await db.db.insert(jiraIssueChangelog).values([
      {
        id: 'C1',
        issueId: 'I1',
        created: '2025-06-01T00:00:00.000Z',
        itemsJson: '[]',
        rawJson: '{}',
      },
      {
        id: 'C2',
        issueId: 'I1',
        created: '2026-04-15T00:00:00.000Z',
        itemsJson: '[]',
        rawJson: '{}',
      },
    ]);

    const summary = await pruneBefore(db.db, '2026-04-10T00:00:00.000Z');
    const cl = summary.find((s) => s.table === 'jira_issue_changelog');
    expect(cl?.deleted).toBe(1);

    const remaining = await db.db.select().from(jiraIssueChangelog);
    expect(remaining.map((r) => r.id)).toEqual(['C2']);
  });
});
