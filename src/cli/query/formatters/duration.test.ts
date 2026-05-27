import { describe, expect, it } from 'vitest';
import { formatDuration } from './duration.js';

describe('formatDuration', () => {
  it('returns 0s for zero', () => {
    expect(formatDuration(0)).toBe('0s');
  });

  it('formats sub-minute as seconds', () => {
    expect(formatDuration(45)).toBe('45s');
  });

  it('formats minutes', () => {
    expect(formatDuration(600)).toBe('10m');
  });

  it('formats one hour exactly', () => {
    expect(formatDuration(3600)).toBe('1h');
  });

  it('formats hours + minutes', () => {
    expect(formatDuration(4800)).toBe('1h20m');
  });

  it('formats one day exactly', () => {
    expect(formatDuration(86400)).toBe('1d');
  });

  it('formats days + hours', () => {
    expect(formatDuration(90000)).toBe('1d1h');
  });

  it('elides sub-hour units once past a day', () => {
    expect(formatDuration(90045)).toBe('1d1h');
  });

  it('returns em-dash for null/undefined', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(undefined)).toBe('—');
  });
});
