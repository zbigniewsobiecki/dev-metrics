import { describe, expect, it } from 'vitest';
import { formatRate, windowDurationDays } from './formatRate.js';

describe('windowDurationDays', () => {
  it('computes integer-day windows', () => {
    expect(windowDurationDays('2026-03-21T00:00:00Z', '2026-04-18T00:00:00Z')).toBe(28);
    expect(windowDurationDays('2026-04-10T00:00:00Z', '2026-04-17T00:00:00Z')).toBe(7);
  });
  it('rounds up sub-day windows to 1', () => {
    expect(windowDurationDays('2026-04-18T00:00:00Z', '2026-04-18T06:00:00Z')).toBe(1);
  });
});

describe('formatRate', () => {
  const from = '2026-03-21T00:00:00Z';
  const to = '2026-04-18T00:00:00Z'; // 28-day window

  it('picks per-day cadence when rate ≥ 1/day', () => {
    const r = formatRate(56, from, to, { singular: 'deploy', plural: 'deploys' });
    expect(r.rateValue).toBe('2.0');
    expect(r.rateUnit).toBe('deploys / day');
    expect(r.absolute).toBe('56 deploys in 28 days');
  });

  it('picks per-week cadence when rate < 1/day but ≥ 1/week', () => {
    // 2 deploys / 14 days = 1.0/week
    const r = formatRate(4, '2026-04-04T00:00:00Z', '2026-04-18T00:00:00Z', {
      singular: 'deploy',
      plural: 'deploys',
    });
    expect(r.rateUnit).toBe('deploys / week');
    expect(r.rateValue).toBe('2.0');
    expect(r.absolute).toBe('4 deploys in 14 days');
  });

  it('picks per-month cadence when rate < 1/week but ≥ 1/month', () => {
    // 3 deploys / 28 days = ~3.2/month
    const r = formatRate(3, from, to, { singular: 'deploy', plural: 'deploys' });
    expect(r.rateUnit).toBe('deploys / month');
    expect(r.rateValue).toBe('3.2');
    expect(r.absolute).toBe('3 deploys in 28 days');
  });

  it('rate ≈ 17 in 28 days renders as 0.6 / day (DORA example)', () => {
    const r = formatRate(17, from, to, { singular: 'deploy', plural: 'deploys' });
    expect(r.rateValue).toBe('0.6');
    expect(r.rateUnit).toBe('deploys / day');
    expect(r.absolute).toBe('17 deploys in 28 days');
  });

  it('zero count yields null rate and singular-aware absolute', () => {
    const r = formatRate(0, from, to, { singular: 'deploy', plural: 'deploys' });
    expect(r.rateValue).toBeNull();
    expect(r.rateUnit).toBeNull();
    expect(r.absolute).toBe('0 deploys in 28 days');
  });

  it('count of 1 uses singular noun in absolute', () => {
    const r = formatRate(1, from, to, { singular: 'deploy', plural: 'deploys' });
    expect(r.absolute).toBe('1 deploy in 28 days');
  });
});
