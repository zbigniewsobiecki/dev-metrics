import { describe, expect, it } from 'vitest';
import {
  formatDayLong,
  formatDayTick,
  formatWeekLong,
  formatWeekTick,
} from './formatAxisLabel.js';

describe('formatWeekTick', () => {
  it('renders ISO week strings as Mon-of-week in short form', () => {
    // ISO week 15 of 2026 starts Monday 2026-04-06.
    expect(formatWeekTick('2026-W15')).toBe('Apr 6');
    expect(formatWeekTick('2026-W01')).toBe('Dec 29'); // 2025-12-29 Monday → W01 2026
    expect(formatWeekTick('2026-W52')).toBe('Dec 21');
  });
  it('passes through unrecognised strings unchanged', () => {
    expect(formatWeekTick('garbage')).toBe('garbage');
  });
});

describe('formatWeekLong', () => {
  it('labels the full week range for tooltips', () => {
    expect(formatWeekLong('2026-W15')).toBe('Week of Apr 6, 2026 (W15)');
  });
});

describe('formatDayTick', () => {
  it('renders YYYY-MM-DD as short month + day', () => {
    expect(formatDayTick('2026-04-15')).toBe('Apr 15');
    expect(formatDayTick('2026-12-01')).toBe('Dec 1');
  });
  it('passes through unrecognised strings unchanged', () => {
    expect(formatDayTick('')).toBe('');
    expect(formatDayTick('garbage')).toBe('garbage');
  });
});

describe('formatDayLong', () => {
  it('renders YYYY-MM-DD with weekday + year for tooltips', () => {
    // 2026-04-15 is a Wednesday.
    expect(formatDayLong('2026-04-15')).toBe('Wed, Apr 15, 2026');
  });
});
