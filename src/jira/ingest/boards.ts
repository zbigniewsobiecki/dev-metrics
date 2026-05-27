import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { jiraBoardColumns, jiraBoards } from '../../db/schema.js';
import { createChildLogger } from '../../util/logger.js';
import type { JiraClient } from '../client.js';

const log = createChildLogger({ component: 'jira-ingest-boards' });

interface BoardPage {
  isLast: boolean;
  nextPage?: string;
  values: Array<{
    id: number;
    name: string;
    type: string;
    location?: { projectId?: number | string };
    filter?: { id: string };
  }>;
}

interface BoardConfig {
  id: number;
  name: string;
  type: string;
  filter?: { id: string };
  columnConfig?: {
    columns: Array<{
      name: string;
      statuses: Array<{ id: string }>;
      min?: number;
      max?: number;
    }>;
  };
}

export async function ingestBoardsForProject(
  client: JiraClient,
  db: Db,
  projectKey: string,
  projectId: string,
): Promise<number[]> {
  const ids: number[] = [];
  let startAt = 0;
  while (true) {
    const page = await client.request<BoardPage>('/board', {
      api: 'agile',
      query: { projectKeyOrId: projectKey, startAt, maxResults: 50 },
    });
    for (const b of page.values) {
      await db
        .insert(jiraBoards)
        .values({
          id: b.id,
          name: b.name,
          type: b.type,
          projectId,
          filterId: b.filter?.id ? Number(b.filter.id) : null,
          rawJson: JSON.stringify(b),
        })
        .onConflictDoUpdate({
          target: jiraBoards.id,
          set: {
            name: b.name,
            type: b.type,
            projectId,
            filterId: b.filter?.id ? Number(b.filter.id) : null,
            rawJson: JSON.stringify(b),
          },
        });
      ids.push(b.id);
    }
    if (page.isLast || page.values.length === 0) break;
    startAt += page.values.length;
  }
  return ids;
}

export async function ingestBoardConfiguration(
  client: JiraClient,
  db: Db,
  boardId: number,
): Promise<void> {
  try {
    const cfg = await client.request<BoardConfig>(`/board/${boardId}/configuration`, {
      api: 'agile',
    });
    // Refresh columns atomically (delete-then-insert for this board).
    await db.delete(jiraBoardColumns).where(eq(jiraBoardColumns.boardId, boardId));
    const cols = cfg.columnConfig?.columns ?? [];
    let ordinal = 0;
    for (const c of cols) {
      await db.insert(jiraBoardColumns).values({
        boardId,
        ordinal,
        name: c.name,
        statusIdsJson: JSON.stringify((c.statuses ?? []).map((s) => s.id)),
        minWip: c.min ?? null,
        maxWip: c.max ?? null,
      });
      ordinal += 1;
    }
  } catch (err) {
    log.debug({ err, boardId }, 'board configuration not accessible (likely 403)');
  }
}
