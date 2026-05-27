import { describe, expect, it } from 'vitest';
import {
  businessHoursBetween,
  formatIso,
  isCanonicalUtcIso,
  NotImplementedError,
  parseUtc,
  toUtcIso,
  toUtcIsoOrNull,
} from './dates.js';

describe('parseUtc', () => {
  it('normalizes an offset timestamp to UTC instant', () => {
    const d = parseUtc('2026-04-17T09:30:00.000+02:00');
    expect(d.toISOString()).toBe('2026-04-17T07:30:00.000Z');
  });

  it('accepts a Z-suffixed timestamp', () => {
    const d = parseUtc('2026-04-17T09:30:00.000Z');
    expect(d.toISOString()).toBe('2026-04-17T09:30:00.000Z');
  });

  it('throws on invalid input', () => {
    expect(() => parseUtc('not-a-date')).toThrow();
  });
});

describe('formatIso', () => {
  it('returns UTC ISO-8601 with Z suffix', () => {
    const s = formatIso(new Date('2026-04-17T07:30:00Z'));
    expect(s).toBe('2026-04-17T07:30:00.000Z');
  });
});

describe('isCanonicalUtcIso', () => {
  it('matches canonical Z-suffixed ISO with milliseconds', () => {
    expect(isCanonicalUtcIso('2026-04-17T07:30:00.000Z')).toBe(true);
  });

  it('rejects offset-suffixed strings', () => {
    expect(isCanonicalUtcIso('2026-04-17T09:30:00.000+02:00')).toBe(false);
    expect(isCanonicalUtcIso('2026-04-17T09:30:00.000+0200')).toBe(false);
  });

  it('rejects strings without milliseconds', () => {
    expect(isCanonicalUtcIso('2026-04-17T07:30:00Z')).toBe(false);
  });

  it('rejects epoch-ms strings', () => {
    expect(isCanonicalUtcIso('1563269902778')).toBe(false);
    expect(isCanonicalUtcIso('1563269902778.0')).toBe(false);
  });
});

describe('toUtcIso', () => {
  it('returns a canonical Z string unchanged', () => {
    expect(toUtcIso('2026-04-17T07:30:00.000Z')).toBe('2026-04-17T07:30:00.000Z');
  });

  it('normalizes an ISO with offset to UTC', () => {
    expect(toUtcIso('2026-04-17T09:30:00.000+02:00')).toBe('2026-04-17T07:30:00.000Z');
    expect(toUtcIso('2026-04-17T09:30:00.000+0200')).toBe('2026-04-17T07:30:00.000Z');
    expect(toUtcIso('2026-04-17T09:30:00-05:00')).toBe('2026-04-17T14:30:00.000Z');
  });

  it('normalizes a numeric epoch-ms', () => {
    expect(toUtcIso(1563269902778)).toBe('2019-07-16T09:38:22.778Z');
  });

  it('normalizes a stringified epoch-ms (legacy SQLite-coerced format)', () => {
    expect(toUtcIso('1563269902778')).toBe('2019-07-16T09:38:22.778Z');
    expect(toUtcIso('1563269902778.0')).toBe('2019-07-16T09:38:22.778Z');
  });

  it('throws on unparseable input', () => {
    expect(() => toUtcIso('not-a-date')).toThrow();
    expect(() => toUtcIso(Number.NaN)).toThrow();
    expect(() => toUtcIso(Number.POSITIVE_INFINITY)).toThrow();
  });

  it('is idempotent', () => {
    const once = toUtcIso('2026-04-17T09:30:00.000+02:00');
    expect(toUtcIso(once)).toBe(once);
  });
});

describe('toUtcIsoOrNull', () => {
  it('returns null for null/undefined', () => {
    expect(toUtcIsoOrNull(null)).toBeNull();
    expect(toUtcIsoOrNull(undefined)).toBeNull();
  });

  it('delegates to toUtcIso for actual values', () => {
    expect(toUtcIsoOrNull('1563269902778')).toBe('2019-07-16T09:38:22.778Z');
  });
});

describe('businessHoursBetween', () => {
  it('returns wall-clock seconds with null config', () => {
    const start = new Date('2026-04-17T08:00:00Z');
    const end = new Date('2026-04-17T10:00:00Z');
    expect(businessHoursBetween(start, end, null)).toBe(7200);
  });

  it.skip('respects working days in business-hours config — implemented in plan 4', () => {
    // deliberately skipped until plan 4 lands the full implementation
  });

  it('throws NotImplementedError with a non-null config (plan 1 scope)', () => {
    expect(() =>
      businessHoursBetween(new Date(), new Date(), {
        tz: 'UTC',
        workingDays: [1, 2, 3, 4, 5],
        workingHours: [9, 17],
      }),
    ).toThrow(NotImplementedError);
  });
});
