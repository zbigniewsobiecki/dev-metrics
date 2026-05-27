import { and, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import type { Config, GateKind } from '../config/schema.js';
import type { Db } from '../db/client.js';
import { jiraIssueChangelog, jiraIssues, jiraProjects } from '../db/schema.js';
import { classifyStatus } from './classifier.js';
import { type Distribution, percentiles } from './distributions.js';
import type { MetricScope } from './scope.js';
import { walkStatusHistory } from './status-history.js';
import { resolveTeamUserIds } from './team-scope.js';

export const GATE_KINDS: readonly GateKind[] = [
  'code-review',
  'qa',
  'deploy',
  'external-blocker',
  'other',
];

export interface FlowEfficiency {
  value: number | null;
  prereqOk: boolean;
  reason?: string;
  /** Total seconds spent in `active-work` status across all issues in window. */
  activeSeconds: number;
  /** Total seconds spent in `gate` status across all issues in window. */
  gateSeconds: number;
  /** Per-cause breakdown of `gateSeconds`. All five kinds always present. */
  gateBreakdown: Array<{
    kind: GateKind;
    seconds: number;
    /** `seconds / gateSeconds`, or 0 when `gateSeconds` is 0. */
    ratio: number;
  }>;
  /**
   * Companion ratio with `external-blocker` time removed from both numerator
   * and denominator. Lets teams distinguish "we're slow" from "we're blocked".
   */
  valueExcludingExternalBlocker: number | null;
  /**
   * Status names that had non-zero dwell time but matched no classification
   * rule (and had `statusCategoryKey = null`). Surfaced, not silently
   * defaulted — tells the operator what their config is missing.
   */
  unclassifiedStatuses: Array<{ statusName: string; seconds: number }>;
}

export interface FlowResult {
  throughput: Array<{ week: string; count: number }>;
  wipSeries: Array<{ day: string; count: number }>;
  flowEfficiency: FlowEfficiency;
  flowDistribution: Array<{ type: string; count: number; ratio: number }>;
  cycleTime: Distribution;
  littleLaw: { avgWip: number; avgThroughput: number; avgCycleTime: number; consistent: boolean };
}

function weekOf(d: Date): string {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const w = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(w).padStart(2, '0')}`;
}

function dayOf(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const WORK_TYPE_MAP: Record<string, string> = {
  Bug: 'defect',
  Defect: 'defect',
  'Tech Debt': 'debt',
  Debt: 'debt',
  Risk: 'risk',
  Incident: 'defect',
};

function classifyType(issuetype: string | null): string {
  if (!issuetype) return 'feature';
  return WORK_TYPE_MAP[issuetype] ?? 'feature';
}

export async function computeFlow(db: Db, scope: MetricScope, cfg?: Config): Promise<FlowResult> {
  const projectKeys = scope.jiraProjects ?? [];
  let projectIds: string[] = [];
  if (projectKeys.length > 0) {
    const rows = await db
      .select({ id: jiraProjects.id })
      .from(jiraProjects)
      .where(inArray(jiraProjects.key, projectKeys));
    projectIds = rows.map((r) => r.id);
  } else {
    projectIds = (await db.select({ id: jiraProjects.id }).from(jiraProjects)).map((r) => r.id);
  }
  if (projectIds.length === 0) {
    return {
      throughput: [],
      wipSeries: [],
      flowEfficiency: emptyFlowEfficiency(false, 'no Jira projects synced'),
      flowDistribution: [],
      cycleTime: percentiles([]),
      littleLaw: { avgWip: 0, avgThroughput: 0, avgCycleTime: 0, consistent: true },
    };
  }

  const teamIds = await resolveTeamUserIds(db, scope.team);
  if (teamIds && teamIds.jiraAccountIds.length === 0) {
    return {
      throughput: [],
      wipSeries: [],
      flowEfficiency: emptyFlowEfficiency(
        false,
        'team filter set but no Jira account IDs resolved for this team',
      ),
      flowDistribution: [],
      cycleTime: percentiles([]),
      littleLaw: { avgWip: 0, avgThroughput: 0, avgCycleTime: 0, consistent: true },
    };
  }

  // Throughput: issues that reached statusCategory='done' in the window.
  // We use resolutiondate as a proxy where present, else updated when status=done.
  const doneConds = [
    inArray(jiraIssues.projectId, projectIds),
    eq(jiraIssues.statusCategoryKey, 'done'),
    gte(jiraIssues.resolutiondate, scope.from),
    lt(jiraIssues.resolutiondate, scope.to),
  ];
  if (teamIds) doneConds.push(inArray(jiraIssues.assigneeAccountId, teamIds.jiraAccountIds));
  const doneIssues = await db
    .select({
      id: jiraIssues.id,
      issuetype: jiraIssues.issuetype,
      created: jiraIssues.created,
      resolutiondate: jiraIssues.resolutiondate,
      updated: jiraIssues.updated,
    })
    .from(jiraIssues)
    .where(and(...doneConds));

  const throughputBuckets = new Map<string, number>();
  const cycleSeconds: number[] = [];
  const typeCounts = new Map<string, number>();
  for (const iss of doneIssues) {
    const closedAt = iss.resolutiondate ?? iss.updated;
    if (!closedAt) continue;
    const w = weekOf(new Date(closedAt));
    throughputBuckets.set(w, (throughputBuckets.get(w) ?? 0) + 1);
    const sec = (new Date(closedAt).getTime() - new Date(iss.created).getTime()) / 1000;
    if (sec >= 0) cycleSeconds.push(sec);
    const t = classifyType(iss.issuetype);
    typeCounts.set(t, (typeCounts.get(t) ?? 0) + 1);
  }
  const throughput = [...throughputBuckets.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([week, count]) => ({ week, count }));

  // WIP over time: sample days from `from` to `to`; count issues with any
  // non-terminal status at that timestamp. Approximated via created <= t AND
  // (resolutiondate is null OR resolutiondate > t).
  const wipSeries: Array<{ day: string; count: number }> = [];
  const fromDate = new Date(scope.from);
  const toDate = new Date(scope.to);
  const stepDays = Math.max(1, Math.floor((toDate.getTime() - fromDate.getTime()) / 86400000 / 30));
  for (
    let cursor = new Date(fromDate);
    cursor < toDate;
    cursor = new Date(cursor.getTime() + stepDays * 86400000)
  ) {
    const at = cursor.toISOString();
    const wipConds = [
      inArray(jiraIssues.projectId, projectIds),
      lt(jiraIssues.created, at),
      sql`(${jiraIssues.resolutiondate} IS NULL OR ${jiraIssues.resolutiondate} > ${at})`,
    ];
    if (teamIds) wipConds.push(inArray(jiraIssues.assigneeAccountId, teamIds.jiraAccountIds));
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(jiraIssues)
      .where(and(...wipConds));
    wipSeries.push({ day: dayOf(cursor), count: row?.count ?? 0 });
  }

  // Flow efficiency: walk each resolved issue's status history, classify each
  // segment via the operator's flow.columnRoles config (or Jira's statusCategory
  // fallback), and accumulate active vs gate seconds — with gate time broken
  // down by cause.
  const flowEfficiency = await computeFlowEfficiency(db, scope, cfg, projectIds, doneIssues);

  // Distribution
  const total = [...typeCounts.values()].reduce((a, b) => a + b, 0);
  const flowDistribution = [...typeCounts.entries()].map(([type, count]) => ({
    type,
    count,
    ratio: total > 0 ? count / total : 0,
  }));

  // Little's Law sanity
  const avgWip = wipSeries.length
    ? wipSeries.reduce((a, b) => a + b.count, 0) / wipSeries.length
    : 0;
  const avgThroughput =
    throughput.length > 0 ? throughput.reduce((a, b) => a + b.count, 0) / throughput.length : 0;
  const avgCycleTime =
    cycleSeconds.length > 0
      ? cycleSeconds.reduce((a, b) => a + b, 0) / cycleSeconds.length / 86400 // in days
      : 0;
  const predictedCycleTime = avgThroughput > 0 ? avgWip / avgThroughput : 0; // weeks
  const consistent = Math.abs(predictedCycleTime * 7 - avgCycleTime) < avgCycleTime * 0.5 + 1;

  return {
    throughput,
    wipSeries,
    flowEfficiency,
    flowDistribution,
    cycleTime: percentiles(cycleSeconds),
    littleLaw: {
      avgWip,
      avgThroughput,
      avgCycleTime,
      consistent,
    },
  };
}

// ─── Flow efficiency ───────────────────────────────────────────────────────

function emptyFlowEfficiency(prereqOk: boolean, reason: string): FlowEfficiency {
  return {
    value: null,
    prereqOk,
    reason,
    activeSeconds: 0,
    gateSeconds: 0,
    gateBreakdown: GATE_KINDS.map((kind) => ({ kind, seconds: 0, ratio: 0 })),
    valueExcludingExternalBlocker: null,
    unclassifiedStatuses: [],
  };
}

async function computeFlowEfficiency(
  db: Db,
  scope: MetricScope,
  cfg: Config | undefined,
  _projectIds: string[],
  doneIssues: Array<{
    id: string;
    issuetype: string | null;
    created: string;
    resolutiondate: string | null;
    updated: string;
  }>,
): Promise<FlowEfficiency> {
  // Short-circuit: nothing resolved in window → nothing to compute.
  if (doneIssues.length === 0) {
    return emptyFlowEfficiency(false, 'no issues resolved in window');
  }

  // Load changelog history for these issues (full history — transitions can
  // predate `scope.from` for a long-open issue). Then group by issue.
  const issueIds = doneIssues.map((i) => i.id);
  const rows = await db
    .select({
      issueId: jiraIssueChangelog.issueId,
      created: jiraIssueChangelog.created,
      itemsJson: jiraIssueChangelog.itemsJson,
    })
    .from(jiraIssueChangelog)
    .where(
      and(inArray(jiraIssueChangelog.issueId, issueIds), lte(jiraIssueChangelog.created, scope.to)),
    );

  if (rows.length === 0) {
    return emptyFlowEfficiency(false, 'no status-change history available for resolved issues');
  }

  const rowsByIssue = new Map<string, Array<{ created: string; itemsJson: string }>>();
  for (const row of rows) {
    const arr = rowsByIssue.get(row.issueId) ?? [];
    arr.push({ created: row.created, itemsJson: row.itemsJson });
    rowsByIssue.set(row.issueId, arr);
  }

  // Fetch current status + statusName for fallback initial state.
  const statusRows = await db
    .select({
      id: jiraIssues.id,
      statusId: jiraIssues.statusId,
      statusName: jiraIssues.statusName,
      statusCategoryKey: jiraIssues.statusCategoryKey,
    })
    .from(jiraIssues)
    .where(inArray(jiraIssues.id, issueIds));
  const statusById = new Map(statusRows.map((r) => [r.id, r]));

  // We also need to look up `statusCategoryKey` for every historical status
  // name the walker surfaces — otherwise the classifier can't fall back.
  // Build a statusName → statusCategoryKey map from every currently-synced
  // issue (any project, any state) so we have the most coverage.
  const allStatusRows = await db
    .select({
      statusName: jiraIssues.statusName,
      statusCategoryKey: jiraIssues.statusCategoryKey,
    })
    .from(jiraIssues);
  const categoryByName = new Map<string, 'new' | 'indeterminate' | 'done' | null>();
  for (const s of allStatusRows) {
    if (s.statusName && !categoryByName.has(s.statusName)) {
      categoryByName.set(
        s.statusName,
        (s.statusCategoryKey as 'new' | 'indeterminate' | 'done' | null | undefined) ?? null,
      );
    }
  }

  const rules = cfg?.flow?.columnRoles ?? [];

  let activeSeconds = 0;
  const gateByKind: Record<GateKind, number> = {
    'code-review': 0,
    qa: 0,
    deploy: 0,
    'external-blocker': 0,
    other: 0,
  };
  const unclassifiedSeconds = new Map<string, number>();

  for (const issue of doneIssues) {
    const issueRows = rowsByIssue.get(issue.id) ?? [];
    const statusRow = statusById.get(issue.id);
    const segments = walkStatusHistory({
      initialStatus: {
        id: statusRow?.statusId ?? null,
        name: statusRow?.statusName ?? null,
      },
      issueCreated: issue.created,
      closeAt: issue.resolutiondate ?? issue.updated ?? null,
      changelogRows: issueRows,
    });

    // Correct the initial segment's status: walkStatusHistory seeds with the
    // issue's *current* status, but the first segment should reflect the
    // *original* status. If there are transitions, the first transition's
    // fromName tells us the original state.
    if (segments.length > 1 && issueRows.length > 0) {
      // parseStatusTransitions is called inside the walker; reparse here to
      // get the first transition's fromName/fromId to seed accurately.
      // (Cheap — the parser is pure and the rows are small.)
      const firstTransition = issueRows
        .map((r) => {
          try {
            const items = JSON.parse(r.itemsJson);
            if (Array.isArray(items)) {
              for (const item of items) {
                if (item.field === 'status') return { ts: r.created, ...item };
              }
            }
          } catch {
            /* skip */
          }
          return null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => (a.ts < b.ts ? -1 : 1))[0];
      if (firstTransition) {
        const first = segments[0];
        if (first) {
          first.statusId = firstTransition.from != null ? String(firstTransition.from) : null;
          first.statusName = firstTransition.fromString ?? null;
        }
      }
    }

    for (const seg of segments) {
      if (seg.leftAt === null) continue; // in-flight segment — not counted
      const enteredMs = new Date(seg.enteredAt).getTime();
      const leftMs = new Date(seg.leftAt).getTime();
      const dwellSec = Math.max(0, (leftMs - enteredMs) / 1000);
      if (dwellSec === 0) continue;

      const category = seg.statusName ? (categoryByName.get(seg.statusName) ?? null) : null;
      const classification = classifyStatus({
        statusName: seg.statusName,
        statusCategoryKey: category,
        rules,
      });

      switch (classification.role) {
        case 'active-work':
          activeSeconds += dwellSec;
          break;
        case 'gate': {
          const kind = classification.gateKind ?? 'other';
          gateByKind[kind] += dwellSec;
          break;
        }
        case 'backlog':
        case 'terminal':
          // excluded from the ratio — delivery-flow is in-flight, non-terminal
          break;
        case 'unknown':
          if (seg.statusName) {
            unclassifiedSeconds.set(
              seg.statusName,
              (unclassifiedSeconds.get(seg.statusName) ?? 0) + dwellSec,
            );
          }
          break;
      }
    }
  }

  const gateSeconds = GATE_KINDS.reduce((s, k) => s + gateByKind[k], 0);
  const totalClassified = activeSeconds + gateSeconds;
  const value = totalClassified > 0 ? activeSeconds / totalClassified : null;

  const externalBlockerSeconds = gateByKind['external-blocker'];
  const denomExcl = activeSeconds + (gateSeconds - externalBlockerSeconds);
  const valueExcludingExternalBlocker = denomExcl > 0 ? activeSeconds / denomExcl : null;

  const gateBreakdown = GATE_KINDS.map((kind) => ({
    kind,
    seconds: gateByKind[kind],
    ratio: gateSeconds > 0 ? gateByKind[kind] / gateSeconds : 0,
  }));

  const unclassifiedStatuses = [...unclassifiedSeconds.entries()]
    .map(([statusName, seconds]) => ({ statusName, seconds }))
    .sort((a, b) => b.seconds - a.seconds);

  const reasonParts: string[] = [];
  if (rules.length === 0) {
    reasonParts.push(
      'falling back to Jira statusCategory (empty flow.columnRoles) — configure for meaningful gate breakdowns',
    );
  }
  if (unclassifiedStatuses.length > 0) {
    reasonParts.push(
      `${unclassifiedStatuses.length} status(es) unclassified — see unclassifiedStatuses; tune flow.columnRoles in your config`,
    );
  }

  const out: FlowEfficiency = {
    value,
    prereqOk: true,
    activeSeconds,
    gateSeconds,
    gateBreakdown,
    valueExcludingExternalBlocker,
    unclassifiedStatuses,
  };
  if (reasonParts.length > 0) out.reason = reasonParts.join('; ');
  return out;
}
