import { formatValue } from '../util/formatDuration.js';

export interface Distribution {
  n: number;
  min: number | null;
  p50: number | null;
  p75: number | null;
  p85: number | null;
  p95: number | null;
  max: number | null;
}

interface Props {
  dist: Distribution;
  unit?: 'seconds' | 'count' | 'ratio' | 'percent' | 'score';
  /** Smaller boxplot for inline use on dense pages. Default false. */
  compact?: boolean;
}

interface TickSpec {
  key: 'min' | 'p50' | 'p75' | 'p85' | 'p95' | 'max';
  value: number;
  emphasised: boolean;
}

const VIEWBOX_WIDTH = 400;
const VIEWBOX_HEIGHT = 60;
const PADDING_X = 8;
const TICK_AXIS_Y = 38;
const LABEL_Y = 56;

/**
 * Skew-honest distribution viz. Replaces the previous DistributionBar.
 * Uses min, P50, P75, P85, P95, max — no mean. Median + P85 emphasised.
 *
 * Implemented as plain SVG rather than via Recharts: jsdom can't compute
 * Recharts layout reliably, and a 6-tick whisker chart needs no library.
 */
export default function Boxplot({ dist, unit = 'count', compact = false }: Props) {
  if (dist.n === 0) {
    return (
      <div className="boxplot empty">
        <span className="boxplot-empty-marker">n = 0 (no samples in scope)</span>
      </div>
    );
  }

  // Build the list of ticks that have non-null values.
  const ticks: TickSpec[] = [
    { key: 'min', value: dist.min ?? 0, emphasised: false },
    { key: 'p50', value: dist.p50 ?? 0, emphasised: true },
    { key: 'p75', value: dist.p75 ?? 0, emphasised: false },
    { key: 'p85', value: dist.p85 ?? 0, emphasised: true },
    { key: 'p95', value: dist.p95 ?? 0, emphasised: false },
    { key: 'max', value: dist.max ?? 0, emphasised: false },
  ].filter((t): t is TickSpec & { value: number } => t.value !== null);

  const minValue = dist.min ?? 0;
  const maxValue = dist.max ?? 1;
  const range = maxValue - minValue || 1;
  const innerWidth = VIEWBOX_WIDTH - 2 * PADDING_X;

  function xFor(value: number): number {
    return PADDING_X + ((value - minValue) / range) * innerWidth;
  }

  const p75 = dist.p75 ?? minValue;
  const p95 = dist.p95 ?? maxValue;

  return (
    <div className={`boxplot${compact ? ' compact' : ''}`}>
      <svg viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`} role="img" aria-label="distribution boxplot">
        {/* Whisker line: min → max. Uses token-driven muted colour. */}
        <line
          x1={xFor(minValue)}
          x2={xFor(maxValue)}
          y1={TICK_AXIS_Y}
          y2={TICK_AXIS_Y}
          className="boxplot-whisker"
          stroke="var(--color-text-muted)"
          strokeWidth={1}
        />
        {/* Box: P75 → P95. Brand-coloured at low opacity. */}
        <rect
          x={xFor(p75)}
          y={TICK_AXIS_Y - 8}
          width={Math.max(0, xFor(p95) - xFor(p75))}
          height={16}
          className="boxplot-box"
          fill="var(--color-brand)"
          fillOpacity={0.18}
        />
        {ticks.map((t) => (
          <g
            key={t.key}
            data-testid={`boxplot-tick-${t.key}`}
            className={`boxplot-tick ${t.emphasised ? 'emphasis' : ''}`.trim()}
          >
            <line
              x1={xFor(t.value)}
              x2={xFor(t.value)}
              y1={TICK_AXIS_Y - (t.emphasised ? 14 : 8)}
              y2={TICK_AXIS_Y + (t.emphasised ? 14 : 8)}
              stroke={t.emphasised ? 'var(--color-brand)' : 'var(--color-text-muted)'}
              strokeWidth={t.emphasised ? 2 : 1}
            />
            <text
              x={xFor(t.value)}
              y={LABEL_Y}
              textAnchor="middle"
              fontSize={t.emphasised ? 11 : 10}
              fontFamily="var(--font-mono)"
              fill={t.emphasised ? 'var(--color-text)' : 'var(--color-text-muted)'}
            >
              {formatValue(t.value, unit)}
            </text>
            <text
              x={xFor(t.value)}
              y={TICK_AXIS_Y - (t.emphasised ? 18 : 12)}
              textAnchor="middle"
              fontSize={9}
              fontFamily="var(--font-mono)"
              fill="var(--color-text-subtle)"
            >
              {t.key.toUpperCase()}
            </text>
          </g>
        ))}
      </svg>
      <div className="boxplot-footer">
        <span className="num">n = {dist.n}</span>
      </div>
    </div>
  );
}
