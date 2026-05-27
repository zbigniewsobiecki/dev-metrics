import { quantile } from 'simple-statistics';

export interface Distribution {
  n: number;
  min: number | null;
  p50: number | null;
  p75: number | null;
  p85: number | null;
  p95: number | null;
  max: number | null;
}

/**
 * Compute a distribution from a sample. Deliberately omits arithmetic mean
 * — cycle times and PR sizes are right-skewed, and means mislead.
 */
export function percentiles(values: number[]): Distribution {
  if (values.length === 0) {
    return { n: 0, min: null, p50: null, p75: null, p85: null, p95: null, max: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  return {
    n: sorted.length,
    min: sorted[0] ?? null,
    p50: quantile(sorted, 0.5),
    p75: quantile(sorted, 0.75),
    p85: quantile(sorted, 0.85),
    p95: quantile(sorted, 0.95),
    max: sorted[sorted.length - 1] ?? null,
  };
}
