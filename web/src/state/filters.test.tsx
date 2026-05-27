import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { filtersToQuery, last30Days, last7Days, last90Days, useFilters } from './filters';

function wrap(initial = '/') {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>
  );
}

describe('useFilters', () => {
  it('returns default from/to (last 28 days) + empty selection when URL is empty', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrap() });
    const [f] = result.current;
    expect(f.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(f.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(f.repos).toBeUndefined();
    expect(f.jiraProjects).toBeUndefined();
    expect(f.includeBots).toBe(false);
    expect(f.businessHours).toBe(true);
  });

  it('parses repos from comma-separated URL param', () => {
    const { result } = renderHook(() => useFilters(), {
      wrapper: wrap('/?repos=a/b,c/d'),
    });
    expect(result.current[0].repos).toEqual(['a/b', 'c/d']);
  });

  it('parses jiraProjects from URL', () => {
    const { result } = renderHook(() => useFilters(), {
      wrapper: wrap('/?jiraProjects=P1,P2'),
    });
    expect(result.current[0].jiraProjects).toEqual(['P1', 'P2']);
  });

  it('parses boolean flags', () => {
    const { result } = renderHook(() => useFilters(), {
      wrapper: wrap('/?includeBots=true&businessHours=false'),
    });
    expect(result.current[0].includeBots).toBe(true);
    expect(result.current[0].businessHours).toBe(false);
  });

  it('update() writes repos to URL as comma-separated', () => {
    // Inspect URLSearchParams after update by reading from a sibling hook.
    function useBoth() {
      const f = useFilters();
      const [params] = useSearchParams();
      return { f, params };
    }
    const { result } = renderHook(() => useBoth(), { wrapper: wrap() });
    act(() => result.current.f[1]({ repos: ['x/y', 'z/w'] }));
    expect(result.current.params.get('repos')).toBe('x/y,z/w');
  });

  it('round-trip: set then read produces identical state', () => {
    const { result } = renderHook(() => useFilters(), { wrapper: wrap() });
    const next = { from: '2026-01-01', to: '2026-02-01', repos: ['a/b'] };
    act(() => result.current[1](next));
    const [f] = result.current;
    expect(f.from).toBe('2026-01-01');
    expect(f.to).toBe('2026-02-01');
    expect(f.repos).toEqual(['a/b']);
  });

  it('filtersToQuery appends T00:00:00Z / T23:59:59Z to from/to', () => {
    const q = filtersToQuery({
      from: '2026-01-01',
      to: '2026-02-01',
      includeBots: false,
      businessHours: true,
    });
    expect(q.from).toBe('2026-01-01T00:00:00Z');
    expect(q.to).toBe('2026-02-01T23:59:59Z');
  });
});

describe('date preset helpers', () => {
  it('last7Days returns a 7-day range ending today', () => {
    const { from, to } = last7Days();
    const diffDays = Math.round(
      (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) /
        (24 * 3600 * 1000),
    );
    expect(diffDays).toBe(7);
  });
  it('last30Days returns a 30-day range', () => {
    const { from, to } = last30Days();
    const diffDays = Math.round(
      (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) /
        (24 * 3600 * 1000),
    );
    expect(diffDays).toBe(30);
  });
  it('last90Days returns a 90-day range', () => {
    const { from, to } = last90Days();
    const diffDays = Math.round(
      (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) /
        (24 * 3600 * 1000),
    );
    expect(diffDays).toBe(90);
  });
});
