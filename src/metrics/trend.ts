import type { Db } from '../db/client.js';
import type { MetricScope } from './scope.js';

export interface TrendBucket {
  from: string;
  to: string;
  weekStart: string;
}

export interface TrendPoint {
  weekStart: string;
  value: number | null;
}

const WEEK_MS = 7 * 86400 * 1000;

/**
 * Split the trailing `weeks` × 7 days ending at scope.to (or now if scope.to
 * is null/undefined) into contiguous 7-day buckets, oldest first.
 *
 * Each bucket's `weekStart` is its lower bound — convenient for axis labels.
 */
export function weekBuckets(scope: MetricScope, weeks: number): TrendBucket[] {
  const upperBoundIso = scope.to ?? new Date().toISOString();
  const upperMs = new Date(upperBoundIso).getTime();
  const buckets: TrendBucket[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const toMs = upperMs - i * WEEK_MS;
    const fromMs = toMs - WEEK_MS;
    const from = new Date(fromMs).toISOString();
    const to = new Date(toMs).toISOString();
    buckets.push({ from, to, weekStart: from });
  }
  return buckets;
}

/**
 * Compute a trend series by running `metricFn` once per weekly bucket with a
 * narrowed scope (preserving repos / jiraProjects / team / boardId / etc.) and
 * extracting a single numeric value via `selector`.
 *
 * Trends are computed on-demand — no snapshot table — per spec strategic
 * decision #2.
 */
export async function computeTrend<T>(
  db: Db,
  scope: MetricScope,
  weeks: number,
  metricFn: (db: Db, narrowed: MetricScope) => Promise<T>,
  selector: (r: T) => number | null | undefined,
): Promise<TrendPoint[]> {
  const buckets = weekBuckets(scope, weeks);
  const series: TrendPoint[] = [];
  for (const b of buckets) {
    const narrowed: MetricScope = { ...scope, from: b.from, to: b.to };
    const result = await metricFn(db, narrowed);
    const v = selector(result);
    series.push({ weekStart: b.weekStart, value: v == null ? null : v });
  }
  return series;
}
