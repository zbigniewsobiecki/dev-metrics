import type { ReactNode } from 'react';

interface LegendPayloadItem {
  value?: ReactNode;
  color?: string;
  type?: string;
  dataKey?: string | number;
}

interface ChartLegendProps {
  payload?: LegendPayloadItem[];
}

/*
 * Custom Recharts legend renderer. Pass as the `content` prop of a `<Legend>`.
 * Token-driven swatch + label; no layout box so callers can place the legend
 * wherever the chart composition needs.
 */
export function ChartLegend({ payload }: ChartLegendProps) {
  if (!payload || payload.length === 0) return null;
  return (
    <ul className="chart-legend">
      {payload.map((item, i) => (
        <li key={i} className="chart-legend__item">
          {item.color && (
            <span
              className="chart-legend__swatch"
              style={{ background: item.color }}
              aria-hidden="true"
            />
          )}
          <span className="chart-legend__label">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}
