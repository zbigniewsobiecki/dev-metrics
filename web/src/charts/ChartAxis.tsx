import type { CSSProperties, ReactElement } from 'react';
import { CartesianGrid, XAxis, type XAxisProps, YAxis, type YAxisProps } from 'recharts';
import { formatDayTick, formatWeekTick } from './formatAxisLabel';

/*
 * Shared axis + grid defaults for charts. Exposed as constants so tests (and
 * callsites that compose Recharts directly) can assert the contract without
 * reaching into rendered SVG.
 *
 * Token strings use `var(--...)` so the DOM inherits the live theme values
 * at paint time. Recharts accepts CSS vars in `fill`/`stroke` props.
 */

export function axisTickStyle(): CSSProperties {
  return {
    fill: 'var(--color-text-muted)',
    fontSize: 'var(--font-size-xs)',
    fontFamily: 'var(--font-mono)',
  };
}

export const AXIS_LINE_STYLE = {
  stroke: 'var(--color-border)',
};

export const TICK_LINE_STYLE = {
  stroke: 'var(--color-border)',
};

export const GRID_STROKE = 'var(--color-border)';
export const GRID_STROKE_DASHARRAY = '3 3';

export type AxisDataType = 'week' | 'day' | 'category';

function tickFormatterFor(type: AxisDataType | undefined): ((value: string) => string) | undefined {
  if (type === 'week') return formatWeekTick;
  if (type === 'day') return formatDayTick;
  return undefined;
}

interface RechartsTickProps {
  x?: number;
  y?: number;
  payload?: { value?: string | number };
}

/**
 * Custom rotated tick renderer. Recharts' default tick rendering with
 * `angle={-35}` + style-object `tick` is flaky in some version/layout
 * combos — the labels disappear entirely. Rendering the text element
 * ourselves guarantees visibility and precise positioning.
 */
function rotatedTickRenderer(
  formatter: ((value: string) => string) | undefined,
): (props: RechartsTickProps) => ReactElement {
  return function RotatedTick(props) {
    const { x = 0, y = 0, payload } = props;
    const raw = payload?.value !== undefined ? String(payload.value) : '';
    const label = formatter ? formatter(raw) : raw;
    return (
      <g transform={`translate(${x},${y})`}>
        <text
          x={0}
          y={0}
          dy={12}
          textAnchor="end"
          transform="rotate(-35)"
          fill="var(--color-text-muted)"
          fontSize={11}
          fontFamily="var(--font-mono)"
        >
          {label}
        </text>
      </g>
    );
  };
}

/**
 * X axis with token-driven defaults. When `dataType` is `'week'` or `'day'`,
 * tick labels are reformatted to human-readable dates and the axis rotates
 * to fit denser windows without collisions.
 */
export function ChartXAxis(
  props: Omit<XAxisProps, 'tick' | 'axisLine' | 'tickLine'> & { dataType?: AxisDataType },
) {
  const { dataType, ...rest } = props;
  const tickFormatter = tickFormatterFor(dataType);
  const rotated = dataType === 'week' || dataType === 'day';
  if (rotated) {
    return (
      <XAxis
        type="category"
        tick={rotatedTickRenderer(tickFormatter) as never}
        axisLine={AXIS_LINE_STYLE}
        tickLine={TICK_LINE_STYLE}
        height={60}
        interval={0}
        minTickGap={0}
        {...rest}
      />
    );
  }
  return (
    <XAxis
      tick={axisTickStyle() as never}
      axisLine={AXIS_LINE_STYLE}
      tickLine={TICK_LINE_STYLE}
      {...rest}
    />
  );
}

/** Y axis with token-driven defaults. */
export function ChartYAxis(props: Omit<YAxisProps, 'tick' | 'axisLine' | 'tickLine'>) {
  return (
    <YAxis
      tick={axisTickStyle() as never}
      axisLine={AXIS_LINE_STYLE}
      tickLine={TICK_LINE_STYLE}
      {...props}
    />
  );
}

/** Shared gridline configuration — dashed, muted, low-opacity. */
export function ChartGrid(props: { vertical?: boolean; horizontal?: boolean }) {
  return (
    <CartesianGrid
      stroke={GRID_STROKE}
      strokeDasharray={GRID_STROKE_DASHARRAY}
      opacity={0.4}
      vertical={props.vertical ?? false}
      horizontal={props.horizontal ?? true}
    />
  );
}
