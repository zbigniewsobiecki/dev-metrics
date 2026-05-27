import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, Cell, Legend, Tooltip } from 'recharts';
import { apiFetch } from '../api/client';
import { Chart } from '../charts/Chart';
import { ChartXAxis, ChartYAxis, ChartGrid } from '../charts/ChartAxis';
import { ChartGradient } from '../charts/ChartGradient';
import { ChartLegend } from '../charts/ChartLegend';
import { useChartPalette } from '../charts/chartPalette';
import { ChartTooltip } from '../charts/ChartTooltip';
import { formatDayLong, formatWeekLong } from '../charts/formatAxisLabel';
import { StageTimeBar } from '../charts/StageTimeBar';
import Boxplot, { type Distribution } from '../components/Boxplot';
import EmptyState from '../components/EmptyState';
import ErrorCard from '../components/ErrorCard';
import MetricCard, { type MetricCardMeta } from '../components/MetricCard';
import PrereqWarning from '../components/PrereqWarning';
import { SkeletonCard, SkeletonChart } from '../components/Skeleton';
import TrendSparkline from '../components/TrendSparkline';
import { filtersToQuery, useFilters } from '../state/filters';

interface FlowResp {
  data: {
    throughput: Array<{ week: string; count: number }>;
    wipSeries: Array<{ day: string; count: number }>;
    flowEfficiency: { value: number | null; prereqOk: boolean; reason?: string };
    flowDistribution: Array<{ type: string; count: number; ratio: number }>;
    cycleTime: Distribution;
    littleLaw: { avgWip: number; avgThroughput: number; avgCycleTime: number; consistent: boolean };
  };
  meta: Record<string, MetricCardMeta>;
}

interface Board {
  id: number;
  name: string;
  type: string | null;
  projectId: string | null;
}
interface BoardsResp {
  boards: Board[];
}

interface CfdBucket {
  day: string;
  counts: Record<string, number>;
}
interface CfdResp {
  data: {
    boardId: number | null;
    boardName: string | null;
    columns: Array<{ ordinal: number; name: string; statusIds: string[] }>;
    buckets: CfdBucket[];
    n: number;
    prereq: { ok: boolean; reason?: string };
  };
  meta?: Record<string, MetricCardMeta>;
}

interface TimeInStatusResp {
  data: {
    boardId: number | null;
    boardName: string | null;
    perColumn: Array<{
      ordinal: number;
      column: string;
      dist: Distribution;
      n: number;
      statusCategory?: 'new' | 'indeterminate' | 'done' | 'mixed' | null;
      openIntervals?: number;
      role?: 'active-work' | 'gate' | 'backlog' | 'terminal' | 'unknown';
      roleSource?: 'config' | 'auto' | 'fallback';
      rationale?: string;
    }>;
    prereq: { ok: boolean; reason?: string };
  };
  meta?: Record<string, MetricCardMeta>;
}

interface CycleTimeByTypeResp {
  data: {
    perType: Array<{ type: string; dist: Distribution; n: number }>;
    nTotal: number;
  };
  meta?: Record<string, MetricCardMeta>;
}

export default function Flow() {
  const [filters] = useFilters();
  const [boardId, setBoardId] = useState<number | null>(null);
  const palette = useChartPalette();

  const {
    data: flow,
    isLoading: flowLoading,
    error: flowError,
    refetch,
  } = useQuery({
    queryKey: ['flow', filters],
    queryFn: () => apiFetch<FlowResp>('/api/metrics/flow', filtersToQuery(filters)),
  });

  const { data: boards } = useQuery({
    queryKey: ['boards'],
    queryFn: () => apiFetch<BoardsResp>('/api/boards'),
  });

  // Default board: first one in the list (user can switch).
  const activeBoardId = boardId ?? boards?.boards[0]?.id ?? null;

  const { data: cfd } = useQuery({
    queryKey: ['cfd', filters, activeBoardId],
    queryFn: () =>
      apiFetch<CfdResp>('/api/metrics/cfd', {
        ...filtersToQuery(filters),
        boardId: activeBoardId ?? undefined,
      }),
    enabled: activeBoardId !== null,
  });

  const { data: tis } = useQuery({
    queryKey: ['time-in-status', filters, activeBoardId],
    queryFn: () =>
      apiFetch<TimeInStatusResp>('/api/metrics/time-in-status', {
        ...filtersToQuery(filters),
        boardId: activeBoardId ?? undefined,
      }),
    enabled: activeBoardId !== null,
  });

  const { data: cbt } = useQuery({
    queryKey: ['cycle-time-by-type', filters],
    queryFn: () =>
      apiFetch<CycleTimeByTypeResp>('/api/metrics/cycle-time-by-type', filtersToQuery(filters)),
  });

  if (flowLoading) {
    return (
      <div className="page">
        <h2>Flow Metrics</h2>
        <SkeletonChart height={240} />
        <SkeletonChart height={200} />
        <div className="metric-grid">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }
  if (flowError || !flow) {
    return (
      <div className="page">
        <h2>Flow Metrics</h2>
        <ErrorCard
          message={(flowError as Error | undefined)?.message ?? 'No data'}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  const efficiencyMeta: MetricCardMeta = {
    ...(flow.meta.efficiency ?? {}),
    prereq: {
      ok: flow.data.flowEfficiency.prereqOk,
      reason: flow.data.flowEfficiency.reason,
    },
  };

  const noFlowData =
    flow.data.throughput.length === 0 &&
    flow.data.wipSeries.every((p) => p.count === 0) &&
    (cbt?.data.nTotal ?? 0) === 0;
  if (noFlowData) {
    return (
      <div className="page">
        <h2>Flow Metrics</h2>
        <EmptyState
          headline="No Jira issue activity in scope"
          reason="No issues moved through statuses or were resolved within the active window. Check the Jira project filter, the time window, or whether the project has been synced."
          docsHref="docs/metrics.md#flow-framework-metrics-kersten--vacanti"
        />
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Flow Metrics</h2>

      <div className="chart-wrap">
        <h3>
          Throughput (per week) <TrendSparkline metricId="flow_throughput" unit="count" />
        </h3>
        <Chart height={280}>
          <BarChart data={flow.data.throughput} margin={{ top: 8, right: 8, bottom: 24, left: 0 }}>
            <ChartGrid />
            <ChartXAxis dataKey="week" dataType="week" />
            <ChartYAxis />
            <Tooltip
              content={
                <ChartTooltip unit="count" labelKey="week" labelFormatter={formatWeekLong} />
              }
            />
            <Bar
              dataKey="count"
              fill={palette[0]}
              label={{
                position: 'top',
                fill: 'var(--color-text-muted)',
                fontSize: 11,
                fontFamily: 'var(--font-mono)',
              }}
            />
          </BarChart>
        </Chart>
      </div>

      <div className="chart-wrap">
        <h3>WIP over time</h3>
        <Chart height={240}>
          <AreaChart data={flow.data.wipSeries} margin={{ top: 8, right: 8, bottom: 24, left: 0 }}>
            <ChartGradient id="wip-fill" tokenName="chart-2" />
            <ChartGrid />
            <ChartXAxis dataKey="day" dataType="day" />
            <ChartYAxis domain={[wipDomainMin(flow.data.wipSeries), 'auto']} allowDataOverflow />
            <Tooltip
              content={
                <ChartTooltip unit="count" labelKey="day" labelFormatter={formatDayLong} />
              }
            />
            <Area
              type="monotone"
              dataKey="count"
              stroke={palette[1]}
              fill="url(#wip-fill)"
              strokeWidth={2}
            />
          </AreaChart>
        </Chart>
      </div>

      <div className="metric-grid">
        <MetricCard title="Flow Efficiency" meta={efficiencyMeta}>
          <div className="big-number">
            {flow.data.flowEfficiency.value !== null
              ? `${(flow.data.flowEfficiency.value * 100).toFixed(1)}%`
              : '—'}
          </div>
          {flow.data.flowEfficiency.prereqOk && (
            <p className="subtle">{flow.data.flowEfficiency.reason}</p>
          )}
        </MetricCard>
      </div>

      <div className="chart-wrap">
        <h3>Flow Distribution (feature / defect / debt / risk)</h3>
        <Chart height={200}>
          <BarChart data={flow.data.flowDistribution}>
            <ChartGrid />
            <ChartXAxis dataKey="type" />
            <ChartYAxis />
            <Tooltip content={<ChartTooltip unit="count" />} />
            <Legend content={<ChartLegend />} />
            <Bar
              dataKey="count"
              label={{
                position: 'top',
                fill: 'var(--color-text-muted)',
                fontSize: 11,
                fontFamily: 'var(--font-mono)',
              }}
            >
              {flow.data.flowDistribution.map((_, i) => (
                <Cell key={i} fill={palette[i % palette.length]} />
              ))}
            </Bar>
          </BarChart>
        </Chart>
      </div>

      {/* Cycle time by issue type — small multiples (replaces aggregate) */}
      <section className="chart-wrap">
        <h3>Cycle time — by issue type (top 5)</h3>
        <p className="subtle">
          Cycle-time cohorts differ in shape across issue types (Bug vs Story vs Task). Rendered as
          small multiples instead of a single aggregate.
        </p>
        {cbt && cbt.data.perType.length > 0 ? (
          <div className="metric-grid">
            {cbt.data.perType.map((bucket) => (
              <MetricCard
                key={bucket.type}
                title={`${bucket.type} cycle`}
                meta={{ space: ['E'], sampleN: bucket.n, metric: 'flow_cycle_time_by_type' }}
              >
                <Boxplot dist={bucket.dist} unit="seconds" />
              </MetricCard>
            ))}
          </div>
        ) : (
          <p className="subtle">No resolved issues by type in scope.</p>
        )}
      </section>

      {/* Cumulative Flow Diagram */}
      <section className="chart-wrap">
        <h3>
          Cumulative Flow Diagram
          {boards && boards.boards.length > 0 && (
            <>
              {' '}
              <label>
                <span className="subtle">board:</span>{' '}
                <select
                  value={activeBoardId ?? ''}
                  onChange={(e) => setBoardId(Number(e.target.value))}
                >
                  {boards.boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </h3>
        {!cfd || !cfd.data.prereq.ok ? (
          <PrereqWarning
            reason={
              cfd?.data.prereq.reason ??
              'no board configuration ingested — this board has no column config available to draw a CFD.'
            }
          />
        ) : (
          <Chart height={340}>
            <AreaChart
              data={cfd.data.buckets.map((b) => ({ day: b.day.slice(0, 10), ...b.counts }))}
              margin={{ top: 8, right: 8, bottom: 24, left: 0 }}
            >
              {cfd.data.columns.map((col, i) => (
                <ChartGradient
                  key={`grad-${col.name}`}
                  id={`cfd-grad-${i}`}
                  tokenName={`chart-${(i % 6) + 1}`}
                  fromOpacity={0.6}
                  toOpacity={0.2}
                />
              ))}
              <ChartGrid />
              <ChartXAxis dataKey="day" dataType="day" />
              <ChartYAxis />
              <Tooltip
                content={
                  <ChartTooltip unit="count" labelKey="day" labelFormatter={formatDayLong} />
                }
              />
              <Legend content={<ChartLegend />} />
              {cfd.data.columns.map((col, i) => (
                <Area
                  key={col.name}
                  type="monotone"
                  dataKey={col.name}
                  stackId="1"
                  stroke={palette[i % palette.length]}
                  fill={`url(#cfd-grad-${i})`}
                  strokeWidth={1.5}
                />
              ))}
            </AreaChart>
          </Chart>
        )}
      </section>

      {/* Stage-time bottleneck view — aggregate glance before drill-down */}
      <section className="chart-wrap">
        <h3>Stage time — where work waits</h3>
        {!tis || !tis.data.prereq.ok ? (
          <PrereqWarning
            reason={tis?.data.prereq.reason ?? 'no board column configuration available.'}
          />
        ) : (
          <StageTimeBar perColumn={tis.data.perColumn} />
        )}
      </section>

      <div className="little-law">
        <h3>Little's Law sanity check</h3>
        <p>
          avg WIP = <span className="num">{flow.data.littleLaw.avgWip.toFixed(2)}</span> · avg
          throughput/wk = <span className="num">{flow.data.littleLaw.avgThroughput.toFixed(2)}</span>{' '}
          · avg cycle time (days) ={' '}
          <span className="num">{flow.data.littleLaw.avgCycleTime.toFixed(1)}</span> ·{' '}
          <strong
            className={flow.data.littleLaw.consistent ? 'good' : 'warn'}
            title={
              flow.data.littleLaw.consistent
                ? "Throughput × cycle_time ≈ WIP — Little's Law holds"
                : "Throughput × cycle_time diverges from WIP — likely measurement issue (stale tickets? wrong status category mapping?)"
            }
          >
            {flow.data.littleLaw.consistent ? '✓ consistent' : '⚠ inconsistent'}
          </strong>
        </p>
      </div>
    </div>
  );
}

/**
 * Pick a Y-axis floor for the WIP area chart that reveals real variation.
 * When WIP ranges 735–745, starting at 0 wastes 95% of the plot area as
 * empty space and hides the trend. We start a little below the observed
 * min (clamped to 0) so the shape of the curve is actually visible.
 */
function wipDomainMin(series: Array<{ day: string; count: number }>): number {
  if (series.length === 0) return 0;
  const min = Math.min(...series.map((p) => p.count));
  const max = Math.max(...series.map((p) => p.count));
  const spread = max - min;
  // If spread is tiny relative to absolute values, zoom in. Otherwise stay at 0.
  if (spread === 0 || min < spread * 3) return 0;
  return Math.max(0, Math.floor(min - Math.max(1, spread * 0.2)));
}
