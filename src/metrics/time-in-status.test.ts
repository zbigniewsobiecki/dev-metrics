import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FlowConfig } from '../config/schema.js';
import { type DatabaseHandle, openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  jiraBoardColumns,
  jiraBoards,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import type { MetricScope } from './scope.js';
import { computeTimeInStatus } from './time-in-status.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-tis-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
});
afterEach(() => h.close());

const scope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-04-01T00:00:00.000Z',
  to: '2026-04-30T00:00:00.000Z',
  jiraProjects: ['P1'],
  ...overrides,
});

async function seedBoardAndProject(): Promise<number> {
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
  await h.db.insert(jiraBoards).values({ id: 100, name: 'B', type: 'kanban', rawJson: '{}' });
  await h.db.insert(jiraBoardColumns).values([
    { boardId: 100, ordinal: 0, name: 'To Do', statusIdsJson: '["1"]' },
    { boardId: 100, ordinal: 1, name: 'In Progress', statusIdsJson: '["2"]' },
    { boardId: 100, ordinal: 2, name: 'Done', statusIdsJson: '["3"]' },
  ]);
  return 100;
}

describe('computeTimeInStatus', () => {
  it('returns prereq.ok=false when board has no columns', async () => {
    await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
    await h.db.insert(jiraBoards).values({ id: 200, name: 'B', type: 'kanban', rawJson: '{}' });
    const r = await computeTimeInStatus(h.db, scope({ boardId: 200 }), 200);
    expect(r.prereq.ok).toBe(false);
    expect(r.perColumn).toEqual([]);
  });

  it('per-column distribution of dwell times — single transition pair', async () => {
    const boardId = await seedBoardAndProject();
    // I1 enters "In Progress" (status "2") on 04-05, leaves on 04-06 (1 day = 86400s)
    await h.db.insert(jiraIssues).values({
      id: 'I1',
      key: 'P1-1',
      projectId: 'P1',
      statusId: '3',
      created: '2026-04-04T00:00:00.000Z',
      updated: '2026-04-06T00:00:00.000Z',
      rawJson: '{}',
    });
    await h.db.insert(jiraIssueChangelog).values([
      {
        id: 'CL1',
        issueId: 'I1',
        created: '2026-04-05T00:00:00.000Z',
        itemsJson: JSON.stringify([{ field: 'status', from: '1', to: '2' }]),
        rawJson: '{}',
      },
      {
        id: 'CL2',
        issueId: 'I1',
        created: '2026-04-06T00:00:00.000Z',
        itemsJson: JSON.stringify([{ field: 'status', from: '2', to: '3' }]),
        rawJson: '{}',
      },
    ]);
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId);
    const inProg = r.perColumn.find((c) => c.column === 'In Progress');
    expect(inProg?.n).toBe(1);
    expect(inProg?.dist.p50).toBe(86400);
  });

  it('exposes statusCategory=done for a column whose statuses map to done-category issues', async () => {
    const boardId = await seedBoardAndProject();
    // Issue in status "3" (belongs to the "Done" column) with statusCategoryKey="done"
    await h.db.insert(jiraIssues).values({
      id: 'IDone',
      key: 'P1-9',
      projectId: 'P1',
      statusId: '3',
      statusCategoryKey: 'done',
      created: '2026-04-04T00:00:00.000Z',
      updated: '2026-04-06T00:00:00.000Z',
      rawJson: '{}',
    });
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId);
    const done = r.perColumn.find((c) => c.column === 'Done');
    expect(done?.statusCategory).toBe('done');
    const todo = r.perColumn.find((c) => c.column === 'To Do');
    // No issue in status "1" exists → category unknown/null, not done.
    expect(todo?.statusCategory).not.toBe('done');
  });

  it("exposes statusCategory=mixed when a column's statuses span multiple categories", async () => {
    await h.db.insert(jiraProjects).values({ id: 'P1', key: 'P1', name: 'P1', rawJson: '{}' });
    await h.db.insert(jiraBoards).values({ id: 300, name: 'B', type: 'kanban', rawJson: '{}' });
    // Single column with two statuses mapping to different categories.
    await h.db
      .insert(jiraBoardColumns)
      .values([{ boardId: 300, ordinal: 0, name: 'Workbench', statusIdsJson: '["10","11"]' }]);
    await h.db.insert(jiraIssues).values([
      {
        id: 'A',
        key: 'P1-A',
        projectId: 'P1',
        statusId: '10',
        statusCategoryKey: 'indeterminate',
        created: '2026-04-01T00:00:00.000Z',
        updated: '2026-04-01T00:00:00.000Z',
        rawJson: '{}',
      },
      {
        id: 'B',
        key: 'P1-B',
        projectId: 'P1',
        statusId: '11',
        statusCategoryKey: 'done',
        created: '2026-04-01T00:00:00.000Z',
        updated: '2026-04-01T00:00:00.000Z',
        rawJson: '{}',
      },
    ]);
    const r = await computeTimeInStatus(h.db, scope(), 300);
    const workbench = r.perColumn.find((c) => c.column === 'Workbench');
    expect(workbench?.statusCategory).toBe('mixed');
  });

  it('assigns role=terminal via auto-fallback for done-category columns', async () => {
    const boardId = await seedBoardAndProject();
    await h.db.insert(jiraIssues).values({
      id: 'IDone2',
      key: 'P1-99',
      projectId: 'P1',
      statusId: '3',
      statusCategoryKey: 'done',
      created: '2026-04-01T00:00:00.000Z',
      updated: '2026-04-02T00:00:00.000Z',
      rawJson: '{}',
    });
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId);
    const done = r.perColumn.find((c) => c.column === 'Done');
    expect(done?.role).toBe('terminal');
    expect(done?.roleSource).toBe('auto');
  });

  it('assigns role=active-work via fallback for indeterminate category (flagged)', async () => {
    const boardId = await seedBoardAndProject();
    await h.db.insert(jiraIssues).values({
      id: 'IProg',
      key: 'P1-100',
      projectId: 'P1',
      statusId: '2',
      statusCategoryKey: 'indeterminate',
      created: '2026-04-01T00:00:00.000Z',
      updated: '2026-04-02T00:00:00.000Z',
      rawJson: '{}',
    });
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId);
    const inProg = r.perColumn.find((c) => c.column === 'In Progress');
    expect(inProg?.role).toBe('active-work');
    // Fallback, not config — UI should nudge the user to declare explicit roles.
    expect(inProg?.roleSource).toBe('fallback');
  });

  it('config columnRoles override auto-detection with exact name match', async () => {
    const boardId = await seedBoardAndProject();
    await h.db.insert(jiraIssues).values({
      id: 'IProg2',
      key: 'P1-101',
      projectId: 'P1',
      statusId: '2',
      statusCategoryKey: 'indeterminate',
      created: '2026-04-01T00:00:00.000Z',
      updated: '2026-04-02T00:00:00.000Z',
      rawJson: '{}',
    });
    const flowCfg: FlowConfig = {
      columnRoles: [
        {
          match: { board: 'B', name: 'In Progress' },
          role: 'gate',
          rationale: 'waits for something',
        },
      ],
    };
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId, flowCfg);
    const inProg = r.perColumn.find((c) => c.column === 'In Progress');
    expect(inProg?.role).toBe('gate');
    expect(inProg?.roleSource).toBe('config');
  });

  it('config columnRoles match via namePattern regex', async () => {
    const boardId = await seedBoardAndProject();
    await h.db.insert(jiraIssues).values({
      id: 'IDoneP',
      key: 'P1-102',
      projectId: 'P1',
      statusId: '1',
      statusCategoryKey: 'new',
      created: '2026-04-01T00:00:00.000Z',
      updated: '2026-04-02T00:00:00.000Z',
      rawJson: '{}',
    });
    const flowCfg: FlowConfig = {
      columnRoles: [{ match: { namePattern: '^To\\s+Do$' }, role: 'backlog' }],
    };
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId, flowCfg);
    const todo = r.perColumn.find((c) => c.column === 'To Do');
    expect(todo?.role).toBe('backlog');
    expect(todo?.roleSource).toBe('config');
  });

  it('first-match-wins across multiple rules', async () => {
    const boardId = await seedBoardAndProject();
    const flowCfg: FlowConfig = {
      columnRoles: [
        { match: { name: 'Done' }, role: 'gate' }, // wins
        { match: { namePattern: '.*' }, role: 'active-work' },
      ],
    };
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId, flowCfg);
    const done = r.perColumn.find((c) => c.column === 'Done');
    expect(done?.role).toBe('gate');
    expect(done?.roleSource).toBe('config');
  });

  it('openIntervals counts dwells that were truncated at scope.to', async () => {
    const boardId = await seedBoardAndProject();
    // One closed transition (enters + leaves within window), one open (no next transition).
    await h.db.insert(jiraIssues).values([
      {
        id: 'IClosed',
        key: 'P1-10',
        projectId: 'P1',
        statusId: '3',
        created: '2026-04-01T00:00:00.000Z',
        updated: '2026-04-06T00:00:00.000Z',
        rawJson: '{}',
      },
      {
        id: 'IOpen',
        key: 'P1-11',
        projectId: 'P1',
        statusId: '2',
        created: '2026-04-14T00:00:00.000Z',
        updated: '2026-04-15T00:00:00.000Z',
        rawJson: '{}',
      },
    ]);
    await h.db.insert(jiraIssueChangelog).values([
      // IClosed: enters In Progress 04-05, leaves 04-06 → closed
      {
        id: 'CLA',
        issueId: 'IClosed',
        created: '2026-04-05T00:00:00.000Z',
        itemsJson: JSON.stringify([{ field: 'status', from: '1', to: '2' }]),
        rawJson: '{}',
      },
      {
        id: 'CLB',
        issueId: 'IClosed',
        created: '2026-04-06T00:00:00.000Z',
        itemsJson: JSON.stringify([{ field: 'status', from: '2', to: '3' }]),
        rawJson: '{}',
      },
      // IOpen: enters In Progress 04-15, never leaves → open (truncated at scope.to)
      {
        id: 'CLC',
        issueId: 'IOpen',
        created: '2026-04-15T00:00:00.000Z',
        itemsJson: JSON.stringify([{ field: 'status', from: '1', to: '2' }]),
        rawJson: '{}',
      },
    ]);
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId);
    const inProg = r.perColumn.find((c) => c.column === 'In Progress');
    expect(inProg?.n).toBe(2);
    expect(inProg?.openIntervals).toBe(1);
  });

  it('still-open dwell is window-truncated, not absent', async () => {
    const boardId = await seedBoardAndProject();
    // Issue enters In Progress on 04-15 and never leaves; scope.to = 04-30.
    // Should contribute (04-30 - 04-15 = 15 days = 1296000s) to In Progress dist.
    await h.db.insert(jiraIssues).values({
      id: 'I2',
      key: 'P1-2',
      projectId: 'P1',
      statusId: '2',
      created: '2026-04-14T00:00:00.000Z',
      updated: '2026-04-15T00:00:00.000Z',
      rawJson: '{}',
    });
    await h.db.insert(jiraIssueChangelog).values({
      id: 'CL3',
      issueId: 'I2',
      created: '2026-04-15T00:00:00.000Z',
      itemsJson: JSON.stringify([{ field: 'status', from: '1', to: '2' }]),
      rawJson: '{}',
    });
    const r = await computeTimeInStatus(h.db, scope({ boardId }), boardId);
    const inProg = r.perColumn.find((c) => c.column === 'In Progress');
    expect(inProg?.n).toBe(1);
    expect(inProg?.dist.p50).toBe(15 * 86400);
  });
});
