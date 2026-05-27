import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseHandle, openDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { jiraBoards, jiraProjects, jiraSprints } from '../../db/schema.js';
import type { JiraClient } from '../client.js';
import { ingestSprintsForBoard } from './sprints.js';

let h: DatabaseHandle;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dm-ingest-sprints-'));
  await runMigrations(join(dir, 't.db'));
  h = await openDatabase(join(dir, 't.db'));
  await h.db.insert(jiraProjects).values({ id: 'P1', key: 'ACME', name: 'Acme', rawJson: '{}' });
  // Boards 100 and 200 exist locally; 999 never will.
  await h.db.insert(jiraBoards).values([
    { id: 100, name: 'Current scrum board', type: 'scrum', projectId: 'P1', rawJson: '{}' },
    { id: 200, name: 'Secondary scrum board', type: 'scrum', projectId: 'P1', rawJson: '{}' },
  ]);
});
afterEach(() => h.close());

/** Minimal JiraClient-shaped stub that returns a canned sprint page. */
function stubClient(sprints: Array<Record<string, unknown>>): JiraClient {
  return {
    request: async () => ({ isLast: true, values: sprints }),
    // Other methods unused in this path.
  } as unknown as JiraClient;
}

describe('ingestSprintsForBoard — originBoardId resolution', () => {
  it("falls back to the iterating boardId when the API's originBoardId points to an unknown board", async () => {
    const client = stubClient([
      {
        id: 777,
        name: 'ACME Sprint 100',
        state: 'closed',
        startDate: '2026-01-01T00:00:00.000Z',
        endDate: '2026-01-14T00:00:00.000Z',
        originBoardId: 999, // not in jira_boards
      },
    ]);
    await ingestSprintsForBoard(client, h.db, 100);
    const [row] = await h.db.select().from(jiraSprints);
    expect(row?.id).toBe(777);
    expect(row?.originBoardId).toBe(100); // fall back to the iterating boardId
  });

  it('relinks a previously-orphaned sprint row on re-sync (onConflictDoUpdate sets originBoardId)', async () => {
    // Pre-insert the orphan: sprint exists with origin_board_id = NULL
    // (current prod-DB state for 217 of 221 Acme sprints).
    await h.db.insert(jiraSprints).values({
      id: 888,
      originBoardId: null,
      name: 'ACME Sprint 888',
      state: 'closed',
      startDate: '2026-02-01T00:00:00.000Z',
      endDate: '2026-02-14T00:00:00.000Z',
      rawJson: '{}',
    });

    const client = stubClient([
      {
        id: 888,
        name: 'ACME Sprint 888',
        state: 'closed',
        startDate: '2026-02-01T00:00:00.000Z',
        endDate: '2026-02-14T00:00:00.000Z',
        originBoardId: 999, // still unknown; fallback kicks in
      },
    ]);
    await ingestSprintsForBoard(client, h.db, 100);

    const [row] = await h.db.select().from(jiraSprints);
    expect(row?.id).toBe(888);
    expect(row?.originBoardId).toBe(100); // orphan relinked
  });

  it("prefers the API's originBoardId when it resolves to a known board (happy path unchanged)", async () => {
    const client = stubClient([
      {
        id: 555,
        name: 'ACME Sprint 55',
        state: 'active',
        startDate: '2026-03-01T00:00:00.000Z',
        endDate: '2026-03-14T00:00:00.000Z',
        originBoardId: 200, // board 200 IS in jira_boards
      },
    ]);
    // Iterating a DIFFERENT board (100) — the API's assertion should still win.
    await ingestSprintsForBoard(client, h.db, 100);
    const [row] = await h.db.select().from(jiraSprints);
    expect(row?.originBoardId).toBe(200);
  });
});
