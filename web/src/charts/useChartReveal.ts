import { type CSSProperties, useEffect, useState } from 'react';

/*
 * One-shot 200ms fade-in reveal for chart containers. Returns a style object
 * suitable for spreading onto the wrapper element. Reduced-motion skips the
 * reveal — opacity is 1 from the start.
 */

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useChartReveal(): { style: CSSProperties } {
  const reduced = prefersReducedMotion();
  const [revealed, setRevealed] = useState<boolean>(reduced);

  useEffect(() => {
    if (reduced) return;
    // Defer to the next tick so the starting opacity (0) paints before the
    // transition flips to 1 — otherwise the browser elides the transition.
    const id = window.setTimeout(() => setRevealed(true), 0);
    return () => window.clearTimeout(id);
  }, [reduced]);

  return {
    style: {
      opacity: revealed ? 1 : 0,
      transition: 'opacity 250ms cubic-bezier(0.22, 1, 0.36, 1)',
    },
  };
}
