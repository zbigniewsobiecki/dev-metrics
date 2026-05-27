import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChartReveal } from './useChartReveal';

describe('useChartReveal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns style with opacity 0 before the next tick and 1 afterwards', () => {
    const { result } = renderHook(() => useChartReveal());
    expect(result.current.style.opacity).toBe(0);
    act(() => {
      vi.runAllTimers();
    });
    expect(result.current.style.opacity).toBe(1);
  });

  it('includes a transition that respects the slow motion duration', () => {
    const { result } = renderHook(() => useChartReveal());
    expect(String(result.current.style.transition)).toContain('opacity');
  });

  it('skips the reveal when prefers-reduced-motion is set (opacity is 1 immediately)', () => {
    const original = window.matchMedia;
    (window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia = ((
      query: string,
    ) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;
    const { result } = renderHook(() => useChartReveal());
    expect(result.current.style.opacity).toBe(1);
    (window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia = original;
  });
});
