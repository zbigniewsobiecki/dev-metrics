import { describe, expect, it } from 'vitest';
import { parseRelativeDate } from './date-dsl.js';

const ref = new Date('2026-04-18T12:00:00.000Z');

describe('parseRelativeDate', () => {
  it('30d returns 30 days before ref in ISO8601', () => {
    expect(parseRelativeDate('30d', ref)).toBe('2026-03-19T12:00:00.000Z');
  });

  it('2w returns 14 days before', () => {
    expect(parseRelativeDate('2w', ref)).toBe('2026-04-04T12:00:00.000Z');
  });

  it('3m returns 3 months before', () => {
    expect(parseRelativeDate('3m', ref)).toBe('2026-01-18T12:00:00.000Z');
  });

  it('accepts ISO8601 date-only as-is', () => {
    expect(parseRelativeDate('2026-03-01', ref)).toBe('2026-03-01');
  });

  it('accepts full ISO8601 timestamp as-is', () => {
    expect(parseRelativeDate('2026-03-01T12:00:00.000Z', ref)).toBe('2026-03-01T12:00:00.000Z');
  });

  it('throws descriptively on garbage input', () => {
    expect(() => parseRelativeDate('invalid', ref)).toThrow(/Unparseable date/);
  });

  it('0d returns ref in ISO8601', () => {
    expect(parseRelativeDate('0d', ref)).toBe('2026-04-18T12:00:00.000Z');
  });
});
