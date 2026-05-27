import { eq } from 'drizzle-orm';
import type { Config } from '../config/schema.js';
import type { Db } from '../db/client.js';
import {
  ghIssueComments,
  ghPrCommits,
  ghPullRequests,
  ghReviewComments,
  ghReviews,
  ghTimelineEvents,
  jiraBoards,
  jiraIssueChangelog,
  jiraIssueCommitLinks,
  jiraIssuePrLinks,
  jiraIssues,
} from '../db/schema.js';
import { computeBottlenecks } from '../metrics/bottlenecks.js';
import { computeCfd } from '../metrics/cfd.js';
import { computeCiPipelines } from '../metrics/ci-pipelines.js';
import { computeCycleTimeByType } from '../metrics/cycle-time-by-type.js';
import { computeDora } from '../metrics/dora.js';
import { computeFlow } from '../metrics/flow.js';
import { computeForcePush } from '../metrics/force-push.js';
import { computeHotspots } from '../metrics/hotspots.js';
import { computeOutliers } from '../metrics/outliers.js';
import { computePrCycle } from '../metrics/pr-cycle.js';
import { computeQuality } from '../metrics/quality.js';
import { METRICS } from '../metrics/registry.js';
import { computeReviewHealth } from '../metrics/review-health.js';
import { computeReviewIterations } from '../metrics/review-iterations.js';
import type { MetricScope } from '../metrics/scope.js';
import { computeScopeSummary } from '../metrics/scope-summary.js';
import { computeSprints } from '../metrics/sprints.js';
import { computeTimeInStatus } from '../metrics/time-in-status.js';
import { computeTrend, type TrendPoint } from '../metrics/trend.js';
import { envelopeFor, type MetricEnvelope } from './envelope.js';

// ─── metric routes ────────────────────────────────────────────────────────

export async function runDora(
  db: Db,
  scope: MetricScope,
  cfg: Config,
): Promise<{
  data: Awaited<ReturnType<typeof computeDora>>;
  meta: { df: MetricEnvelope; lt: MetricEnvelope; cfr: MetricEnvelope; mttr: MetricEnvelope };
}> {
  const data = await computeDora(db, scope, cfg);
  return {
    data,
    meta: {
      df: envelopeFor('dora_df', data.aggregate.df.totalDeploys, data.perRepo[0]?.source),
      lt: envelopeFor('dora_lt', data.aggregate.lt.n, data.perRepo[0]?.source),
      cfr: envelopeFor('dora_cfr', data.aggregate.cfr.total, data.perRepo[0]?.source),
      mttr: envelopeFor('dora_mttr', data.aggregate.mttr.n, data.perRepo[0]?.source),
    },
  };
}

export async function runPrCycle(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computePrCycle>>;
  meta: {
    coding: MetricEnvelope;
    pickup: MetricEnvelope;
    review: MetricEnvelope;
    merge: MetricEnvelope;
  };
}> {
  const data = await computePrCycle(db, scope);
  return {
    data,
    meta: {
      coding: envelopeFor('pr_cycle_coding', data.coding.n),
      pickup: envelopeFor('pr_cycle_pickup', data.pickup.n),
      review: envelopeFor('pr_cycle_review', data.review.n),
      merge: envelopeFor('pr_cycle_merge', data.merge.n),
    },
  };
}

export async function runFlow(
  db: Db,
  scope: MetricScope,
  cfg?: Config,
): Promise<{
  data: Awaited<ReturnType<typeof computeFlow>>;
  meta: {
    throughput: MetricEnvelope;
    wip: MetricEnvelope;
    efficiency: MetricEnvelope;
    distribution: MetricEnvelope;
  };
}> {
  const data = await computeFlow(db, scope, cfg);
  return {
    data,
    meta: {
      throughput: envelopeFor('flow_throughput', data.throughput.length),
      wip: envelopeFor('flow_wip', data.wipSeries.length),
      efficiency: envelopeFor('flow_efficiency', data.flowEfficiency.prereqOk ? 1 : 0, undefined, {
        ok: data.flowEfficiency.prereqOk,
        reason: data.flowEfficiency.reason,
      }),
      distribution: envelopeFor('flow_distribution', data.flowDistribution.length),
    },
  };
}

export async function runReviewHealth(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeReviewHealth>>;
  meta: {
    coverage: MetricEnvelope;
    depthComments: MetricEnvelope;
    depthReviewers: MetricEnvelope;
    requestedChanges: MetricEnvelope;
  };
}> {
  const data = await computeReviewHealth(db, scope);
  return {
    data,
    meta: {
      coverage: envelopeFor('review_coverage', data.coverage.total),
      depthComments: envelopeFor('review_depth_comments', data.depthComments.n),
      depthReviewers: envelopeFor('review_depth_reviewers', data.depthReviewers.n),
      requestedChanges: envelopeFor(
        'review_requested_changes_rate',
        data.requestedChangesRate.total,
      ),
    },
  };
}

export async function runQuality(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeQuality>>;
  meta: { reopenRate: MetricEnvelope; revertRate: MetricEnvelope };
}> {
  const data = await computeQuality(db, scope);
  return {
    data,
    meta: {
      reopenRate: envelopeFor('reopen_rate', data.reopenRate.total),
      revertRate: envelopeFor('revert_rate', data.revertRate.total),
    },
  };
}

export async function runOutliers(
  db: Db,
  scope: MetricScope,
): Promise<{ data: Awaited<ReturnType<typeof computeOutliers>> }> {
  const data = await computeOutliers(db, scope);
  return { data };
}

export async function runBottlenecks(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeBottlenecks>>;
  meta: { uiHint: string; warning: string };
}> {
  const data = await computeBottlenecks(db, scope);
  return {
    data,
    meta: {
      uiHint: 'operational-triage',
      warning:
        'Reviewer-load figures are operational triage only — never use for performance evaluation.',
    },
  };
}

export async function runHotspots(
  db: Db,
  scope: MetricScope,
): Promise<{ data: Awaited<ReturnType<typeof computeHotspots>> }> {
  const data = await computeHotspots(db, scope);
  return { data };
}

export async function runCiPipelines(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeCiPipelines>>;
  meta: { passRate: MetricEnvelope; duration: MetricEnvelope; flakyShas: MetricEnvelope };
}> {
  const data = await computeCiPipelines(db, scope);
  return {
    data,
    meta: {
      passRate: envelopeFor(
        'ci_pass_rate',
        data.counts.success + data.counts.failure + data.counts.cancelled,
      ),
      duration: envelopeFor('ci_duration', data.duration.n),
      flakyShas: envelopeFor('ci_flaky_shas', data.flakyShas.length),
    },
  };
}

export async function runSprints(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeSprints>>;
  meta: { sayDoRatio: MetricEnvelope; scopeChange: MetricEnvelope };
}> {
  const data = await computeSprints(db, scope);
  return {
    data,
    meta: {
      sayDoRatio: envelopeFor('sprint_say_do_ratio', data.summary.n),
      scopeChange: envelopeFor('sprint_scope_change', data.sprints.length),
    },
  };
}

export async function runReviewIterations(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeReviewIterations>>;
  meta: { iterations: MetricEnvelope };
}> {
  const data = await computeReviewIterations(db, scope);
  return { data, meta: { iterations: envelopeFor('pr_review_iterations', data.n) } };
}

export async function runForcePush(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeForcePush>>;
  meta: { forcePush: MetricEnvelope };
}> {
  const data = await computeForcePush(db, scope);
  return { data, meta: { forcePush: envelopeFor('pr_force_push_count', data.n) } };
}

export async function runCycleTimeByType(
  db: Db,
  scope: MetricScope,
): Promise<{
  data: Awaited<ReturnType<typeof computeCycleTimeByType>>;
  meta: { cycleTime: MetricEnvelope };
}> {
  const data = await computeCycleTimeByType(db, scope);
  return { data, meta: { cycleTime: envelopeFor('flow_cycle_time_by_type', data.nTotal) } };
}

export async function runCfd(
  db: Db,
  scope: MetricScope,
  boardId: number,
): Promise<{
  data: Awaited<ReturnType<typeof computeCfd>>;
  meta: { cfd: MetricEnvelope };
}> {
  const data = await computeCfd(db, scope, boardId);
  return { data, meta: { cfd: envelopeFor('flow_cfd', data.n, undefined, data.prereq) } };
}

export async function runTimeInStatus(
  db: Db,
  scope: MetricScope,
  boardId: number,
  cfg?: Config,
): Promise<{
  data: Awaited<ReturnType<typeof computeTimeInStatus>>;
  meta: { timeInStatus: MetricEnvelope };
}> {
  const data = await computeTimeInStatus(db, scope, boardId, cfg?.flow);
  return {
    data,
    meta: {
      timeInStatus: envelopeFor(
        'flow_time_in_status',
        data.perColumn.reduce((acc, col) => acc + col.n, 0),
        undefined,
        data.prereq,
      ),
    },
  };
}

// ─── trend dispatch ───────────────────────────────────────────────────────

export type TrendPercentile = 'p50' | 'p75' | 'p85' | 'p95';

interface TrendDispatch {
  fn: (db: Db, scope: MetricScope) => Promise<unknown>;
  selectors: Record<string, (r: unknown) => number | null>;
}

function buildTrendDispatch(cfg: Config): Record<string, TrendDispatch> {
  return {
    pr_cycle_pickup: {
      fn: (db, scope) => computePrCycle(db, scope),
      selectors: {
        p50: (r) => (r as { pickup: { p50: number | null } }).pickup.p50,
        p75: (r) => (r as { pickup: { p75: number | null } }).pickup.p75,
        p85: (r) => (r as { pickup: { p85: number | null } }).pickup.p85,
        p95: (r) => (r as { pickup: { p95: number | null } }).pickup.p95,
      },
    },
    pr_cycle_review: {
      fn: (db, scope) => computePrCycle(db, scope),
      selectors: {
        p50: (r) => (r as { review: { p50: number | null } }).review.p50,
        p85: (r) => (r as { review: { p85: number | null } }).review.p85,
      },
    },
    pr_cycle_merge: {
      fn: (db, scope) => computePrCycle(db, scope),
      selectors: {
        p50: (r) => (r as { merge: { p50: number | null } }).merge.p50,
        p85: (r) => (r as { merge: { p85: number | null } }).merge.p85,
      },
    },
    pr_cycle_coding: {
      fn: (db, scope) => computePrCycle(db, scope),
      selectors: {
        p50: (r) => (r as { coding: { p50: number | null } }).coding.p50,
        p85: (r) => (r as { coding: { p85: number | null } }).coding.p85,
      },
    },
    dora_lt: {
      fn: (db, scope) => computeDora(db, scope, cfg),
      selectors: {
        p50: (r) => (r as { aggregate: { lt: { p50: number | null } } }).aggregate.lt.p50,
        p85: (r) => (r as { aggregate: { lt: { p85: number | null } } }).aggregate.lt.p85,
      },
    },
    dora_mttr: {
      fn: (db, scope) => computeDora(db, scope, cfg),
      selectors: {
        p50: (r) => (r as { aggregate: { mttr: { p50: number | null } } }).aggregate.mttr.p50,
        p85: (r) => (r as { aggregate: { mttr: { p85: number | null } } }).aggregate.mttr.p85,
      },
    },
    flow_throughput: {
      fn: (db, scope) => computeFlow(db, scope),
      selectors: {
        p50: (r) => {
          const tp = (r as { throughput: Array<{ count: number }> }).throughput;
          if (tp.length === 0) return null;
          return tp.reduce((acc, b) => acc + b.count, 0);
        },
      },
    },
    ci_pass_rate: {
      fn: (db, scope) => computeCiPipelines(db, scope),
      selectors: {
        p50: (r) => (r as { passRate: number | null }).passRate,
      },
    },
    pr_review_iterations: {
      fn: (db, scope) => computeReviewIterations(db, scope),
      selectors: {
        p50: (r) => (r as { dist: { p50: number | null } }).dist.p50,
        p85: (r) => (r as { dist: { p85: number | null } }).dist.p85,
      },
    },
  };
}

export async function runTrend(
  db: Db,
  scope: MetricScope,
  cfg: Config,
  params: { metric: string; percentile?: TrendPercentile; weeks?: number },
): Promise<{ data: { metric: string; percentile: string; weeks: number; series: TrendPoint[] } }> {
  const dispatch = buildTrendDispatch(cfg)[params.metric];
  if (!dispatch) {
    throw new Error(`metric '${params.metric}' has no trend dispatch registered`);
  }
  const percentile = params.percentile ?? 'p50';
  const selector = dispatch.selectors[percentile];
  if (!selector) {
    throw new Error(`percentile '${percentile}' not supported for ${params.metric}`);
  }
  const weeks = params.weeks ? Math.max(1, Math.min(52, params.weeks)) : 12;
  const series = await computeTrend(db, scope, weeks, dispatch.fn, selector);
  return { data: { metric: params.metric, percentile, weeks, series } };
}

// ─── meta / lookup routes ─────────────────────────────────────────────────

export async function runScopeSummary(
  db: Db,
  scope: MetricScope,
): Promise<{ data: Awaited<ReturnType<typeof computeScopeSummary>> }> {
  const data = await computeScopeSummary(db, scope);
  return { data };
}

export async function runBoards(db: Db): Promise<{
  boards: Array<{ id: number; name: string; type: string | null; projectId: string | null }>;
}> {
  const rows = await db
    .select({
      id: jiraBoards.id,
      name: jiraBoards.name,
      type: jiraBoards.type,
      projectId: jiraBoards.projectId,
    })
    .from(jiraBoards);
  return { boards: rows };
}

export function runCatalog(): { metrics: typeof METRICS } {
  return { metrics: METRICS };
}

// ─── drill-through ────────────────────────────────────────────────────────

export type IssueLinksForPr = (typeof jiraIssuePrLinks.$inferSelect)[];
export type PrLinksForIssue = (typeof jiraIssuePrLinks.$inferSelect)[];
export type CommitLinksForIssue = (typeof jiraIssueCommitLinks.$inferSelect)[];

export interface PrDetail {
  pr: typeof ghPullRequests.$inferSelect;
  reviews: (typeof ghReviews.$inferSelect)[];
  reviewComments: (typeof ghReviewComments.$inferSelect)[];
  issueComments: (typeof ghIssueComments.$inferSelect)[];
  timeline: (typeof ghTimelineEvents.$inferSelect)[];
  commits: (typeof ghPrCommits.$inferSelect)[];
  links: { issues: IssueLinksForPr };
}

export async function loadPullRequestDetail(db: Db, id: number): Promise<PrDetail | null> {
  const [pr] = await db.select().from(ghPullRequests).where(eq(ghPullRequests.id, id)).limit(1);
  if (!pr) return null;
  const reviews = await db.select().from(ghReviews).where(eq(ghReviews.prId, id));
  const reviewComments = await db
    .select()
    .from(ghReviewComments)
    .where(eq(ghReviewComments.prId, id));
  const issueComments = await db
    .select()
    .from(ghIssueComments)
    .where(eq(ghIssueComments.issueOrPrId, id));
  const timeline = await db
    .select()
    .from(ghTimelineEvents)
    .where(eq(ghTimelineEvents.issueOrPrId, id));
  const commits = await db.select().from(ghPrCommits).where(eq(ghPrCommits.prId, id));
  const issueLinks = await loadIssueLinksForPr(db, id);
  return {
    pr,
    reviews,
    reviewComments,
    issueComments,
    timeline,
    commits,
    links: { issues: issueLinks },
  };
}

export interface IssueDetail {
  issue: typeof jiraIssues.$inferSelect;
  changelog: (typeof jiraIssueChangelog.$inferSelect)[];
  links: { prs: PrLinksForIssue; commits: CommitLinksForIssue };
}

export async function loadIssueDetail(db: Db, key: string): Promise<IssueDetail | null> {
  const [issue] = await db.select().from(jiraIssues).where(eq(jiraIssues.key, key)).limit(1);
  if (!issue) return null;
  const changelog = await db
    .select()
    .from(jiraIssueChangelog)
    .where(eq(jiraIssueChangelog.issueId, issue.id));
  const prLinks = await loadPrLinksForIssue(db, key);
  const commitLinks = await loadCommitLinksForIssue(db, key);
  return { issue, changelog, links: { prs: prLinks, commits: commitLinks } };
}

// ─── stitching link loaders ──────────────────────────────────────────────

export async function loadIssueLinksForPr(db: Db, prId: number): Promise<IssueLinksForPr> {
  return db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.prId, prId));
}

export async function loadPrLinksForIssue(db: Db, issueKey: string): Promise<PrLinksForIssue> {
  return db.select().from(jiraIssuePrLinks).where(eq(jiraIssuePrLinks.issueKey, issueKey));
}

export async function loadCommitLinksForIssue(
  db: Db,
  issueKey: string,
): Promise<CommitLinksForIssue> {
  return db.select().from(jiraIssueCommitLinks).where(eq(jiraIssueCommitLinks.issueKey, issueKey));
}
