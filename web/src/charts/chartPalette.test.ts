import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _clearChartPaletteCache,
  chartColorByIndex,
  readChartColor,
  useChartPalette,
} from './chartPalette';

function stubComputedStyle(fn: (name: string) => string) {
  const original = window.getComputedStyle;
  (window as unknown as { getComputedStyle: typeof window.getComputedStyle }).getComputedStyle = (() => ({
    getPropertyValue: (name: string) => fn(name),
  })) as unknown as typeof window.getComputedStyle;
  return () => {
    (window as unknown as { getComputedStyle: typeof window.getComputedStyle }).getComputedStyle =
      original;
  };
}

describe('chartPalette', () => {
  beforeEach(() => {
    _clearChartPaletteCache();
    document.documentElement.removeAttribute('data-theme');
  });

  it('readChartColor resolves "--chart-1" via getComputedStyle', () => {
    const restore = stubComputedStyle((name) => {
      if (name === '--chart-1') return 'oklch(0.58 0.2 258)';
      return '';
    });
    expect(readChartColor('chart-1')).toBe('oklch(0.58 0.2 258)');
    restore();
  });

  it('readChartColor caches within a theme (second call does not re-invoke getComputedStyle)', () => {
    const spy = vi.fn((name: string) => {
      if (name === '--chart-2') return 'oklch(0.62 0.2 30)';
      return '';
    });
    const restore = stubComputedStyle(spy);
    readChartColor('chart-2');
    readChartColor('chart-2');
    expect(spy).toHaveBeenCalledTimes(1);
    restore();
  });

  it('chartColorByIndex wraps around the 6-color palette', () => {
    const restore = stubComputedStyle((name) => {
      const match = name.match(/--chart-(\d)/);
      return match ? `oklch-${match[1]}` : '';
    });
    expect(chartColorByIndex(0)).toBe('oklch-1');
    expect(chartColorByIndex(5)).toBe('oklch-6');
    expect(chartColorByIndex(6)).toBe('oklch-1');
    expect(chartColorByIndex(7)).toBe('oklch-2');
    expect(chartColorByIndex(12)).toBe('oklch-1');
    restore();
  });

  it('_clearChartPaletteCache drops cached values so theme flips re-resolve', () => {
    let value = 'a';
    const restore = stubComputedStyle(() => value);
    expect(readChartColor('chart-1')).toBe('a');
    value = 'b';
    // Without clearing, cached 'a' is returned.
    expect(readChartColor('chart-1')).toBe('a');
    _clearChartPaletteCache();
    expect(readChartColor('chart-1')).toBe('b');
    restore();
  });

  it('useChartPalette returns 6 entries and re-resolves on [data-theme] attribute changes', async () => {
    let current = 'light';
    const restore = stubComputedStyle((name) => {
      const match = name.match(/--chart-(\d)/);
      return match ? `${current}-${match[1]}` : '';
    });

    const { result } = renderHook(() => useChartPalette());
    expect(result.current).toEqual([
      'light-1',
      'light-2',
      'light-3',
      'light-4',
      'light-5',
      'light-6',
    ]);

    // Flip theme and trigger the observer by mutating the attribute.
    current = 'dark';
    await act(async () => {
      document.documentElement.setAttribute('data-theme', 'dark');
      // Give the MutationObserver a microtask to fire.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current).toEqual(['dark-1', 'dark-2', 'dark-3', 'dark-4', 'dark-5', 'dark-6']);

    document.documentElement.removeAttribute('data-theme');
    restore();
  });
});
