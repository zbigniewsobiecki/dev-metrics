import { useEffect, useState } from 'react';

/*
 * Chart palette bridge — reads `--chart-1` through `--chart-6` from the
 * live computed style of <html> and hands them back as strings Recharts can
 * consume as `stroke` or `fill` props (Recharts does not accept `var(--...)`
 * in all prop positions, so we resolve at render time).
 *
 * Results are cached; the cache is cleared in response to a theme change
 * (wired via useChartPalette's MutationObserver on [data-theme]).
 */

const cache = new Map<string, string>();

/** Read a single chart colour by token suffix (e.g. "chart-1"). */
export function readChartColor(name: string): string {
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  const value = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue(`--${name}`)
    .trim();
  cache.set(name, value);
  return value;
}

/** 0-indexed accessor that wraps around the six-entry palette. */
export function chartColorByIndex(i: number): string {
  const palette = 6;
  const slot = ((i % palette) + palette) % palette;
  return readChartColor(`chart-${slot + 1}`);
}

/** Internal — exposed only for tests and the palette hook to drop cache on theme flip. */
export function _clearChartPaletteCache(): void {
  cache.clear();
}

/**
 * React hook returning the 6-colour chart palette array, re-resolved when
 * `[data-theme]` on <html> changes. Use when a component needs a stable
 * array it can map over — prefer `chartColorByIndex(i)` for imperative access
 * at render time inside a chart composition.
 */
export function useChartPalette(): string[] {
  const read = () => [1, 2, 3, 4, 5, 6].map((i) => readChartColor(`chart-${i}`));
  const [palette, setPalette] = useState<string[]>(() => read());

  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;
    const target = document.documentElement;
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.attributeName === 'data-theme') {
          _clearChartPaletteCache();
          setPalette(read());
          return;
        }
      }
    });
    observer.observe(target, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  return palette;
}
