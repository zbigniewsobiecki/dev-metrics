import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { quantile } from 'simple-statistics';
import type { Db } from '../db/client.js';
import {
  jiraBoards,
  jiraIssueChangelog,
  jiraIssues,
  jiraProjects,
  jiraSprintReports,
  jiraSprints,
} from '../db/schema.js';
import type { MetricScope } from './scope.js';

/**
 * Small-sample guard. Below this threshold, the sprint is operating as flow
 * (tiny committed scope with heavy mid-sprint adds/removes) and any say-do
 * ratio we compute would be dominated by noise or by the Math.min(1, …)
 * clamp. Pragmatic choice; revisit if teams land here frequently.
 */
const MIN_COMMITTED_FOR_SAYDO = 5;

export interface SprintScopeChange {
  added: number;
  removed: number;
  reEstimated: number;
}

export interface SprintRow {
  id: number;
  name: string;
  state: string | null;
  startDate: string | null;
  endDate: string | null;
  committed: number;
  completed: number;
  sayDoRatio: number | null;
  scopeChange: SprintScopeChange;
  prereq: { ok: boolean; reason?: string };
}

export interface SprintsResult {
  sprints: SprintRow[];
  summary: {
    medianRatio: number | null;
    n: number;
  };
}

/**
 * Parse a Jira Sprint changelog `from` / `to` value into a Set of sprint IDs.
 * Values look like "1895, 1919, 1932" — comma-separated with optional spaces.
 * Empty / undefined → empty set.
 */
function parseSprintIds(value: string | null | undefined): Set<number> {
  if (!value) return new Set();
  const out = new Set<number>();
  for (const part of value.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const n = Number(trimmed);
    if (!Number.isNaN(n)) out.add(n);
  }
  return out;
}

interface SprintTransition {
  ts: string;
  from: Set<number>;
  to: Set<number>;
}

/**
 * Sprint say-do ratio (committed-at-start vs completed-at-end) + scope-change
 * decomposition (added / removed / re-estimated) per closed sprint whose
 * endDate falls within the scope window.
 *
 * Industry benchmark (per spec research): healthy planning is ≥70% commit-done
 * ratio; <60% indicates poor planning or scope churn.
 */
export async function computeSprints(db: Db, scope: MetricScope): Promise<SprintsResult> {
  // Resolve project scope.
  const projRows = scope.jiraProjects?.length
    ? await db
        .select({ id: jiraProjects.id })
        .from(jiraProjects)
        .where(inArray(jiraProjects.key, scope.jiraProjects))
    : await db.select({ id: jiraProjects.id }).from(jiraProjects);
  const projectIds = projRows.map((p) => p.id);

  if (projectIds.length === 0) {
    return { sprints: [], summary: { medianRatio: null, n: 0 } };
  }

  // Closed sprints whose effective close-date falls within the window.
  // We prefer `complete_date` (when the PO clicked "Complete Sprint") and fall
  // back to `end_date` (the scheduled close). Sprints are often completed days
  // after their scheduled end; using end_date alone silently drops those.
  const effectiveClose = sql`COALESCE(${jiraSprints.completeDate}, ${jiraSprints.endDate})`;
  const baseSelect = {
    id: jiraSprints.id,
    name: jiraSprints.name,
    state: jiraSprints.state,
    startDate: jiraSprints.startDate,
    endDate: jiraSprints.endDate,
    completeDate: jiraSprints.completeDate,
  };
  const sprintRows = scope.jiraProjects?.length
    ? await db
        .select(baseSelect)
        .from(jiraSprints)
        .innerJoin(jiraBoards, eq(jiraSprints.originBoardId, jiraBoards.id))
        .where(
          and(
            eq(jiraSprints.state, 'closed'),
            inArray(jiraBoards.projectId, projectIds),
            gte(effectiveClose, scope.from),
            lte(effectiveClose, scope.to),
          ),
        )
        .orderBy(asc(jiraSprints.endDate))
    : await db
        .select(baseSelect)
        .from(jiraSprints)
        .where(
          and(
            eq(jiraSprints.state, 'closed'),
            gte(effectiveClose, scope.from),
            lte(effectiveClose, scope.to),
          ),
        )
        .orderBy(asc(jiraSprints.endDate));

  if (sprintRows.length === 0) {
    return { sprints: [], summary: { medianRatio: null, n: 0 } };
  }

  // Pull every Sprint-field changelog entry for issues in scope. We need to
  // know which issue belongs to which sprint at the sprint's startDate, and
  // which left or joined later.
  const allChangelog = await db
    .select({
      issueId: jiraIssueChangelog.issueId,
      created: jiraIssueChangelog.created,
      itemsJson: jiraIssueChangelog.itemsJson,
      // Joined columns for the issue we need:
      projectId: jiraIssues.projectId,
      statusCategoryKey: jiraIssues.statusCategoryKey,
      resolutiondate: jiraIssues.resolutiondate,
    })
    .from(jiraIssueChangelog)
    .innerJoin(jiraIssues, eq(jiraIssues.id, jiraIssueChangelog.issueId))
    .where(
      and(
        inArray(jiraIssues.projectId, projectIds),
        sql`${jiraIssueChangelog.itemsJson} LIKE '%"field":"Sprint"%'`,
      ),
    );

  // Build per-issue chronological sprint transitions.
  const transitionsByIssue = new Map<string, SprintTransition[]>();
  const issueMeta = new Map<
    string,
    { statusCategoryKey: string | null; resolutiondate: string | null }
  >();
  for (const row of allChangelog) {
    let items: Array<{ field?: string; from?: string; to?: string }> = [];
    try {
      items = JSON.parse(row.itemsJson);
    } catch {
      continue;
    }
    for (const item of items) {
      if (item.field !== 'Sprint') continue;
      const t: SprintTransition = {
        ts: row.created,
        from: parseSprintIds(item.from),
        to: parseSprintIds(item.to),
      };
      const arr = transitionsByIssue.get(row.issueId) ?? [];
      arr.push(t);
      transitionsByIssue.set(row.issueId, arr);
    }
    issueMeta.set(row.issueId, {
      statusCategoryKey: row.statusCategoryKey,
      resolutiondate: row.resolutiondate,
    });
  }
  for (const arr of transitionsByIssue.values()) arr.sort((a, b) => (a.ts < b.ts ? -1 : 1));

  // Story Points changelog for re-estimated detection.
  const storyPointsChangelog = await db
    .select({
      issueId: jiraIssueChangelog.issueId,
      created: jiraIssueChangelog.created,
      itemsJson: jiraIssueChangelog.itemsJson,
    })
    .from(jiraIssueChangelog)
    .innerJoin(jiraIssues, eq(jiraIssues.id, jiraIssueChangelog.issueId))
    .where(
      and(
        inArray(jiraIssues.projectId, projectIds),
        sql`${jiraIssueChangelog.itemsJson} LIKE '%"field":"Story Points"%'`,
      ),
    );

  // Source-of-truth snapshots from Jira's own sprint-report endpoint. When a
  // row exists for a sprint, we report exactly what Jira would show in its
  // Reports UI rather than the changelog-reconstruction approximation.
  const snapshotRows = await db
    .select({
      sprintId: jiraSprintReports.sprintId,
      completed: jiraSprintReports.completedCount,
      notCompleted: jiraSprintReports.notCompletedCount,
      punted: jiraSprintReports.puntedCount,
      addedDuring: jiraSprintReports.addedDuringSprintCount,
    })
    .from(jiraSprintReports)
    .where(
      inArray(
        jiraSprintReports.sprintId,
        sprintRows.map((s) => s.id),
      ),
    );
  const snapshotBySprintId = new Map(snapshotRows.map((r) => [r.sprintId, r]));

  const rows: SprintRow[] = [];
  for (const sprint of sprintRows) {
    const start = sprint.startDate;
    const end = sprint.endDate;
    // Completion boundary uses the actual close (completeDate) when present, so
    // issues resolved between scheduled endDate and actual completeDate still
    // count as completed.
    if (!start || !end) {
      rows.push({
        id: sprint.id,
        name: sprint.name,
        state: sprint.state,
        startDate: start,
        endDate: end,
        committed: 0,
        completed: 0,
        sayDoRatio: null,
        scopeChange: { added: 0, removed: 0, reEstimated: 0 },
        prereq: { ok: false, reason: 'sprint missing startDate or endDate' },
      });
      continue;
    }

    // Completion boundary uses the actual close (completeDate) when present, so
    // issues resolved between scheduled endDate and actual completeDate still
    // count as completed.
    const effectiveEnd: string = sprint.completeDate ?? end;

    // Prefer the Jira sprint-report snapshot when we have one.
    const snap = snapshotBySprintId.get(sprint.id);
    if (snap) {
      // Committed-at-start = allAtClose + punted − added
      //   allAtClose = completed + notCompleted (issuesCompletedInAnotherSprint
      //   is counted separately and is tiny; we mirror Jira's in-UI math).
      // Clamp to ≥ 0: when added > allAtClose + punted (chaotic sprint operated
      // as flow), raw math can go negative.
      const allAtClose = snap.completed + snap.notCompleted;
      const rawCommitted = allAtClose + snap.punted - snap.addedDuring;
      const committedAtStart = Math.max(0, rawCommitted);
      // Sprints with too few committed issues at start (e.g. ACME Sprint 215:
      // committed-at-start = 1 with 309 adds mid-sprint) report a misleading
      // 100% say-do. Flag them inconclusive instead.
      const conclusive = committedAtStart >= MIN_COMMITTED_FOR_SAYDO;
      const sayDoRatio = conclusive
        ? Math.min(1, snap.completed / committedAtStart)
        : null;
      // reEstimated: not reported by the sprint-report endpoint; we still count
      // distinct committed-issue Story-Points transitions during the sprint.
      // This requires knowing which issues were committed-at-start, which Jira
      // doesn't return. Conservatively report 0 here and let the caller read
      // `added` / `removed` as the scope-change signal.
      rows.push({
        id: sprint.id,
        name: sprint.name,
        state: sprint.state,
        startDate: start,
        endDate: end,
        committed: committedAtStart,
        completed: snap.completed,
        sayDoRatio,
        scopeChange: { added: snap.addedDuring, removed: snap.punted, reEstimated: 0 },
        prereq: conclusive
          ? { ok: true }
          : {
              ok: false,
              reason:
                'sprint operated as flow — committed scope too small (< 5 issues) to compute say-do',
            },
      });
      continue;
    }

    // Walk every issue's transitions: was the issue in this sprint at `start`?
    // Was it added/removed during the sprint?
    let committed = 0;
    let added = 0;
    let removed = 0;
    let anyTouchedSprint = false;
    const committedIssueIds = new Set<string>();
    for (const [issueId, transitions] of transitionsByIssue) {
      let touchedSprint = false;
      // Determine membership at `start`.
      let wasIn = false;
      for (const t of transitions) {
        if (t.from.has(sprint.id) || t.to.has(sprint.id)) touchedSprint = true;
        if (t.ts <= start) {
          if (t.to.has(sprint.id)) wasIn = true;
          else if (t.from.has(sprint.id) && !t.to.has(sprint.id)) wasIn = false;
        }
      }
      if (wasIn) {
        committed += 1;
        committedIssueIds.add(issueId);
      }
      // Walk transitions after start to detect adds/removes.
      for (const t of transitions) {
        if (t.ts <= start) continue;
        const wasInBefore = t.from.has(sprint.id);
        const isInAfter = t.to.has(sprint.id);
        if (!wasInBefore && isInAfter) added += 1;
        else if (wasInBefore && !isInAfter) removed += 1;
      }
      if (touchedSprint) anyTouchedSprint = true;
    }

    // Sprint with no Sprint-field changelog history at all → committed unknowable.
    if (!anyTouchedSprint) {
      rows.push({
        id: sprint.id,
        name: sprint.name,
        state: sprint.state,
        startDate: start,
        endDate: end,
        committed: 0,
        completed: 0,
        sayDoRatio: null,
        scopeChange: { added: 0, removed: 0, reEstimated: 0 },
        prereq: {
          ok: false,
          reason:
            'no Sprint-field changelog history available — committed-at-start cannot be reconstructed',
        },
      });
      continue;
    }

    // Completed = committed AND statusCategory=done at sprint close.
    let completed = 0;
    for (const issueId of committedIssueIds) {
      const meta = issueMeta.get(issueId);
      if (!meta) continue;
      if (
        meta.statusCategoryKey === 'done' &&
        meta.resolutiondate &&
        meta.resolutiondate <= effectiveEnd
      ) {
        completed += 1;
      }
    }

    const conclusive = committed >= MIN_COMMITTED_FOR_SAYDO;
    const sayDoRatio = conclusive ? Math.min(1, completed / committed) : null;

    // reEstimated: count distinct committed issues whose Story Points changed
    // between sprint.startDate and sprint close (completeDate ?? endDate).
    let reEstimated = 0;
    const reEstimatedSeen = new Set<string>();
    for (const sp of storyPointsChangelog) {
      if (sp.created <= start || sp.created > effectiveEnd) continue;
      if (!committedIssueIds.has(sp.issueId)) continue;
      if (reEstimatedSeen.has(sp.issueId)) continue;
      reEstimatedSeen.add(sp.issueId);
      reEstimated += 1;
    }

    rows.push({
      id: sprint.id,
      name: sprint.name,
      state: sprint.state,
      startDate: start,
      endDate: end,
      committed,
      completed,
      sayDoRatio,
      scopeChange: { added, removed, reEstimated },
      prereq: conclusive
        ? { ok: true }
        : {
            ok: false,
            reason:
              'sprint operated as flow — committed scope too small (< 5 issues) to compute say-do',
          },
    });
  }

  // Summary uses median (not mean) say-do ratio across rows where prereq.ok and ratio is defined.
  const validRatios = rows
    .filter((r) => r.prereq.ok && r.sayDoRatio !== null)
    .map((r) => r.sayDoRatio as number);
  const medianRatio = validRatios.length > 0 ? quantile(validRatios, 0.5) : null;

  return {
    sprints: rows,
    summary: { medianRatio, n: validRatios.length },
  };
}
