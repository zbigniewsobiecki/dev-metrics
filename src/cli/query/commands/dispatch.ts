import type { Config } from '../../../config/schema.js';
import type { Db } from '../../../db/client.js';
import type { MetricScope } from '../../../metrics/scope.js';
import {
  runBottlenecks,
  runCfd,
  runCiPipelines,
  runCycleTimeByType,
  runDora,
  runFlow,
  runForcePush,
  runHotspots,
  runOutliers,
  runPrCycle,
  runQuality,
  runReviewHealth,
  runReviewIterations,
  runSprints,
  runTimeInStatus,
} from '../../../query/handlers.js';
import type { DistributionRow, TableEnvelope } from '../formatters/table.js';
import { PrereqMissingError } from '../run-command.js';

/** A dispatch entry: runs a handler, returns the raw envelope + a renderer that
 *  converts the envelope into a table shape for human output. */
export interface DispatchEntry {
  run: (db: Db, scope: MetricScope, cfg: Config) => Promise<{ data: unknown; meta?: unknown }>;
  renderTable: (result: { data: unknown; meta?: unknown }) => TableEnvelope;
}

// Helper: for the given compute function that returns { data, meta } with a
// sub-metric distribution, build a one-row distribution renderer.
function subMetricDistribution<TData, TMeta>(
  extract: (r: { data: TData; meta: TMeta }) => DistributionRow,
): (result: unknown) => TableEnvelope {
  return (result) => ({
    shape: 'distribution',
    rows: [extract(result as { data: TData; meta: TMeta })],
  });
}

// ────────────────────────────────────────────────────────────────────────
// DORA: four sub-metrics produced by one handler call (runDora).
// ────────────────────────────────────────────────────────────────────────

const doraRun: DispatchEntry['run'] = (db, scope, cfg) => runDora(db, scope, cfg);

const doraGroupRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runDora>>;
  return {
    shape: 'dora',
    rows: [
      {
        metric: 'dora_df',
        value: r.data.aggregate.df.totalDeploys,
        unit: 'count',
        n: r.data.aggregate.df.totalDeploys,
        space: r.meta.df.space?.join('·') ?? '',
      },
      {
        metric: 'dora_lt',
        value: r.data.aggregate.lt.p50,
        unit: 'seconds',
        n: r.data.aggregate.lt.n,
        space: r.meta.lt.space?.join('·') ?? '',
      },
      {
        metric: 'dora_cfr',
        value: r.data.aggregate.cfr.value,
        unit: 'ratio',
        n: r.data.aggregate.cfr.total,
        space: r.meta.cfr.space?.join('·') ?? '',
      },
      {
        metric: 'dora_mttr',
        value: r.data.aggregate.mttr.p50,
        unit: 'seconds',
        n: r.data.aggregate.mttr.n,
        space: r.meta.mttr.space?.join('·') ?? '',
      },
    ],
  };
};

// ────────────────────────────────────────────────────────────────────────
// PR-cycle: four sub-metrics via runPrCycle.
// ────────────────────────────────────────────────────────────────────────

const prCycleRun: DispatchEntry['run'] = (db, scope) => runPrCycle(db, scope);

function prCycleRow(
  key: 'coding' | 'pickup' | 'review' | 'merge',
): (result: unknown) => DistributionRow {
  return (result) => {
    const r = result as Awaited<ReturnType<typeof runPrCycle>>;
    const d = r.data[key];
    return {
      metric: `pr_cycle_${key}`,
      n: d.n,
      min: d.min,
      p50: d.p50,
      p85: d.p85,
      p95: d.p95,
      max: d.max,
      unit: 'seconds',
    };
  };
}

const prCycleGroupRender: DispatchEntry['renderTable'] = (result) => ({
  shape: 'distribution',
  rows: (['coding', 'pickup', 'review', 'merge'] as const).map((k) => prCycleRow(k)(result)),
});

// ────────────────────────────────────────────────────────────────────────
// Flow: four sub-metric counters (non-distribution shape). We render as DORA-style.
// ────────────────────────────────────────────────────────────────────────

const flowRun: DispatchEntry['run'] = (db, scope, cfg) => runFlow(db, scope, cfg);

const flowGroupRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runFlow>>;
  return {
    shape: 'dora',
    rows: [
      {
        metric: 'flow_throughput',
        value: r.data.throughput.length,
        unit: 'count',
        n: r.data.throughput.length,
        space: r.meta.throughput.space?.join('·') ?? '',
      },
      {
        metric: 'flow_wip',
        value: r.data.wipSeries.length,
        unit: 'count',
        n: r.data.wipSeries.length,
        space: r.meta.wip.space?.join('·') ?? '',
      },
      {
        metric: 'flow_efficiency',
        value: r.data.flowEfficiency.prereqOk ? r.data.flowEfficiency.value : null,
        unit: 'ratio',
        n: r.data.flowEfficiency.prereqOk ? 1 : 0,
        space: r.meta.efficiency.space?.join('·') ?? '',
      },
      {
        metric: 'flow_distribution',
        value: r.data.flowDistribution.length,
        unit: 'count',
        n: r.data.flowDistribution.length,
        space: r.meta.distribution.space?.join('·') ?? '',
      },
    ],
  };
};

// ────────────────────────────────────────────────────────────────────────
// Review health: coverage + depthComments + depthReviewers + requestedChanges.
// ────────────────────────────────────────────────────────────────────────

const reviewHealthRun: DispatchEntry['run'] = (db, scope) => runReviewHealth(db, scope);

const reviewHealthGroupRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runReviewHealth>>;
  return {
    shape: 'distribution',
    rows: [
      {
        metric: 'review_depth_comments',
        n: r.data.depthComments.n,
        min: r.data.depthComments.min,
        p50: r.data.depthComments.p50,
        p85: r.data.depthComments.p85,
        p95: r.data.depthComments.p95,
        max: r.data.depthComments.max,
        unit: 'count',
      },
      {
        metric: 'review_depth_reviewers',
        n: r.data.depthReviewers.n,
        min: r.data.depthReviewers.min,
        p50: r.data.depthReviewers.p50,
        p85: r.data.depthReviewers.p85,
        p95: r.data.depthReviewers.p95,
        max: r.data.depthReviewers.max,
        unit: 'count',
      },
    ],
  };
};

// ────────────────────────────────────────────────────────────────────────
// Quality: reopen + revert rates (no distribution).
// ────────────────────────────────────────────────────────────────────────

const qualityRun: DispatchEntry['run'] = (db, scope) => runQuality(db, scope);

const qualityGroupRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runQuality>>;
  return {
    shape: 'dora',
    rows: [
      {
        metric: 'reopen_rate',
        value: r.data.reopenRate.value,
        unit: 'ratio',
        n: r.data.reopenRate.total,
        space: r.meta.reopenRate.space?.join('·') ?? '',
      },
      {
        metric: 'revert_rate',
        value: r.data.revertRate.value,
        unit: 'ratio',
        n: r.data.revertRate.total,
        space: r.meta.revertRate.space?.join('·') ?? '',
      },
    ],
  };
};

// ────────────────────────────────────────────────────────────────────────
// Pipelines: passRate + duration + flakyShas count.
// ────────────────────────────────────────────────────────────────────────

const pipelinesRun: DispatchEntry['run'] = (db, scope) => runCiPipelines(db, scope);

const pipelinesGroupRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runCiPipelines>>;
  const total = r.data.counts.success + r.data.counts.failure + r.data.counts.cancelled;
  return {
    shape: 'dora',
    rows: [
      {
        metric: 'ci_pass_rate',
        value: r.data.passRate,
        unit: 'ratio',
        n: total,
        space: r.meta.passRate.space?.join('·') ?? '',
      },
      {
        metric: 'ci_duration',
        value: r.data.duration.p50,
        unit: 'seconds',
        n: r.data.duration.n,
        space: r.meta.duration.space?.join('·') ?? '',
      },
      {
        metric: 'ci_flaky_shas',
        value: r.data.flakyShas.length,
        unit: 'count',
        n: r.data.flakyShas.length,
        space: r.meta.flakyShas.space?.join('·') ?? '',
      },
    ],
  };
};

// ────────────────────────────────────────────────────────────────────────
// Sprints: say-do ratio summary.
// ────────────────────────────────────────────────────────────────────────

const sprintsRun: DispatchEntry['run'] = (db, scope) => runSprints(db, scope);

const sprintsGroupRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runSprints>>;
  return {
    shape: 'dora',
    rows: [
      {
        metric: 'sprint_say_do_ratio',
        value: r.data.summary.medianRatio,
        unit: 'ratio',
        n: r.data.summary.n,
        space: r.meta.sayDoRatio.space?.join('·') ?? '',
      },
      {
        metric: 'sprint_scope_change',
        value: r.data.sprints.length,
        unit: 'count',
        n: r.data.sprints.length,
        space: r.meta.scopeChange.space?.join('·') ?? '',
      },
    ],
  };
};

// ────────────────────────────────────────────────────────────────────────
// Flat-result handlers: outliers, bottlenecks, hotspots.
// ────────────────────────────────────────────────────────────────────────

const outliersRun: DispatchEntry['run'] = (db, scope) => runOutliers(db, scope);
const outliersRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runOutliers>>;
  return {
    shape: 'keyValue',
    rows: [
      { key: 'prSize', value: String(r.data.prSize.length) },
      { key: 'prAge', value: String(r.data.prAge.length) },
      { key: 'ticketCycle', value: String(r.data.ticketCycle.length) },
      { key: 'ticketHops', value: String(r.data.ticketHops.length) },
    ],
  };
};

const bottlenecksRun: DispatchEntry['run'] = (db, scope) => runBottlenecks(db, scope);
const bottlenecksRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runBottlenecks>>;
  return {
    shape: 'keyValue',
    rows: [
      { key: 'stalePrs', value: String(r.data.stalePrs.length) },
      { key: 'reviewerLoad', value: String(r.data.reviewerLoad.length) },
    ],
  };
};

const hotspotsRun: DispatchEntry['run'] = (db, scope) => runHotspots(db, scope);
const hotspotsRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runHotspots>>;
  return {
    shape: 'keyValue',
    rows: [{ key: 'hotspots', value: String(r.data.length) }],
  };
};

// ────────────────────────────────────────────────────────────────────────
// Small single-metric handlers: review-iterations, force-push, cycle-time-by-type.
// ────────────────────────────────────────────────────────────────────────

const reviewIterationsRun: DispatchEntry['run'] = (db, scope) => runReviewIterations(db, scope);
const reviewIterationsRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runReviewIterations>>;
  return {
    shape: 'distribution',
    rows: [
      {
        metric: 'pr_review_iterations',
        n: r.data.n,
        min: r.data.dist.min,
        p50: r.data.dist.p50,
        p85: r.data.dist.p85,
        p95: r.data.dist.p95,
        max: r.data.dist.max,
        unit: 'count',
      },
    ],
  };
};

const forcePushRun: DispatchEntry['run'] = (db, scope) => runForcePush(db, scope);
const forcePushRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runForcePush>>;
  return {
    shape: 'distribution',
    rows: [
      {
        metric: 'pr_force_push_count',
        n: r.data.n,
        min: r.data.dist.min,
        p50: r.data.dist.p50,
        p85: r.data.dist.p85,
        p95: r.data.dist.p95,
        max: r.data.dist.max,
        unit: 'count',
      },
    ],
  };
};

const cycleTimeByTypeRun: DispatchEntry['run'] = (db, scope) => runCycleTimeByType(db, scope);
const cycleTimeByTypeRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runCycleTimeByType>>;
  const rows: DistributionRow[] = r.data.perType.map((t) => ({
    metric: `cycle_time:${t.type}`,
    n: t.n,
    min: t.dist.min,
    p50: t.dist.p50,
    p85: t.dist.p85,
    p95: t.dist.p95,
    max: t.dist.max,
    unit: 'seconds',
  }));
  return { shape: 'distribution', rows };
};

// ────────────────────────────────────────────────────────────────────────
// BoardId-gated handlers: cfd, time-in-status.
// ────────────────────────────────────────────────────────────────────────

function requireBoardId(scope: MetricScope): number {
  if (!scope.boardId) {
    throw new PrereqMissingError(
      'board not configured — pass --board-id or set DEV_METRICS_BOARD_ID',
    );
  }
  return scope.boardId;
}

const cfdRun: DispatchEntry['run'] = (db, scope) => runCfd(db, scope, requireBoardId(scope));
const cfdRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runCfd>>;
  return {
    shape: 'keyValue',
    rows: [
      { key: 'boardName', value: r.data.boardName ?? '(unknown)' },
      { key: 'columns', value: String(r.data.columns.length) },
      { key: 'buckets', value: String(r.data.buckets.length) },
      { key: 'issues (n)', value: String(r.data.n) },
      { key: 'prereq ok', value: String(r.data.prereq.ok) },
    ],
  };
};

const timeInStatusRun: DispatchEntry['run'] = (db, scope) =>
  runTimeInStatus(db, scope, requireBoardId(scope));
const timeInStatusRender: DispatchEntry['renderTable'] = (result) => {
  const r = result as Awaited<ReturnType<typeof runTimeInStatus>>;
  const rows: DistributionRow[] = r.data.perColumn.map((col) => ({
    metric: `time_in_status:${col.column}`,
    n: col.n,
    min: col.dist.min,
    p50: col.dist.p50,
    p85: col.dist.p85,
    p95: col.dist.p95,
    max: col.dist.max,
    unit: 'seconds',
  }));
  return { shape: 'distribution', rows };
};

// ────────────────────────────────────────────────────────────────────────
// The dispatch table. Accepts both "group" slugs (kebab) and individual metric
// IDs (snake). Individual metric IDs render a single-row slice.
// ────────────────────────────────────────────────────────────────────────

export const DISPATCH: Record<string, DispatchEntry> = {
  // Groups — render the whole envelope as a multi-row table.
  dora: { run: doraRun, renderTable: doraGroupRender },
  'pr-cycle': { run: prCycleRun, renderTable: prCycleGroupRender },
  flow: { run: flowRun, renderTable: flowGroupRender },
  'review-health': { run: reviewHealthRun, renderTable: reviewHealthGroupRender },
  quality: { run: qualityRun, renderTable: qualityGroupRender },
  outliers: { run: outliersRun, renderTable: outliersRender },
  bottlenecks: { run: bottlenecksRun, renderTable: bottlenecksRender },
  hotspots: { run: hotspotsRun, renderTable: hotspotsRender },
  pipelines: { run: pipelinesRun, renderTable: pipelinesGroupRender },
  sprints: { run: sprintsRun, renderTable: sprintsGroupRender },
  'review-iterations': { run: reviewIterationsRun, renderTable: reviewIterationsRender },
  'force-push': { run: forcePushRun, renderTable: forcePushRender },
  'cycle-time-by-type': { run: cycleTimeByTypeRun, renderTable: cycleTimeByTypeRender },
  cfd: { run: cfdRun, renderTable: cfdRender },
  'time-in-status': { run: timeInStatusRun, renderTable: timeInStatusRender },

  // Individual sub-metrics — render one-row distribution.
  pr_cycle_coding: {
    run: prCycleRun,
    renderTable: (r) => ({ shape: 'distribution', rows: [prCycleRow('coding')(r)] }),
  },
  pr_cycle_pickup: {
    run: prCycleRun,
    renderTable: (r) => ({ shape: 'distribution', rows: [prCycleRow('pickup')(r)] }),
  },
  pr_cycle_review: {
    run: prCycleRun,
    renderTable: (r) => ({ shape: 'distribution', rows: [prCycleRow('review')(r)] }),
  },
  pr_cycle_merge: {
    run: prCycleRun,
    renderTable: (r) => ({ shape: 'distribution', rows: [prCycleRow('merge')(r)] }),
  },
  pr_review_iterations: { run: reviewIterationsRun, renderTable: reviewIterationsRender },
  pr_force_push_count: { run: forcePushRun, renderTable: forcePushRender },

  // DORA individual sub-metrics — each renders a single DORA-style row.
  dora_df: {
    run: doraRun,
    renderTable: subMetricDistribution<unknown, unknown>(() => ({
      metric: 'dora_df',
      n: 0,
      min: null,
      p50: null,
      p85: null,
      p95: null,
      max: null,
      unit: 'count',
    })),
  },
  dora_lt: {
    run: doraRun,
    renderTable: (r) => {
      const res = r as Awaited<ReturnType<typeof runDora>>;
      return {
        shape: 'distribution',
        rows: [
          {
            metric: 'dora_lt',
            n: res.data.aggregate.lt.n,
            min: res.data.aggregate.lt.min,
            p50: res.data.aggregate.lt.p50,
            p85: res.data.aggregate.lt.p85,
            p95: res.data.aggregate.lt.p95,
            max: res.data.aggregate.lt.max,
            unit: 'seconds',
          },
        ],
      };
    },
  },
  dora_cfr: { run: doraRun, renderTable: () => ({ shape: 'dora', rows: [] }) },
  dora_mttr: {
    run: doraRun,
    renderTable: (r) => {
      const res = r as Awaited<ReturnType<typeof runDora>>;
      return {
        shape: 'distribution',
        rows: [
          {
            metric: 'dora_mttr',
            n: res.data.aggregate.mttr.n,
            min: res.data.aggregate.mttr.min,
            p50: res.data.aggregate.mttr.p50,
            p85: res.data.aggregate.mttr.p85,
            p95: res.data.aggregate.mttr.p95,
            max: res.data.aggregate.mttr.max,
            unit: 'seconds',
          },
        ],
      };
    },
  },
};

/**
 * Registry metric ID prefix → group-slug fallback. Lets the user pass any
 * registry id to `dev-metrics get` without having to remember which ids have
 * individual dispatch entries vs which get routed to their parent group.
 */
const PREFIX_FALLBACKS: Array<[RegExp, string]> = [
  [/^pr_cycle_/, 'pr-cycle'],
  [/^review_/, 'review-health'],
  [/^reopen_rate$|^revert_rate$/, 'quality'],
  [/^outlier_/, 'outliers'],
  [/^bottleneck_/, 'bottlenecks'],
  [/^hotspot_/, 'hotspots'],
  [/^ci_/, 'pipelines'],
  [/^sprint_/, 'sprints'],
  [/^flow_cfd$/, 'cfd'],
  [/^flow_time_in_status$/, 'time-in-status'],
  [/^flow_cycle_time_by_type$/, 'cycle-time-by-type'],
  [/^flow_/, 'flow'],
];

export function resolveDispatch(id: string): DispatchEntry | undefined {
  const direct = DISPATCH[id];
  if (direct) return direct;

  for (const [pattern, slug] of PREFIX_FALLBACKS) {
    if (pattern.test(id)) {
      return DISPATCH[slug];
    }
  }
  return undefined;
}
