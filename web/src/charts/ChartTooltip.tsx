import type { ReactNode } from 'react';
import { formatValue } from '../util/formatDuration';

type Unit = 'seconds' | 'count' | 'ratio' | 'percent' | 'score';

export interface ChartTooltipPayloadItem {
  name?: ReactNode;
  value?: number | string | null;
  color?: string;
  /** Upstream data object — used when a series carries percentile metadata. */
  payload?: { percentile?: string } & Record<string, unknown>;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: ReactNode;
  /** How to format numeric values. Defaults to 'count'. */
  unit?: Unit;
  /** When true, renders a footer line with the sample size. */
  showN?: boolean;
  /** Sample size for the footer. */
  n?: number;
  /**
   * Format the header label. Recharts' own `labelFormatter` prop is only
   * applied by its default tooltip — custom `content` receives the raw label,
   * so we re-expose the hook here.
   */
  labelFormatter?: (label: string) => string;
  /**
   * Read the header label from `payload[0].payload[labelKey]` instead of
   * Recharts' `label` prop. Works around categorical axes where `label`
   * can arrive as an index rather than the data-key value.
   */
  labelKey?: string;
}

/*
 * Custom Recharts tooltip renderer. Pass as the `content` prop of a `<Tooltip>`.
 * Renders:
 *   [label]
 *   [swatch] [name] [formattedValue] [percentile tag?]
 *   ...
 *   n = N (optional)
 *
 * Tokens drive surface/border/shadow; typography uses mono tabular-nums for
 * values so columns align across series. Returns null when inactive or when
 * the payload is empty so no empty tooltip floats over the chart.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  unit = 'count',
  showN,
  n,
  labelFormatter,
  labelKey,
}: ChartTooltipProps) {
  if (!active) return null;
  if (!payload || payload.length === 0) return null;

  const rawFromPayload =
    labelKey && payload[0]?.payload && payload[0].payload[labelKey] !== undefined
      ? payload[0].payload[labelKey]
      : undefined;
  const rawLabel = rawFromPayload !== undefined ? String(rawFromPayload) : label;
  const displayLabel =
    labelFormatter && typeof rawLabel === 'string' ? labelFormatter(rawLabel) : rawLabel;

  return (
    <div className="chart-tooltip" role="tooltip">
      {displayLabel !== undefined && displayLabel !== null && displayLabel !== '' && (
        <div className="chart-tooltip__label">{displayLabel}</div>
      )}
      <ul className="chart-tooltip__rows">
        {payload.map((item, i) => {
          const value = typeof item.value === 'number' ? formatValue(item.value, unit) : item.value;
          const percentile = item.payload?.percentile;
          return (
            <li key={i} className="chart-tooltip__row">
              {item.color && (
                <span
                  className="chart-tooltip__swatch"
                  style={{ background: item.color }}
                  aria-hidden="true"
                />
              )}
              <span className="chart-tooltip__name">{item.name}</span>
              <span className="chart-tooltip__value num">{value}</span>
              {percentile && (
                <span className="chart-tooltip__percentile">{String(percentile).toUpperCase()}</span>
              )}
            </li>
          );
        })}
      </ul>
      {showN && typeof n === 'number' && (
        <div className="chart-tooltip__n">
          <span className="num">n = {n}</span>
        </div>
      )}
    </div>
  );
}
