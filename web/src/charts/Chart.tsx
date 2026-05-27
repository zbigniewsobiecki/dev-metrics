import type { ReactNode } from 'react';
import { ResponsiveContainer } from 'recharts';
import { useChartReveal } from './useChartReveal';

interface ChartProps {
  /** Height in px. Default 240. */
  height?: number;
  /** Width fallback — usually ignored because ResponsiveContainer fills the parent. */
  width?: number | string;
  children: ReactNode;
}

/*
 * Thin wrapper around Recharts' ResponsiveContainer. Applies the shared
 * one-shot fade-in reveal (see useChartReveal) to the outer wrapper so every
 * chart in the app has cohesive entrance behaviour. Chart-specific primitives
 * (`ChartTooltip`, `ChartLegend`, axes, gradients) compose inside.
 */
export function Chart({ height = 240, width = '100%', children }: ChartProps) {
  const reveal = useChartReveal();
  return (
    <div className="chart-root" style={reveal.style}>
      <ResponsiveContainer width={width} height={height}>
        {children as React.ReactElement}
      </ResponsiveContainer>
    </div>
  );
}
