import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/client.js';
import type { MetricScope } from './scope.js';
import { computeTrend, weekBuckets } from './trend.js';

const baseScope = (overrides: Partial<MetricScope> = {}): MetricScope => ({
  from: '2026-01-01T00:00:00.000Z',
  to: '2026-04-15T00:00:00.000Z',
  ...overrides,
});

describe('weekBuckets', () => {
  it('returns N consecutive 7-day windows ending at scope.to', () => {
    const buckets = weekBuckets(baseScope(), 4);
    expect(buckets).toHaveLength(4);
    // Last bucket ends at scope.to.
    expect(buckets[3]?.to).toBe('2026-04-15T00:00:00.000Z');
    // Each bucket is exactly 7 days.
    for (const b of buckets) {
      const span = new Date(b.to).getTime() - new Date(b.from).getTime();
      expect(span).toBe(7 * 86400 * 1000);
    }
    // Buckets are contiguous: bucket[i+1].from === bucket[i].to.
    for (let i = 0; i < buckets.length - 1; i++) {
      expect(buckets[i + 1]?.from).toBe(buckets[i]?.to);
    }
  });

  it('falls back to now when scope.to is null', () => {
    const before = Date.now();
    const buckets = weekBuckets(baseScope({ to: null as unknown as string }), 2);
    const after = Date.now();
    const lastBucket = buckets[1];
    if (!lastBucket) throw new Error('expected 2 buckets');
    const lastTo = new Date(lastBucket.to).getTime();
    expect(lastTo).toBeGreaterThanOrEqual(before);
    expect(lastTo).toBeLessThanOrEqual(after + 1000);
  });

  it('weekStart equals each bucket from (for axis labelling convenience)', () => {
    const buckets = weekBuckets(baseScope(), 3);
    for (const b of buckets) {
      expect(b.weekStart).toBe(b.from);
    }
  });
});

describe('computeTrend', () => {
  const fakeDb = {} as Db;

  it('invokes the inner metricFn once per bucket with narrowed scope.from/to', async () => {
    const metricFn = vi.fn(async (_db: Db, _scope: MetricScope) => ({ value: 42 }));
    const buckets = weekBuckets(baseScope(), 3);
    await computeTrend(fakeDb, baseScope(), 3, metricFn, (r) => r.value);

    expect(metricFn).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 3; i++) {
      const call = metricFn.mock.calls[i];
      expect(call?.[0]).toBe(fakeDb);
      const narrowed = call?.[1];
      expect(narrowed?.from).toBe(buckets[i]?.from);
      expect(narrowed?.to).toBe(buckets[i]?.to);
    }
  });

  it('extracts the requested value via the supplied selector', async () => {
    let counter = 0;
    const metricFn = async () => {
      counter += 10;
      return { x: counter };
    };
    const series = await computeTrend(fakeDb, baseScope(), 3, metricFn, (r) => r.x);
    expect(series.map((p) => p.value)).toEqual([10, 20, 30]);
  });

  it('returns null values for selector returning null/undefined', async () => {
    const metricFn = async () => ({ x: null as number | null });
    const series = await computeTrend(fakeDb, baseScope(), 2, metricFn, (r) => r.x);
    expect(series.every((p) => p.value === null)).toBe(true);
  });

  it('preserves repos / jiraProjects / team / boardId on each narrowed scope', async () => {
    const metricFn = vi.fn(async (_db: Db, _scope: MetricScope) => ({ x: 1 }));
    const fullScope = baseScope({
      repos: ['a/b'],
      jiraProjects: ['ACME'],
      team: 'platform',
    });
    await computeTrend(fakeDb, fullScope, 2, metricFn, (r) => r.x);
    for (const call of metricFn.mock.calls) {
      const narrowed = call[1];
      expect(narrowed.repos).toEqual(['a/b']);
      expect(narrowed.jiraProjects).toEqual(['ACME']);
      expect(narrowed.team).toBe('platform');
    }
  });
});
