/**
 * Adaptive seconds→minutes→hours→days formatter — picks the right unit per
 * VALUE, not per chart. Pickup Time on a single axis can span seconds to days;
 * formatting per tick keeps both ends honest.
 *
 * Returns "—" for null so callers can pipe distribution percentiles directly.
 */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds === undefined) return '—';
  if (seconds < 60) return `${seconds.toFixed(0)}s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(0)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`;
  return `${(seconds / 86400).toFixed(1)}d`;
}

/**
 * Longer, human-phrased version of formatDuration for hero headlines.
 * "15.9 days" instead of "15.9d", with proper pluralization.
 */
export function formatDurationLong(seconds: number | null): string {
  if (seconds === null || seconds === undefined) return '—';
  // Sub-second values represent identical timestamps (e.g. the first review
  // WAS the approval). "0 seconds" reads like a bug — "Instant" names the
  // pattern honestly.
  if (seconds < 1) return 'Instant';
  if (seconds < 60) {
    const n = Math.round(seconds);
    return `${n} ${n === 1 ? 'second' : 'seconds'}`;
  }
  if (seconds < 3600) {
    const n = Math.round(seconds / 60);
    return `${n} ${n === 1 ? 'minute' : 'minutes'}`;
  }
  if (seconds < 86400) {
    const n = seconds / 3600;
    return `${n.toFixed(1)} ${n === 1 ? 'hour' : 'hours'}`;
  }
  const n = seconds / 86400;
  return `${n.toFixed(1)} ${n === 1 ? 'day' : 'days'}`;
}

/**
 * Format a value with the given unit. Used by the boxplot + sparkline tooltip.
 */
export function formatValue(
  value: number | null,
  unit: 'seconds' | 'count' | 'ratio' | 'percent' | 'score' = 'count',
): string {
  if (value === null || value === undefined) return '—';
  if (unit === 'seconds') return formatDuration(value);
  if (unit === 'ratio') return `${(value * 100).toFixed(1)}%`;
  if (unit === 'percent') return `${value.toFixed(1)}%`;
  return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
}
