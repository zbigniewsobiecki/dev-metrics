import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { jiraBoards, jiraSprints } from '../../db/schema.js';
import { toUtcIsoOrNull } from '../../util/dates.js';
import type { JiraClient } from '../client.js';

interface SprintPage {
  isLast: boolean;
  values: Array<{
    id: number;
    name: string;
    state?: string;
    goal?: string;
    startDate?: string;
    endDate?: string;
    completeDate?: string;
    createdDate?: string;
    originBoardId?: number;
  }>;
}

export async function ingestSprintsForBoard(
  client: JiraClient,
  db: Db,
  boardId: number,
): Promise<number> {
  let total = 0;
  let startAt = 0;
  while (true) {
    const page = await client
      .request<SprintPage>(`/board/${boardId}/sprint`, {
        api: 'agile',
        query: { state: 'future,active,closed', startAt, maxResults: 50 },
      })
      .catch(() => ({ isLast: true, values: [] }) as SprintPage); // boards without sprint capability
    for (const s of page.values) {
      // Prefer the API's assertion (originBoardId) when it resolves to a board
      // we have stored. Otherwise fall back to the board we're iterating — we
      // fetched this sprint via /board/{boardId}/sprint, so Jira currently
      // associates it with `boardId` even if its historical origin board has
      // been deleted or renamed. The fallback is never null (we got `boardId`
      // from a call-site that is iterating a known board).
      let resolvedBoardId: number = boardId;
      if (s.originBoardId && s.originBoardId !== boardId) {
        const [existing] = await db
          .select({ id: jiraBoards.id })
          .from(jiraBoards)
          .where(eq(jiraBoards.id, s.originBoardId))
          .limit(1);
        if (existing) resolvedBoardId = existing.id;
      }

      const startIso = toUtcIsoOrNull(s.startDate);
      const endIso = toUtcIsoOrNull(s.endDate);
      const completeIso = toUtcIsoOrNull(s.completeDate);
      const createdIso = toUtcIsoOrNull(s.createdDate);
      await db
        .insert(jiraSprints)
        .values({
          id: s.id,
          originBoardId: resolvedBoardId,
          name: s.name,
          state: s.state ?? null,
          goal: s.goal ?? null,
          startDate: startIso,
          endDate: endIso,
          completeDate: completeIso,
          createdDate: createdIso,
          rawJson: JSON.stringify(s),
        })
        .onConflictDoUpdate({
          target: jiraSprints.id,
          set: {
            originBoardId: resolvedBoardId,
            name: s.name,
            state: s.state ?? null,
            goal: s.goal ?? null,
            startDate: startIso,
            endDate: endIso,
            completeDate: completeIso,
            rawJson: JSON.stringify(s),
          },
        });
      total += 1;
    }
    if (page.isLast || page.values.length === 0) break;
    startAt += page.values.length;
  }
  return total;
}
