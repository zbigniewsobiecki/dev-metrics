import { describe, expect, it } from 'vitest';
import { detectFormat, shouldUseColor, shouldUseUnicode } from './output-target.js';

describe('detectFormat', () => {
  it('defaults to table in a TTY', () => {
    expect(detectFormat({ tty: true })).toBe('table');
  });

  it('defaults to json when not a TTY', () => {
    expect(detectFormat({ tty: false })).toBe('json');
  });

  it('explicit json wins over TTY', () => {
    expect(detectFormat({ tty: true, explicit: 'json' })).toBe('json');
  });

  it('explicit table wins over pipe', () => {
    expect(detectFormat({ tty: false, explicit: 'table' })).toBe('table');
  });

  it('explicit csv wins over TTY', () => {
    expect(detectFormat({ tty: true, explicit: 'csv' })).toBe('csv');
  });
});

describe('shouldUseColor', () => {
  it('true when TTY and no NO_COLOR', () => {
    expect(shouldUseColor({ tty: true, noColor: false })).toBe(true);
  });

  it('false when not a TTY', () => {
    expect(shouldUseColor({ tty: false, noColor: false })).toBe(false);
  });

  it('false when NO_COLOR is set even on a TTY', () => {
    expect(shouldUseColor({ tty: true, noColor: true })).toBe(false);
  });
});

describe('shouldUseUnicode', () => {
  it('true for LANG=en_US.UTF-8', () => {
    expect(shouldUseUnicode({ lang: 'en_US.UTF-8' })).toBe(true);
  });

  it('false for LANG=C', () => {
    expect(shouldUseUnicode({ lang: 'C' })).toBe(false);
  });

  it('falls back to LC_ALL when LANG is undefined', () => {
    expect(shouldUseUnicode({ lang: undefined, lcAll: 'en_US.UTF-8' })).toBe(true);
  });

  it('conservative false when both are undefined', () => {
    expect(shouldUseUnicode({ lang: undefined, lcAll: undefined })).toBe(false);
  });
});
