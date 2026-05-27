interface ChartGradientProps {
  /** Unique id; use the same value as the `fill={`url(#${id})`}` on your Area/Bar. */
  id: string;
  /** Token suffix, e.g. "chart-1". */
  tokenName: string;
  /** Gradient direction. 'y' = top→bottom (default); 'x' = left→right. */
  direction?: 'x' | 'y';
  /** Opacity of the darker stop (default 0.6). */
  fromOpacity?: number;
  /** Opacity of the lighter stop (default 0.05). */
  toOpacity?: number;
}

/*
 * Emits a SVG <defs><linearGradient> block bound to a chart palette token.
 * Drop inside a Recharts chart element and reference via `url(#${id})`:
 *
 *   <Chart>
 *     <AreaChart data={...}>
 *       <ChartGradient id="throughput-fill" tokenName="chart-1" />
 *       <Area fill="url(#throughput-fill)" ... />
 *     </AreaChart>
 *   </Chart>
 */
export function ChartGradient({
  id,
  tokenName,
  direction = 'y',
  fromOpacity = 0.6,
  toOpacity = 0.05,
}: ChartGradientProps) {
  const color = `var(--${tokenName})`;
  const coords = direction === 'y' ? { x1: '0', x2: '0', y1: '0', y2: '1' } : { x1: '0', x2: '1', y1: '0', y2: '0' };
  return (
    <defs>
      <linearGradient id={id} {...coords}>
        <stop offset="5%" stopColor={color} stopOpacity={fromOpacity} />
        <stop offset="95%" stopColor={color} stopOpacity={toOpacity} />
      </linearGradient>
    </defs>
  );
}
