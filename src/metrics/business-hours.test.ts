import { describe, expect, it } from 'vitest';
import { businessHoursBetween } from './business-hours.js';

describe('businessHoursBetween', () => {
  it('returns wall-clock seconds with null config', () => {
    const start = new Date('2026-04-17T08:00:00Z');
    const end = new Date('2026-04-17T10:00:00Z');
    expect(businessHoursBetween(start, end, null)).toBe(7200);
  });

  it('excludes weekends (Mon 09–17 window)', () => {
    // Saturday full day should count as 0
    const start = new Date('2026-04-18T09:00:00Z'); // Sat
    const end = new Date('2026-04-18T17:00:00Z'); // Sat
    const r = businessHoursBetween(start, end, {
      tz: 'Etc/UTC',
      workingDays: [1, 2, 3, 4, 5],
      workingHours: [9, 17],
    });
    expect(r).toBe(0);
  });

  it('counts business hours on a weekday', () => {
    const start = new Date('2026-04-17T09:00:00Z'); // Fri
    const end = new Date('2026-04-17T17:00:00Z'); // Fri — 8h
    const r = businessHoursBetween(start, end, {
      tz: 'Etc/UTC',
      workingDays: [1, 2, 3, 4, 5],
      workingHours: [9, 17],
    });
    expect(r).toBe(8 * 3600);
  });

  it('truncates at window boundaries', () => {
    // Start at 8am (before window), end at 10am — only 1h counts (9-10)
    const start = new Date('2026-04-17T08:00:00Z');
    const end = new Date('2026-04-17T10:00:00Z');
    const r = businessHoursBetween(start, end, {
      tz: 'Etc/UTC',
      workingDays: [1, 2, 3, 4, 5],
      workingHours: [9, 17],
    });
    expect(r).toBe(3600);
  });

  it('skips explicit holiday dates', () => {
    const start = new Date('2026-12-25T09:00:00Z');
    const end = new Date('2026-12-25T17:00:00Z');
    const r = businessHoursBetween(start, end, {
      tz: 'Etc/UTC',
      workingDays: [1, 2, 3, 4, 5],
      workingHours: [9, 17],
      holidays: ['2026-12-25'],
    });
    expect(r).toBe(0);
  });

  it('returns negative seconds when end < start', () => {
    const start = new Date('2026-04-17T12:00:00Z');
    const end = new Date('2026-04-17T10:00:00Z');
    expect(businessHoursBetween(start, end, null)).toBe(-7200);
  });
});
