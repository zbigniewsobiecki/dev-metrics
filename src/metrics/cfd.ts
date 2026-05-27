import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  jiraBoardColumns,
  jiraBoards,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import { createChildLogger } from '../util/logger.js';
import type { MetricScope } from './scope.js';
import { parseStatusTransitions } from './status-history.js';

const log = createChildLogger({ component: 'metric-cfd' });

export interface CfdColumnInfo {
  ordinal: number;
  name: string;
  statusIds: string[];
}

export interface CfdBucket {
  /** Bucket day as ISO 8601 (start-of-day UTC). */
  day: string;
  /** Issue count per column name at this bucket day. */
  counts: Record<string, number>;
}

export interface CfdResult {
  boardId: number | null;
  boardName: string | null;
  columns: CfdColumnInfo[];
  buckets: CfdBucket[];
  /** Total issues considered (project-scoped). */
  n: number;
  prereq: { ok: boolean; reason?: string };
}

const DAY_MS = 86400 * 1000;

/**
 * Cumulative Flow Diagram: stacked-area visualisation of issue counts in each
 * board column over time. Reconstructs each issue's status as-of the bucket day
 * by walking `jira_issue_changelog` (field=status) back to the most recent
 * transition.
 *
 * Returns prereq.ok=false when the board has no column configuration ingested —
 * the UI then renders a "needs board configuration" warning per spec.
 *
 * Bucket granularity is 1 day if scope window ≤ 60 days, else 7 days.
 */
export async function computeCfd(db: Db, scope: MetricScope, boardId: number): Promise<CfdResult> {
  // 1. Resolve board metadata + columns.
  const [board] = await db
    .select({ id: jiraBoards.id, name: jiraBoards.name })
    .from(jiraBoards)
    .where(eq(jiraBoards.id, boardId))
    .limit(1);

  if (!board) {
    return {
      boardId: null,
      boardName: null,
      columns: [],
      buckets: [],
      n: 0,
      prereq: { ok: false, reason: `board ${boardId} not found in jira_boards` },
    };
  }

  const columnRows = await db
    .select({
      ordinal: jiraBoardColumns.ordinal,
      name: jiraBoardColumns.name,
      statusIdsJson: jiraBoardColumns.statusIdsJson,
    })
    .from(jiraBoardColumns)
    .where(eq(jiraBoardColumns.boardId, boardId))
    .orderBy(asc(jiraBoardColumns.ordinal));

  if (columnRows.length === 0) {
    return {
      boardId: board.id,
      boardName: board.name,
      columns: [],
      buckets: [],
      n: 0,
      prereq: {
        ok: false,
        reason:
          'no board column configuration ingested — sync may have failed to fetch /board/{id}/configuration (often 403 on Scrum boards without admin access)',
      },
    };
  }

  const columns: CfdColumnInfo[] = columnRows.map((c) => {
    let statusIds: string[] = [];
    try {
      const parsed = JSON.parse(c.statusIdsJson);
      if (Array.isArray(parsed)) statusIds = parsed.map(String);
    } catch (err) {
      log.warn(
        { err, boardId, columnName: c.name },
        'malformed status_ids_json on jira_board_columns row',
      );
    }
    return { ordinal: c.ordinal, name: c.name, statusIds };
  });

  // Status-id → column name lookup. Status appearing in multiple columns goes
  // to the FIRST column it appears in (column ordering already enforced above).
  const statusToColumn = new Map<string, string>();
  for (const col of columns) {
    for (const sid of col.statusIds) {
      if (!statusToColumn.has(sid)) statusToColumn.set(sid, col.name);
    }
  }

  // 2. Scope: which Jira projects?
  const projRows = scope.jiraProjects?.length
    ? await db
        .select({ id: jiraProjects.id })
        .from(jiraProjects)
        .where(inArray(jiraProjects.key, scope.jiraProjects))
    : await db.select({ id: jiraProjects.id }).from(jiraProjects);
  const projectIds = projRows.map((p) => p.id);

  if (projectIds.length === 0) {
    return {
      boardId: board.id,
      boardName: board.name,
      columns,
      buckets: [],
      n: 0,
      prereq: { ok: true },
    };
  }

  // 3. Load issues and their status transitions.
  const issueRows = await db
    .select({
      id: jiraIssues.id,
      created: jiraIssues.created,
      statusId: jiraIssues.statusId,
    })
    .from(jiraIssues)
    .where(and(inArray(jiraIssues.projectId, projectIds), lte(jiraIssues.created, scope.to)));

  const issueIds = issueRows.map((i) => i.id);
  if (issueIds.length === 0) {
    return {
      boardId: board.id,
      boardName: board.name,
      columns,
      buckets: [],
      n: 0,
      prereq: { ok: true },
    };
  }

  const changelogRows = await db
    .select({
      issueId: jiraIssueChangelog.issueId,
      created: jiraIssueChangelog.created,
      itemsJson: jiraIssueChangelog.itemsJson,
    })
    .from(jiraIssueChangelog)
    .where(
      and(
        inArray(jiraIssueChangelog.issueId, issueIds),
        gte(jiraIssueChangelog.created, '1970-01-01T00:00:00.000Z'),
        lte(jiraIssueChangelog.created, scope.to),
      ),
    );

  // 4. For each issue, build a sorted list of status transitions in window
  // via the shared parser. Each entry captures both `from` and `to` so we can
  // infer the issue's initial status (the first transition's `from`) for
  // buckets that precede any transition.
  const rowsByIssue = new Map<string, Array<{ created: string; itemsJson: string }>>();
  for (const cl of changelogRows) {
    const arr = rowsByIssue.get(cl.issueId) ?? [];
    arr.push({ created: cl.created, itemsJson: cl.itemsJson });
    rowsByIssue.set(cl.issueId, arr);
  }
  const transitionsByIssue = new Map<
    string,
    Array<{ ts: string; fromId: string | null; toId: string }>
  >();
  for (const [issueId, rows] of rowsByIssue) {
    const parsed = parseStatusTransitions(rows);
    transitionsByIssue.set(
      issueId,
      parsed.map((t) => ({ ts: t.ts, fromId: t.fromId, toId: t.toId })),
    );
  }

  // 5. Build buckets — daily if ≤60 days, weekly otherwise.
  const fromMs = new Date(scope.from).getTime();
  const toMs = new Date(scope.to).getTime();
  const spanDays = Math.ceil((toMs - fromMs) / DAY_MS);
  const stepDays = spanDays <= 60 ? 1 : 7;
  const buckets: CfdBucket[] = [];

  for (let cursor = fromMs; cursor < toMs; cursor += stepDays * DAY_MS) {
    const dayIso = new Date(cursor).toISOString();
    const counts: Record<string, number> = {};
    for (const col of columns) counts[col.name] = 0;

    for (const issue of issueRows) {
      // Issue must already exist by the bucket day.
      if (issue.created > dayIso) continue;
      // Find the most recent transition at or before this day.
      const trans = transitionsByIssue.get(issue.id) ?? [];
      let statusId: string | null = null;
      for (const t of trans) {
        if (t.ts <= dayIso) statusId = t.toId;
        else break;
      }
      // No transition before this day → use the issue's initial status.
      // If there's a future transition, the issue's initial status was that
      // transition's `from` value. Otherwise fall back to the current statusId
      // (issues with no changelog at all stay in their current status).
      if (statusId === null) {
        if (trans.length > 0 && trans[0]?.fromId) {
          statusId = trans[0].fromId;
        } else {
          statusId = issue.statusId ?? null;
        }
      }
      if (statusId === null) continue;
      const colName = statusToColumn.get(statusId);
      if (!colName) continue; // status not on this board
      counts[colName] = (counts[colName] ?? 0) + 1;
    }
    buckets.push({ day: dayIso, counts });
  }

  return {
    boardId: board.id,
    boardName: board.name,
    columns,
    buckets,
    n: issueRows.length,
    prereq: { ok: true },
  };
}
