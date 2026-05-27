import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  jiraBoards,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
  jiraSprintReports,
  jiraSprints,
} from '../db/schema.js';
import type { MetricScope } from './scope.js';
import { computeSprints } from './sprints.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-sprints-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
});
afterEach(() => h.close());

const scope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-01-01T00:00:00.000Z',
  to: '2026-12-31T00:00:00.000Z',
  jiraProjects: ['P1'],
  ...overrides,
});

const SPRINT_ID = 100;
const BOARD_ID = 200;

async function seedP1Board(): Promise<void> {
  await h.db
    .insert(jiraBoards)
    .values({ id: BOARD_ID, name: 'P1 board', type: 'scrum', projectId: 'P1', rawJson: '{}' })
    .onConflictDoNothing();
}

async function seedClosedSprint(): Promise<void> {
  await seedP1Board();
  await h.db.insert(jiraSprints).values({
    id: SPRINT_ID,
    name: 'Sprint 1',
    state: 'closed',
    startDate: '2026-04-01T00:00:00.000Z',
    endDate: '2026-04-15T00:00:00.000Z',
    originBoardId: BOARD_ID,
    rawJson: '{}',
  });
}

async function seedIssueAt(
  id: string,
  status: 'done' | 'indeterminate' | 'new',
  resolvedAt: string | null = null,
): Promise<void> {
  await h.db.insert(jiraIssues).values({
    id,
    key: `P1-${id}`,
    projectId: 'P1',
    issuetype: 'Task',
    statusCategoryKey: status,
    created: '2026-03-25T00:00:00.000Z',
    updated: '2026-04-15T00:00:00.000Z',
    resolutiondate: resolvedAt,
    rawJson: '{}',
  });
}

async function seedSprintTransition(
  issueId: string,
  ts: string,
  fromIds: number[],
  toIds: number[],
): Promise<void> {
  await h.db.insert(jiraIssueChangelog).values({
    id: `CL-${issueId}-${ts}`,
    issueId,
    created: ts,
    itemsJson: JSON.stringify([
      {
        field: 'Sprint',
        from: fromIds.join(', '),
        fromString: fromIds.map((i) => `S${i}`).join(', '),
        to: toIds.join(', '),
        toString: toIds.map((i) => `S${i}`).join(', '),
      },
    ]),
    rawJson: '{}',
  });
}

describe('computeSprints', () => {
  it('committed-at-start = issues that joined sprint before sprint.startDate', async () => {
    await seedClosedSprint();
    // I1 joined S100 on 03-30 (before startDate=04-01) — committed at start
    await seedIssueAt('I1', 'done', '2026-04-10T00:00:00.000Z');
    await seedSprintTransition('I1', '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);
    // I2 joined S100 on 04-05 (mid-sprint) — added, NOT committed at start
    await seedIssueAt('I2', 'done', '2026-04-12T00:00:00.000Z');
    await seedSprintTransition('I2', '2026-04-05T00:00:00.000Z', [], [SPRINT_ID]);

    const r = await computeSprints(h.db, scope());
    expect(r.sprints).toHaveLength(1);
    expect(r.sprints[0]?.committed).toBe(1);
  });

  it('completed = committed-at-start AND statusCategory=done at sprint.endDate', async () => {
    await seedClosedSprint();
    // Seed ≥ MIN_COMMITTED_FOR_SAYDO (5) committed issues so the threshold
    // guard doesn't null the ratio; 3 done + 3 in-progress gives 50%.
    for (let i = 1; i <= 3; i++) {
      await seedIssueAt(`D${i}`, 'done', '2026-04-10T00:00:00.000Z');
      await seedSprintTransition(`D${i}`, '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);
    }
    for (let i = 1; i <= 3; i++) {
      await seedIssueAt(`P${i}`, 'indeterminate', null);
      await seedSprintTransition(`P${i}`, '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);
    }

    const r = await computeSprints(h.db, scope());
    expect(r.sprints[0]?.committed).toBe(6);
    expect(r.sprints[0]?.completed).toBe(3);
    expect(r.sprints[0]?.sayDoRatio).toBeCloseTo(0.5, 4);
  });

  it('scopeChange.added = issues that joined after startDate; .removed = issues that left after startDate', async () => {
    await seedClosedSprint();
    // I1: joined before start, never left
    await seedIssueAt('I1', 'done');
    await seedSprintTransition('I1', '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);
    // I2: joined after start (added)
    await seedIssueAt('I2', 'done');
    await seedSprintTransition('I2', '2026-04-05T00:00:00.000Z', [], [SPRINT_ID]);
    // I3: joined before start, removed after start
    await seedIssueAt('I3', 'indeterminate');
    await seedSprintTransition('I3', '2026-03-29T00:00:00.000Z', [], [SPRINT_ID]);
    await seedSprintTransition('I3', '2026-04-08T00:00:00.000Z', [SPRINT_ID], []);

    const r = await computeSprints(h.db, scope());
    expect(r.sprints[0]?.scopeChange.added).toBe(1);
    expect(r.sprints[0]?.scopeChange.removed).toBe(1);
  });

  it('summary uses median (not mean) say-do ratio across visible sprints', async () => {
    await seedP1Board();
    // Three sprints with ratios 0.5, 0.5, 1.0 — median = 0.5.
    // Each sprint must seed ≥ MIN_COMMITTED_FOR_SAYDO (5) issues to clear the
    // small-sample threshold.
    for (const sid of [101, 102, 103]) {
      await h.db.insert(jiraSprints).values({
        id: sid,
        name: `Sprint ${sid}`,
        state: 'closed',
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2026-04-15T00:00:00.000Z',
        originBoardId: BOARD_ID,
        rawJson: '{}',
      });
    }
    // Sprints 101 + 102: 3 done + 3 in-progress = 6 committed, ratio 0.5.
    for (const [sid, prefix] of [
      [101, 'A'] as const,
      [102, 'B'] as const,
    ]) {
      for (let i = 1; i <= 3; i++) {
        await seedIssueAt(`D${prefix}${i}`, 'done', '2026-04-10T00:00:00.000Z');
        await seedSprintTransition(`D${prefix}${i}`, '2026-03-30T00:00:00.000Z', [], [sid]);
      }
      for (let i = 1; i <= 3; i++) {
        await seedIssueAt(`P${prefix}${i}`, 'indeterminate');
        await seedSprintTransition(`P${prefix}${i}`, '2026-03-30T00:00:00.000Z', [], [sid]);
      }
    }
    // Sprint 103: 5 done out of 5, ratio 1.0.
    for (let i = 1; i <= 5; i++) {
      await seedIssueAt(`C${i}`, 'done', '2026-04-10T00:00:00.000Z');
      await seedSprintTransition(`C${i}`, '2026-03-30T00:00:00.000Z', [], [103]);
    }

    const r = await computeSprints(h.db, scope());
    expect(r.summary.n).toBe(3);
    expect(r.summary.medianRatio).toBeCloseTo(0.5, 4);
  });

  it('row prereq.ok=false when sprint has no Sprint-field changelog history (committed unknowable)', async () => {
    await seedClosedSprint();
    // No changelog seeded — committed-at-start is unknowable.
    const r = await computeSprints(h.db, scope());
    expect(r.sprints).toHaveLength(1);
    expect(r.sprints[0]?.prereq.ok).toBe(false);
    expect(r.sprints[0]?.sayDoRatio).toBeNull();
  });

  it('a sprint whose endDate is before the window but completeDate is within window IS returned', async () => {
    // Mirrors the Acme-219 real-world case: scheduled end 2026-03-02, actually completed 2026-04-03.
    await seedP1Board();
    await h.db.insert(jiraSprints).values({
      id: SPRINT_ID,
      name: 'Sprint late-complete',
      state: 'closed',
      startDate: '2026-02-16T00:00:00.000Z',
      endDate: '2026-03-02T00:00:00.000Z', // outside window
      completeDate: '2026-04-03T00:00:00.000Z', // INSIDE window
      originBoardId: BOARD_ID,
      rawJson: '{}',
    });
    await seedIssueAt('I1', 'done', '2026-04-02T00:00:00.000Z');
    await seedSprintTransition('I1', '2026-02-15T00:00:00.000Z', [], [SPRINT_ID]);

    const r = await computeSprints(
      h.db,
      scope({ from: '2026-03-25T00:00:00.000Z', to: '2026-04-20T00:00:00.000Z' }),
    );
    expect(r.sprints).toHaveLength(1);
    expect(r.sprints[0]?.committed).toBe(1);
    expect(r.sprints[0]?.completed).toBe(1);
  });

  it('filters sprints by jiraProjects through jira_boards join', async () => {
    // Project P2 (foreign project) + its board + its sprint.
    await h.db.insert(jiraProjects).values({ id: 'P2', key: 'P2', name: 'P2', rawJson: '{}' });
    await h.db
      .insert(jiraBoards)
      .values({ id: 777, name: 'P2 board', type: 'scrum', projectId: 'P2', rawJson: '{}' });
    await h.db.insert(jiraSprints).values({
      id: 999,
      name: 'P2 Sprint',
      state: 'closed',
      startDate: '2026-04-01T00:00:00.000Z',
      endDate: '2026-04-15T00:00:00.000Z',
      originBoardId: 777,
      rawJson: '{}',
    });

    // P1 board + sprint (use the existing helpers' SPRINT_ID=100)
    await h.db
      .insert(jiraBoards)
      .values({ id: 555, name: 'P1 board', type: 'scrum', projectId: 'P1', rawJson: '{}' });
    await h.db.insert(jiraSprints).values({
      id: SPRINT_ID,
      name: 'P1 Sprint',
      state: 'closed',
      startDate: '2026-04-01T00:00:00.000Z',
      endDate: '2026-04-15T00:00:00.000Z',
      originBoardId: 555,
      rawJson: '{}',
    });
    await seedIssueAt('I1', 'done', '2026-04-10T00:00:00.000Z');
    await seedSprintTransition('I1', '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);

    // Filtered by P1 → only P1 sprint returned.
    const r = await computeSprints(h.db, scope({ jiraProjects: ['P1'] }));
    expect(r.sprints.map((s) => s.id)).toEqual([SPRINT_ID]);
  });

  it('falls back to all projects when scope.jiraProjects is omitted', async () => {
    // Sprint with no board link at all — no filter means it should still appear.
    await seedClosedSprint();
    await seedIssueAt('I1', 'done', '2026-04-10T00:00:00.000Z');
    await seedSprintTransition('I1', '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);

    const r = await computeSprints(h.db, scope({ jiraProjects: undefined }));
    expect(r.sprints).toHaveLength(1);
    expect(r.sprints[0]?.committed).toBe(1);
  });

  it('prefers Jira sprint-report snapshot counts when present (source of truth)', async () => {
    await seedClosedSprint();
    // Seed a changelog-reconstructed state that says 1 committed / 1 completed
    // (what our custom algorithm would compute) — then seed the Jira-authoritative
    // snapshot that contradicts it. The report row must win.
    await seedIssueAt('I1', 'done', '2026-04-10T00:00:00.000Z');
    await seedSprintTransition('I1', '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);

    // Jira's official numbers — intentionally different.
    await h.db.insert(jiraSprintReports).values({
      sprintId: SPRINT_ID,
      boardId: BOARD_ID,
      completedCount: 3,
      notCompletedCount: 74,
      puntedCount: 7,
      completedInAnotherSprintCount: 2,
      addedDuringSprintCount: 42,
      fetchedAt: '2026-04-20T00:00:00.000Z',
      rawJson: '{}',
    });

    const r = await computeSprints(h.db, scope());
    expect(r.sprints).toHaveLength(1);
    const s = r.sprints[0]!;
    // Committed-at-start = allAtClose + punted − added = (3+74) + 7 − 42 = 42
    expect(s.committed).toBe(42);
    expect(s.completed).toBe(3);
    expect(s.scopeChange.added).toBe(42);
    expect(s.scopeChange.removed).toBe(7);
    expect(s.sayDoRatio).toBeCloseTo(3 / 42, 4);
    expect(s.prereq.ok).toBe(true);
  });

  it('flags a Sprint-215-shape chaotic sprint as inconclusive (committed ≈ 0, massive adds, 100% misleading)', async () => {
    // Mirrors ACME Sprint 215 exactly: completed 166, notCompleted 0, punted 144,
    // added 309 — derived committed-at-start = 1. A ratio of 166/1 would clamp to
    // 100% and lie about planning discipline. We require it to be null instead.
    await seedClosedSprint();
    await h.db.insert(jiraSprintReports).values({
      sprintId: SPRINT_ID,
      boardId: BOARD_ID,
      completedCount: 166,
      notCompletedCount: 0,
      puntedCount: 144,
      completedInAnotherSprintCount: 0,
      addedDuringSprintCount: 309,
      fetchedAt: '2026-04-20T00:00:00.000Z',
      rawJson: '{}',
    });

    const r = await computeSprints(h.db, scope());
    expect(r.sprints).toHaveLength(1);
    const s = r.sprints[0]!;
    expect(s.sayDoRatio).toBeNull();
    expect(s.prereq.ok).toBe(false);
    expect(s.prereq.reason).toMatch(/flow/i);
    expect(s.committed).toBe(1); // raw math: 166+0+144−309 = 1 (clamped floor, still ≥ 0)
    expect(s.completed).toBe(166); // raw fact preserved
    expect(s.scopeChange.added).toBe(309);
    // medianRatio summary should ignore this sprint (null).
    expect(r.summary.medianRatio).toBeNull();
    expect(r.summary.n).toBe(0);
  });

  it('clamps negative committed-at-start to 0 (everything-punted-and-replaced sprint)', async () => {
    // added > allAtClose + punted → negative committed. Clamp to 0, null ratio.
    await seedClosedSprint();
    await h.db.insert(jiraSprintReports).values({
      sprintId: SPRINT_ID,
      boardId: BOARD_ID,
      completedCount: 0,
      notCompletedCount: 0,
      puntedCount: 5,
      completedInAnotherSprintCount: 0,
      addedDuringSprintCount: 20,
      fetchedAt: '2026-04-20T00:00:00.000Z',
      rawJson: '{}',
    });

    const r = await computeSprints(h.db, scope());
    const s = r.sprints[0]!;
    expect(s.committed).toBe(0); // clamped from raw −15
    expect(s.sayDoRatio).toBeNull();
    expect(s.prereq.ok).toBe(false);
  });

  it('below-threshold sprint (committed = 4) is inconclusive', async () => {
    await seedClosedSprint();
    await h.db.insert(jiraSprintReports).values({
      sprintId: SPRINT_ID,
      boardId: BOARD_ID,
      completedCount: 2,
      notCompletedCount: 2,
      puntedCount: 0,
      completedInAnotherSprintCount: 0,
      addedDuringSprintCount: 0,
      fetchedAt: '2026-04-20T00:00:00.000Z',
      rawJson: '{}',
    });

    const r = await computeSprints(h.db, scope());
    const s = r.sprints[0]!;
    expect(s.committed).toBe(4);
    expect(s.sayDoRatio).toBeNull();
    expect(s.prereq.ok).toBe(false);
    expect(s.prereq.reason).toMatch(/flow/i);
  });

  it('at-threshold sprint (committed = 5) IS conclusive', async () => {
    await seedClosedSprint();
    await h.db.insert(jiraSprintReports).values({
      sprintId: SPRINT_ID,
      boardId: BOARD_ID,
      completedCount: 4,
      notCompletedCount: 1,
      puntedCount: 0,
      completedInAnotherSprintCount: 0,
      addedDuringSprintCount: 0,
      fetchedAt: '2026-04-20T00:00:00.000Z',
      rawJson: '{}',
    });

    const r = await computeSprints(h.db, scope());
    const s = r.sprints[0]!;
    expect(s.committed).toBe(5);
    expect(s.sayDoRatio).toBeCloseTo(0.8, 4);
    expect(s.prereq.ok).toBe(true);
  });

  it('falls back to changelog reconstruction when no sprint-report snapshot exists', async () => {
    // Mirrors existing "committed-at-start" test but asserts the changelog path
    // still works when jira_sprint_reports has no row.
    await seedClosedSprint();
    await seedIssueAt('I1', 'done', '2026-04-10T00:00:00.000Z');
    await seedSprintTransition('I1', '2026-03-30T00:00:00.000Z', [], [SPRINT_ID]);

    const r = await computeSprints(h.db, scope());
    expect(r.sprints).toHaveLength(1);
    // Changelog math: 1 committed (joined before start), 1 completed.
    expect(r.sprints[0]?.committed).toBe(1);
    expect(r.sprints[0]?.completed).toBe(1);
  });
});
