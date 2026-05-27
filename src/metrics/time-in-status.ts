import { and, asc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import type { ColumnRole, ColumnRoleEntry, FlowConfig } from '../config/schema.js';
import type { Db } from '../db/client.js';
import {
  jiraBoardColumns,
  jiraBoards,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
} from '../db/schema.js';
import { createChildLogger } from '../util/logger.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';

const log = createChildLogger({ component: 'time-in-status' });

export type StatusCategory = 'new' | 'indeterminate' | 'done' | 'mixed' | null;

/**
 * Runtime role for a column in the Stage-Time visualisation. `'unknown'` is a
 * runtime-only marker when we truly cannot classify (no Jira category + no
 * user config). Users declare the other four in `dev-metrics.config.yaml`.
 */
export type StageRole = ColumnRole | 'unknown';

export type RoleSource = 'config' | 'auto' | 'fallback';

export interface TimeInStatusColumn {
  ordinal: number;
  column: string;
  dist: Distribution;
  n: number;
  /**
   * Aggregated statusCategory across all statuses mapped to this column.
   * `null` when no issues have yet held any of this column's statuses.
   * `mixed` when this column's statuses span more than one Jira category.
   */
  statusCategory: StatusCategory;
  /**
   * How many of the `n` dwell samples were still open at scope.to (truncated
   * rather than closed by a next transition). Tells the UI that part of the
   * distribution is "age of work currently in flight", not closed throughput.
   */
  openIntervals: number;
  /**
   * Flow role — drives the chart's visual treatment and bottleneck selection.
   * Computed from user config first, then an auto/fallback ladder based on
   * Jira's statusCategory.
   */
  role: StageRole;
  /**
   * Provenance of `role`:
   *  - 'config'   — explicit user rule matched.
   *  - 'auto'     — inferred from `statusCategory` with high confidence
   *                 (done → terminal, new → backlog).
   *  - 'fallback' — inferred with low confidence (indeterminate → active-work,
   *                 or null → unknown). UI should nudge user to declare it.
   */
  roleSource: RoleSource;
  /** Optional human-authored rationale from the matched config entry. */
  rationale?: string;
}

/**
 * Role resolution — first-match-wins against user config, then an
 * auto/fallback ladder keyed on Jira's statusCategory. `roleSource` records
 * provenance so the UI can flag inferred rows and nudge users to configure.
 */
function resolveRole(
  columnName: string,
  boardName: string | null,
  category: StatusCategory,
  rules: ColumnRoleEntry[],
): { role: StageRole; source: RoleSource; rationale?: string } {
  for (const entry of rules) {
    const m = entry.match;
    if (m.board && boardName && m.board !== boardName) continue;
    if (m.name && m.name !== columnName) continue;
    if (m.namePattern) {
      try {
        const re = new RegExp(m.namePattern);
        if (!re.test(columnName)) continue;
      } catch (err) {
        log.warn(
          { pattern: m.namePattern, err },
          'invalid column-role namePattern — skipping rule',
        );
        continue;
      }
    }
    return { role: entry.role, source: 'config', rationale: entry.rationale };
  }
  // Auto/fallback ladder — only the high-confidence mappings are 'auto'.
  if (category === 'done') return { role: 'terminal', source: 'auto' };
  if (category === 'new') return { role: 'backlog', source: 'auto' };
  if (category === 'indeterminate') return { role: 'active-work', source: 'fallback' };
  return { role: 'unknown', source: 'fallback' };
}

export interface TimeInStatusResult {
  boardId: number | null;
  boardName: string | null;
  perColumn: TimeInStatusColumn[];
  prereq: { ok: boolean; reason?: string };
}

/**
 * Per-column dwell-time distribution. For each transition INTO a column, the
 * dwell time is `next_transition_ts - enter_ts` (or `scope.to - enter_ts` for
 * still-open dwells, so long-blocked tickets aren't silently absent from the
 * distribution).
 */
export async function computeTimeInStatus(
  db: Db,
  scope: MetricScope,
  boardId: number,
  flowCfg?: FlowConfig,
): Promise<TimeInStatusResult> {
  const roleRules = flowCfg?.columnRoles ?? [];
  const [board] = await db
    .select({ id: jiraBoards.id, name: jiraBoards.name })
    .from(jiraBoards)
    .where(eq(jiraBoards.id, boardId))
    .limit(1);

  if (!board) {
    return {
      boardId: null,
      boardName: null,
      perColumn: [],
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
      perColumn: [],
      prereq: {
        ok: false,
        reason: 'no board column configuration ingested',
      },
    };
  }

  // status-id → column name lookup, and column → its status-ids list.
  const statusToColumn = new Map<string, string>();
  const colInfo: Array<{ ordinal: number; name: string; statusIds: string[] }> = [];
  for (const c of columnRows) {
    let ids: string[] = [];
    try {
      const parsed = JSON.parse(c.statusIdsJson);
      if (Array.isArray(parsed)) ids = parsed.map(String);
    } catch {
      // skip malformed
    }
    colInfo.push({ ordinal: c.ordinal, name: c.name, statusIds: ids });
    for (const sid of ids) {
      if (!statusToColumn.has(sid)) statusToColumn.set(sid, c.name);
    }
  }

  // Build statusId → dominant statusCategoryKey lookup for every status ID
  // referenced by ANY column. One round-trip; small result set.
  const allStatusIds = Array.from(
    new Set(colInfo.flatMap((c) => c.statusIds).filter((s) => s.length > 0)),
  );
  const statusIdToCategory = new Map<string, string>();
  if (allStatusIds.length > 0) {
    const rows = await db
      .select({
        statusId: jiraIssues.statusId,
        statusCategoryKey: jiraIssues.statusCategoryKey,
      })
      .from(jiraIssues)
      .where(
        and(inArray(jiraIssues.statusId, allStatusIds), isNotNull(jiraIssues.statusCategoryKey)),
      )
      .groupBy(jiraIssues.statusId, jiraIssues.statusCategoryKey);
    // If a single status ID has multiple categories recorded (shouldn't happen
    // in well-formed Jira data but can during schema drift), pick the first —
    // the per-column mixed-category detection below handles the edge case.
    for (const row of rows) {
      if (!row.statusId || !row.statusCategoryKey) continue;
      if (!statusIdToCategory.has(row.statusId)) {
        statusIdToCategory.set(row.statusId, row.statusCategoryKey);
      }
    }
  }

  function aggregateCategory(statusIds: string[]): StatusCategory {
    const categories = new Set<string>();
    for (const sid of statusIds) {
      const cat = statusIdToCategory.get(sid);
      if (cat) categories.add(cat);
    }
    if (categories.size === 0) return null;
    if (categories.size > 1) return 'mixed';
    const only = [...categories][0] as 'new' | 'indeterminate' | 'done';
    return only;
  }

  // Sparsely track which columns had at least one open (truncated) dwell sample.
  const openCountPerColumn = new Map<string, number>();
  for (const { name } of colInfo) openCountPerColumn.set(name, 0);

  const boardName = board.name;
  function buildRow(
    c: { ordinal: number; name: string; statusIds: string[] },
    samples: number[],
    openCount: number,
  ): TimeInStatusColumn {
    const category = aggregateCategory(c.statusIds);
    const resolved = resolveRole(c.name, boardName, category, roleRules);
    return {
      ordinal: c.ordinal,
      column: c.name,
      dist: percentiles(samples),
      n: samples.length,
      statusCategory: category,
      openIntervals: openCount,
      role: resolved.role,
      roleSource: resolved.source,
      ...(resolved.rationale ? { rationale: resolved.rationale } : {}),
    };
  }

  // scope projects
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
      perColumn: colInfo.map((c) => buildRow(c, [], 0)),
      prereq: { ok: true },
    };
  }

  const issueRows = await db
    .select({ id: jiraIssues.id, created: jiraIssues.created })
    .from(jiraIssues)
    .where(and(inArray(jiraIssues.projectId, projectIds), lte(jiraIssues.created, scope.to)));
  const issueIds = issueRows.map((i) => i.id);

  if (issueIds.length === 0) {
    return {
      boardId: board.id,
      boardName: board.name,
      perColumn: colInfo.map((c) => buildRow(c, [], 0)),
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
      and(inArray(jiraIssueChangelog.issueId, issueIds), lte(jiraIssueChangelog.created, scope.to)),
    );

  // Per-issue chronological transitions.
  type Transition = { ts: string; toId: string };
  const byIssue = new Map<string, Transition[]>();
  for (const cl of changelogRows) {
    let items: Array<{ field?: string; to?: string }> = [];
    try {
      items = JSON.parse(cl.itemsJson);
    } catch {
      continue;
    }
    for (const item of items) {
      if (item.field !== 'status' || !item.to) continue;
      const arr = byIssue.get(cl.issueId) ?? [];
      arr.push({ ts: cl.created, toId: String(item.to) });
      byIssue.set(cl.issueId, arr);
    }
  }
  for (const arr of byIssue.values()) arr.sort((a, b) => (a.ts < b.ts ? -1 : 1));

  // For each transition, compute dwell time INTO that column.
  const samplesPerColumn = new Map<string, number[]>();
  for (const colName of statusToColumn.values()) {
    if (!samplesPerColumn.has(colName)) samplesPerColumn.set(colName, []);
  }

  for (const [, transitions] of byIssue) {
    for (let i = 0; i < transitions.length; i++) {
      const enter = transitions[i];
      if (!enter) continue;
      const colName = statusToColumn.get(enter.toId);
      if (!colName) continue;
      // Only count transitions whose enter is within the scope window.
      if (enter.ts < scope.from || enter.ts >= scope.to) continue;
      const next = transitions[i + 1];
      const exitTs = next ? next.ts : scope.to;
      const dwellMs = new Date(exitTs).getTime() - new Date(enter.ts).getTime();
      if (dwellMs < 0) continue;
      samplesPerColumn.get(colName)?.push(dwellMs / 1000);
      if (!next) {
        openCountPerColumn.set(colName, (openCountPerColumn.get(colName) ?? 0) + 1);
      }
    }
  }

  return {
    boardId: board.id,
    boardName: board.name,
    perColumn: colInfo.map((c) =>
      buildRow(c, samplesPerColumn.get(c.name) ?? [], openCountPerColumn.get(c.name) ?? 0),
    ),
    prereq: { ok: true },
  };
}
