import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, resolveTheme } from './bootstrap';

describe('resolveTheme', () => {
  it('returns the stored value when it is "dark"', () => {
    expect(resolveTheme('dark', 'light')).toBe('dark');
  });

  it('returns the stored value when it is "light"', () => {
    expect(resolveTheme('light', 'dark')).toBe('light');
  });

  it('falls back to system preference when stored is "system"', () => {
    expect(resolveTheme('system', 'dark')).toBe('dark');
    expect(resolveTheme('system', 'light')).toBe('light');
  });

  it('falls back to system preference when stored is null (no choice yet)', () => {
    expect(resolveTheme(null, 'dark')).toBe('dark');
    expect(resolveTheme(null, 'light')).toBe('light');
  });

  it('defaults to "light" when stored is invalid and no system preference is detectable', () => {
    expect(resolveTheme('bogus', null)).toBe('light');
    expect(resolveTheme(null, null)).toBe('light');
  });

  it('treats an invalid stored value as if it were null (falls back to system)', () => {
    expect(resolveTheme('mauve', 'dark')).toBe('dark');
  });
});

describe('applyTheme', () => {
  const originalAttr = document.documentElement.getAttribute('data-theme');
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
  });
  afterEach(() => {
    if (originalAttr === null) document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', originalAttr);
  });

  it('sets data-theme="dark" on documentElement', () => {
    applyTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('sets data-theme="light" on documentElement', () => {
    applyTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('overwrites a previous value idempotently', () => {
    applyTheme('dark');
    applyTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
