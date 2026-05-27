export class NotImplementedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotImplementedError';
  }
}

export interface BusinessHoursConfig {
  tz: string;
  workingDays: number[];
  workingHours: [number, number];
  holidays?: string[];
}

/**
 * Parse an ISO-8601 timestamp (with offset or 'Z') to a Date representing UTC instant.
 */
export function parseUtc(s: string): Date {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`invalid date string: ${s}`);
  }
  return d;
}

/**
 * Format a Date as a UTC ISO-8601 string ending in 'Z'.
 */
export function formatIso(d: Date): string {
  return d.toISOString();
}

/**
 * Canonical-UTC-ISO regex: `YYYY-MM-DDTHH:MM:SS.sssZ`.
 * Used by the schema invariant: every stored timestamp string must match this.
 */
const CANONICAL_UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function isCanonicalUtcIso(s: string): boolean {
  return CANONICAL_UTC_ISO.test(s);
}

/**
 * Normalize an external timestamp to canonical UTC ISO-8601.
 *
 * Accepts:
 *   - canonical UTC ISO (`...Z` with millis) — returned unchanged
 *   - ISO-8601 with any offset (e.g. `2026-04-17T09:30:00.123+0200`)
 *   - epoch milliseconds as a `number`
 *   - epoch milliseconds as a string (`"1563269902778"` or even `"1563269902778.0"` as
 *     coerced by SQLite for legacy rows)
 *
 * Throws on unparseable input. Idempotent for already-canonical strings.
 *
 * Used at every Jira ingestor's write boundary. The lex-compare assumptions baked
 * into `withinWindow`, `effectiveFrom`, and `pruneBefore` only hold when stored
 * values match `CANONICAL_UTC_ISO`.
 */
export function toUtcIso(input: string | number): string {
  if (typeof input === 'string') {
    // Fast path: already canonical.
    if (CANONICAL_UTC_ISO.test(input)) return input;
    // Stringified epoch-ms (possibly with trailing `.0` from SQLite numeric coercion).
    if (/^-?\d+(?:\.\d+)?$/.test(input)) {
      const n = Number(input);
      if (!Number.isFinite(n)) throw new Error(`invalid timestamp: ${input}`);
      return new Date(n).toISOString();
    }
    // Try to parse as ISO-with-offset.
    const d = new Date(input);
    if (Number.isNaN(d.getTime())) throw new Error(`invalid timestamp: ${input}`);
    return d.toISOString();
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error(`invalid timestamp: ${input}`);
    return new Date(input).toISOString();
  }
  throw new Error(`invalid timestamp type: ${typeof input}`);
}

/**
 * Convenience wrapper: returns null when input is null/undefined, else canonical UTC ISO.
 */
export function toUtcIsoOrNull(input: string | number | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  return toUtcIso(input);
}

/**
 * Compute the elapsed seconds between two timestamps, optionally restricted to business hours.
 *
 * Full DST/holiday-aware business-hours math is implemented in `src/metrics/business-hours.ts`
 * (delivered by plan 4). Plan 1 supplies the null-config (wall-clock) path and the type contract.
 */
export function businessHoursBetween(
  start: Date,
  end: Date,
  cfg: BusinessHoursConfig | null,
): number {
  if (cfg === null) {
    return (end.getTime() - start.getTime()) / 1000;
  }
  throw new NotImplementedError(
    'business-hours math with a non-null config is implemented in plan 4',
  );
}
