import { describe, expect, it } from 'vitest';
import { type Distribution, percentiles } from './distributions.js';

describe('percentiles', () => {
  it('computes p50/p75/p85/p95 from a sample', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    const d = percentiles(values);
    expect(d.n).toBe(100);
    expect(d.p50).toBeCloseTo(50.5, 0);
    expect(d.p75).toBeCloseTo(75.25, 0);
    expect(d.p85).toBeCloseTo(85.15, 0);
    expect(d.p95).toBeCloseTo(95.05, 0);
    expect(d.min).toBe(1);
    expect(d.max).toBe(100);
  });

  it('returns nulls for empty input', () => {
    const d = percentiles([]);
    expect(d.n).toBe(0);
    expect(d.p50).toBeNull();
    expect(d.p85).toBeNull();
  });

  it('never includes a mean key', () => {
    const d = percentiles([1, 2, 3]);
    // Type-level: `mean` is not part of the Distribution interface
    expect('mean' in (d as unknown as Record<string, unknown>)).toBe(false);
    expect((d as unknown as Record<string, unknown>).mean).toBeUndefined();
    // Compile-time alias to ensure property is never added accidentally
    const _: Distribution = d;
    void _;
  });
});
