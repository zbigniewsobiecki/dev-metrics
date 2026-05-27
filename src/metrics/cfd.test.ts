import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  jiraBoardColumns,
  jiraBoards,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import { computeCfd } from './cfd.js';
import type { MetricScope } from './scope.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-cfd-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
});
afterEach(() => h.close());

const baseScope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-04-01T00:00:00.000Z',
  to: '2026-04-08T00:00:00.000Z', // 7 day window
  jiraProjects: ['P1'],
  ...overrides,
});

async function seedBoardWithoutColumns(): Promise<number> {
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
  await h.db.insert(jiraBoards).values({ id: 100, name: 'B', type: 'kanban', rawJson: '{}' });
  return 100;
}

async function seedBoardWithColumns(): Promise<number> {
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
  await h.db.insert(jiraBoards).values({ id: 100, name: 'B', type: 'kanban', rawJson: '{}' });
  await h.db.insert(jiraBoardColumns).values([
    { boardId: 100, ordinal: 0, name: 'To Do', statusIdsJson: '["1"]' },
    { boardId: 100, ordinal: 1, name: 'In Progress', statusIdsJson: '["2"]' },
    { boardId: 100, ordinal: 2, name: 'Done', statusIdsJson: '["3"]' },
  ]);
  return 100;
}

describe('computeCfd', () => {
  it('returns prereq.ok=false when board has no jira_board_columns rows', async () => {
    const boardId = await seedBoardWithoutColumns();
    const r = await computeCfd(h.db, baseScope({ boardId }), boardId);
    expect(r.prereq.ok).toBe(false);
    expect(r.prereq.reason).toMatch(/board.*config/i);
    expect(r.buckets).toEqual([]);
  });

  it('returns daily WIP buckets, counting issues in each column at the bucket day', async () => {
    const boardId = await seedBoardWithColumns();
    // Issue I1: created 03-30 in status "1" (To Do); transitions to "2" on 04-03; to "3" on 04-06.
    await h.db.insert(jiraIssues).values({
      id: 'I1',
      key: 'P1-1',
      projectId: 'P1',
      statusId: '3',
      statusName: 'Done',
      created: '2026-03-30T00:00:00.000Z',
      updated: '2026-04-06T00:00:00.000Z',
      rawJson: '{}',
    });
    await h.db.insert(jiraIssueChangelog).values([
      {
        id: 'CL1',
        issueId: 'I1',
        created: '2026-04-03T00:00:00.000Z',
        itemsJson: JSON.stringify([
          { field: 'status', from: '1', fromString: 'To Do', to: '2', toString: 'In Progress' },
        ]),
        rawJson: '{}',
      },
      {
        id: 'CL2',
        issueId: 'I1',
        created: '2026-04-06T00:00:00.000Z',
        itemsJson: JSON.stringify([
          { field: 'status', from: '2', fromString: 'In Progress', to: '3', toString: 'Done' },
        ]),
        rawJson: '{}',
      },
    ]);

    const r = await computeCfd(h.db, baseScope({ boardId }), boardId);
    expect(r.prereq.ok).toBe(true);
    expect(r.columns.map((c) => c.name)).toEqual(['To Do', 'In Progress', 'Done']);
    // Should have 7 daily buckets (04-01 through 04-07 inclusive of 04-08 boundary).
    expect(r.buckets.length).toBeGreaterThanOrEqual(7);

    // 04-01: I1 in "To Do" (status "1")
    const apr1 = r.buckets.find((b) => b.day.startsWith('2026-04-01'));
    expect(apr1?.counts['To Do']).toBe(1);
    expect(apr1?.counts['In Progress'] ?? 0).toBe(0);

    // 04-04: I1 in "In Progress" (transitioned 04-03)
    const apr4 = r.buckets.find((b) => b.day.startsWith('2026-04-04'));
    expect(apr4?.counts['In Progress']).toBe(1);

    // 04-07: I1 in "Done" (transitioned 04-06)
    const apr7 = r.buckets.find((b) => b.day.startsWith('2026-04-07'));
    expect(apr7?.counts.Done).toBe(1);
  });

  it('column ordering follows jira_board_columns.ordinal even when seeded out of order', async () => {
    await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
    await h.db.insert(jiraBoards).values({ id: 200, name: 'B', type: 'kanban', rawJson: '{}' });
    // Insert columns deliberately out of order.
    await h.db.insert(jiraBoardColumns).values([
      { boardId: 200, ordinal: 2, name: 'Done', statusIdsJson: '["3"]' },
      { boardId: 200, ordinal: 0, name: 'To Do', statusIdsJson: '["1"]' },
      { boardId: 200, ordinal: 1, name: 'In Progress', statusIdsJson: '["2"]' },
    ]);
    const r = await computeCfd(h.db, baseScope({ boardId: 200 }), 200);
    expect(r.columns.map((c) => c.name)).toEqual(['To Do', 'In Progress', 'Done']);
  });

  it('handles issues with no changelog (initial status from jira_issues.statusId)', async () => {
    const boardId = await seedBoardWithColumns();
    // Issue created in status "2" (In Progress) with no transitions.
    await h.db.insert(jiraIssues).values({
      id: 'I2',
      key: 'P1-2',
      projectId: 'P1',
      statusId: '2',
      statusName: 'In Progress',
      created: '2026-03-25T00:00:00.000Z',
      updated: '2026-04-15T00:00:00.000Z',
      rawJson: '{}',
    });
    const r = await computeCfd(h.db, baseScope({ boardId }), boardId);
    const day = r.buckets.find((b) => b.day.startsWith('2026-04-05'));
    expect(day?.counts['In Progress']).toBe(1);
  });
});
