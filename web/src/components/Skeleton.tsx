/*
 * Skeleton primitives. Shapes match the final-layout dimensions of the cards,
 * charts, and tables they stand in for, so the layout doesn't shift when real
 * data replaces them. A shimmer keyframe in styles/skeleton.css animates the
 * gradient; `prefers-reduced-motion` disables the animation (handled by the
 * global motion.css rule).
 */

interface Sized {
  width?: string | number;
  height?: string | number;
}

function cssLen(v: string | number | undefined): string | undefined {
  if (v === undefined) return undefined;
  return typeof v === 'number' ? `${v}px` : v;
}

export function SkeletonLine({ width = '100%', height = 12 }: Sized = {}) {
  return (
    <span
      className="skeleton-line"
      aria-hidden
      style={{ width: cssLen(width), height: cssLen(height) }}
    />
  );
}

export function SkeletonBlock({ width = '100%', height = 120 }: Sized = {}) {
  return (
    <div
      className="skeleton-block"
      aria-hidden
      style={{ width: cssLen(width), height: cssLen(height) }}
    />
  );
}

/** Skeleton shaped like a MetricCard: short title, tag row, tall body. */
export function SkeletonCard() {
  return (
    <div className="skeleton-card" role="status" aria-label="Loading metric">
      <SkeletonLine width="45%" height={12} />
      <div className="skeleton-card__tags" aria-hidden>
        <SkeletonLine width={24} height={14} />
        <SkeletonLine width={42} height={14} />
      </div>
      <SkeletonBlock height={72} />
    </div>
  );
}

/** Skeleton shaped like a chart: full-width block at the chart's height. */
export function SkeletonChart({ height = 240 }: { height?: number }) {
  return (
    <div
      className="skeleton-chart"
      role="status"
      aria-label="Loading chart"
      style={{ height: cssLen(height) }}
    >
      <SkeletonBlock height="100%" />
    </div>
  );
}

/** Skeleton shaped like a table: header row + data rows × columns. */
export function SkeletonTable({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  const grid = `repeat(${columns}, minmax(0, 1fr))`;
  return (
    <div className="skeleton-table" role="status" aria-label="Loading table">
      <div className="skeleton-table__row" style={{ gridTemplateColumns: grid }}>
        {Array.from({ length: columns }).map((_, i) => (
          <SkeletonLine key={`h-${i}`} width="60%" height={10} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={`r-${r}`}
          className="skeleton-table__row"
          style={{ gridTemplateColumns: grid }}
        >
          {Array.from({ length: columns }).map((_, c) => (
            <SkeletonLine key={`r-${r}-c-${c}`} width={c === 0 ? '80%' : '50%'} height={12} />
          ))}
        </div>
      ))}
    </div>
  );
}
