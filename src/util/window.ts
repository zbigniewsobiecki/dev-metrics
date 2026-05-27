/**
 * Time window for incremental sync.
 *
 * `from` and `to` are inclusive ISO-8601 bounds; `null` means open-ended.
 * `fullResync` makes the per-resource watermark in the database be ignored,
 * but `from` is still respected as the floor.
 */
export interface TimeWindow {
  from: string | null;
  to: string | null;
  fullResync: boolean;
}

/**
 * Resolve the effective lower bound for an incremental fetch.
 *
 * Precedence rules:
 *   - fullResync=true → use `window.from` (or null = unbounded).
 *   - else → MAX(window.from, watermark) so the more restrictive bound wins.
 *            null watermark and null from → null (unbounded).
 *
 * Comparing ISO-8601 strings lexicographically is correct as long as both are
 * UTC-normalized (Z suffix or numeric offset, no timezone names). Our writers
 * always normalize, so string compare is safe.
 */
export function effectiveFrom(window: TimeWindow, watermark: string | null): string | null {
  if (window.fullResync) return window.from;
  if (window.from === null) return watermark;
  if (watermark === null) return window.from;
  return window.from > watermark ? window.from : watermark;
}

/**
 * Inclusive upper-bound check. Returns true if `ts` is within the window's `to`,
 * or if `to` is null (open-ended).
 */
export function withinWindow(ts: string, window: TimeWindow): boolean {
  if (window.to === null) return true;
  return ts <= window.to;
}

/**
 * Default for first-run unbounded fetches: 1 year back from now, ISO-8601 UTC.
 */
export function oneYearAgoIso(now: Date = new Date()): string {
  const d = new Date(now.getTime());
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d.toISOString();
}

/**
 * Convenience constructor used by orchestrators and tests.
 */
export function makeWindow(opts: Partial<TimeWindow> = {}): TimeWindow {
  return {
    from: opts.from ?? null,
    to: opts.to ?? null,
    fullResync: opts.fullResync ?? false,
  };
}
