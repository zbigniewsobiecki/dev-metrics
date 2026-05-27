import { useQuery } from '@tanstack/react-query';
import { useFilters, filtersToQuery } from '../state/filters.js';
import { apiFetch } from '../api/client.js';
import { formatValue } from '../util/formatDuration.js';

type Percentile = 'p50' | 'p75' | 'p85' | 'p95';

interface Props {
  metricId: string;
  percentile?: Percentile;
  weeks?: number;
  unit?: 'seconds' | 'count' | 'ratio' | 'percent' | 'score';
}

interface TrendPoint {
  weekStart: string;
  value: number | null;
}

interface TrendResponse {
  data: { series: TrendPoint[] };
}

const VIEWBOX_WIDTH = 120;
const VIEWBOX_HEIGHT = 28;
const PADDING = 2;

/**
 * 12-week trend sparkline. Reads the rolling-trend endpoint backed by the
 * generic computeTrend helper. Null values render as gaps.
 *
 * Uses inline SVG rather than Recharts: testable in jsdom without measurement
 * helpers, sub-100 lines, no new dep.
 */
export default function TrendSparkline({
  metricId,
  percentile = 'p50',
  weeks = 12,
  unit = 'count',
}: Props) {
  const [filters] = useFilters();
  const baseQuery = filtersToQuery(filters);
  const query = { ...baseQuery, metric: metricId, weeks, percentile };

  const { data } = useQuery({
    queryKey: ['trend', metricId, percentile, weeks, baseQuery],
    queryFn: () => apiFetch<TrendResponse>('/api/metrics/trend', query),
  });

  const series = data?.data.series ?? [];
  const points = series
    .map((p, i) => ({ i, weekStart: p.weekStart, value: p.value }))
    .filter((p): p is { i: number; weekStart: string; value: number } => p.value !== null);

  if (points.length === 0) {
    return (
      <span className="sparkline empty" data-testid="sparkline-empty" title="no trend data yet">
        —
      </span>
    );
  }

  const values = points.map((p) => p.value);
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const range = maxV - minV || 1;
  const innerW = VIEWBOX_WIDTH - 2 * PADDING;
  const innerH = VIEWBOX_HEIGHT - 2 * PADDING;
  const stepX = series.length > 1 ? innerW / (series.length - 1) : 0;

  function xFor(i: number): number {
    return PADDING + i * stepX;
  }
  function yFor(v: number): number {
    return PADDING + innerH - ((v - minV) / range) * innerH;
  }

  // Build path with gap support (null values break the line).
  let path = '';
  let started = false;
  for (let i = 0; i < series.length; i++) {
    const v = series[i]?.value;
    if (v === null || v === undefined) {
      started = false;
      continue;
    }
    const x = xFor(i);
    const y = yFor(v);
    path += `${started ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)} `;
    started = true;
  }

  return (
    <span
      className="sparkline"
      title={`${metricId} (${percentile.toUpperCase()}) — last ${weeks}w; range ${formatValue(minV, unit)}…${formatValue(maxV, unit)}`}
    >
      <svg
        viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
        width={VIEWBOX_WIDTH}
        height={VIEWBOX_HEIGHT}
        role="img"
        aria-label={`${metricId} trend`}
      >
        <path d={path.trim()} fill="none" stroke="var(--color-brand)" strokeWidth={1.5} opacity={0.85} />
        {points.map((p) => (
          <circle
            key={p.weekStart}
            data-testid="sparkline-point"
            cx={xFor(p.i)}
            cy={yFor(p.value)}
            r={1.5}
            fill="var(--color-brand)"
          >
            <title>
              {p.weekStart.slice(0, 10)}: {formatValue(p.value, unit)}
            </title>
          </circle>
        ))}
      </svg>
    </span>
  );
}
