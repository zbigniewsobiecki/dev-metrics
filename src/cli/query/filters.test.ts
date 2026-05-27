import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCliFilters } from './filters.js';

const FIXED_NOW = new Date('2026-04-18T12:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(FIXED_NOW);
});
afterEach(() => vi.useRealTimers());

describe('parseCliFilters', () => {
  it('defaults from=30d-ago and to=now when opts + env are empty', () => {
    const s = parseCliFilters({}, {});
    expect(s.from).toBe('2026-03-19T12:00:00.000Z');
    expect(s.to).toBe('2026-04-18T12:00:00.000Z');
    expect(s.repos).toBeUndefined();
    expect(s.team).toBeUndefined();
  });

  it('resolves relative --from', () => {
    const s = parseCliFilters({ from: '7d' }, {});
    expect(s.from).toBe('2026-04-11T12:00:00.000Z');
    expect(s.to).toBe('2026-04-18T12:00:00.000Z');
  });

  it('preserves explicit ISO --from and --to', () => {
    const s = parseCliFilters({ from: '2026-03-01', to: '2026-04-01' }, {});
    expect(s.from).toBe('2026-03-01');
    expect(s.to).toBe('2026-04-01');
  });

  it('honors DEV_METRICS_FROM env default', () => {
    const s = parseCliFilters({}, { DEV_METRICS_FROM: '14d' });
    expect(s.from).toBe('2026-04-04T12:00:00.000Z');
  });

  it('explicit flag beats env', () => {
    const s = parseCliFilters({ from: '2026-03-01' }, { DEV_METRICS_FROM: '14d' });
    expect(s.from).toBe('2026-03-01');
  });

  it('splits CSV --repos into array', () => {
    const s = parseCliFilters({ repos: 'a/b,c/d' }, {});
    expect(s.repos).toEqual(['a/b', 'c/d']);
  });

  it('honors DEV_METRICS_REPOS env var', () => {
    const s = parseCliFilters({}, { DEV_METRICS_REPOS: 'x/y' });
    expect(s.repos).toEqual(['x/y']);
  });

  it('preserves boolean flags', () => {
    const s = parseCliFilters({ includeBots: true, businessHours: true }, {});
    expect(s.includeBots).toBe(true);
    expect(s.businessHours).toBe(true);
  });

  it('preserves boardId as number', () => {
    const s = parseCliFilters({ boardId: 42 }, {});
    expect(s.boardId).toBe(42);
  });

  it('preserves team', () => {
    const s = parseCliFilters({ team: 'platform' }, {});
    expect(s.team).toBe('platform');
  });

  it('throws on garbage --from', () => {
    expect(() => parseCliFilters({ from: 'notadate' }, {})).toThrow(/Unparseable date/);
  });
});
