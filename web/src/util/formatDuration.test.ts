import { describe, expect, it } from 'vitest';
import { formatDuration, formatDurationLong } from './formatDuration.js';

describe('formatDuration', () => {
  it('renders seconds for values < 60', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(59)).toBe('59s');
  });

  it('renders minutes for 60..3599', () => {
    expect(formatDuration(60)).toBe('1m');
    expect(formatDuration(120)).toBe('2m');
    expect(formatDuration(3599)).toBe('60m');
  });

  it('renders hours for 3600..86399', () => {
    expect(formatDuration(3600)).toBe('1.0h');
    expect(formatDuration(7200)).toBe('2.0h');
    expect(formatDuration(86399)).toBe('24.0h');
  });

  it('renders days for ≥ 86400', () => {
    expect(formatDuration(86400)).toBe('1.0d');
    expect(formatDuration(86400 * 6)).toBe('6.0d');
  });

  it('returns "—" for null', () => {
    expect(formatDuration(null)).toBe('—');
  });

  it('respects per-tick magnitude — same axis spans s/m/h/d', () => {
    // Simulate axis ticks spanning 30s..6d.
    const ticks = [30, 60 * 5, 3600 * 2, 86400 * 6];
    const labels = ticks.map(formatDuration);
    expect(labels).toEqual(['30s', '5m', '2.0h', '6.0d']);
  });
});

describe('formatDurationLong', () => {
  it('renders long units with human words', () => {
    expect(formatDurationLong(30)).toBe('30 seconds');
    expect(formatDurationLong(60)).toBe('1 minute');
    expect(formatDurationLong(120)).toBe('2 minutes');
    expect(formatDurationLong(3600)).toBe('1.0 hour');
    expect(formatDurationLong(7200)).toBe('2.0 hours');
    expect(formatDurationLong(86400)).toBe('1.0 day');
    expect(formatDurationLong(86400 * 15.9)).toBe('15.9 days');
  });

  it('returns "—" for null', () => {
    expect(formatDurationLong(null)).toBe('—');
  });

  it('returns "Instant" for sub-second durations (same-timestamp case)', () => {
    // p50=0 in pr-cycle review means the first review WAS the approval —
    // showing "0 seconds" makes that look broken when it's actually real.
    expect(formatDurationLong(0)).toBe('Instant');
    expect(formatDurationLong(0.4)).toBe('Instant');
    expect(formatDurationLong(0.999)).toBe('Instant');
  });

  it('still shows seconds for ≥ 1s', () => {
    expect(formatDurationLong(1)).toBe('1 second');
    expect(formatDurationLong(2)).toBe('2 seconds');
  });
});
